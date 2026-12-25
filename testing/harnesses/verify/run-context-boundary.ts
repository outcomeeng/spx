/**
 * The start of a changeset run beside a sealed run, in memory and in a real repository, so a level-2
 * test shows that both record the same change inventory and sweep the sealed run's payload directory.
 *
 * @module harnesses/verify/run-context-boundary
 */

import { mkdir, readFile, realpath, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { VerifyStartReport } from "@/commands/verify/cli";
import type { CliCommandResult } from "@/config/types";
import {
  VERIFY_RUN_CONTEXT_EVENT_FIELD,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { defaultStateStoreFileSystem, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import type { VerifyMixedChangesetPaths } from "@testing/generators/verify/verify";
import {
  GIT_TEST_FLAGS,
  GIT_TEST_REF,
  GIT_TEST_SUBCOMMANDS,
  readGit,
  runGit,
} from "@testing/harnesses/git-test-constants";
import { createVerifyRunStarter } from "@testing/harnesses/verify/finish-repository";
import { createInMemoryVerifyRepository } from "@testing/harnesses/verify/in-memory-repository";
import { createLinkedPaths } from "@testing/harnesses/verify/linked-paths";
import {
  createPayloadDirectoryRepository,
  payloadDirectoryOf,
  type PayloadDirectoryWorld,
} from "@testing/harnesses/verify/payload-run";
import {
  GIT_COMMIT_IDENTITY_ARGS,
  initializeVerifyRepository,
  realVerifyGitDependencies,
  VERIFY_REPOSITORY_TEMP_PREFIX,
} from "@testing/harnesses/verify/repository";
import { SCRIPTED_REMOVAL } from "@testing/harnesses/verify/scripted-repository";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const RENAMED_CONTENT = "Kept under another name";
const DELETED_CONTENT = "Gone from the head";
const ADDED_CONTENT = "New at the head";
const BASE_MESSAGE = "Hold the renamed and the deleted file";
const HEAD_MESSAGE = "Add, rename, and delete a file";

/** What starting a changeset run beside a sealed run observed, without any verdict. */
export interface RunContextBoundaryObservation {
  readonly sealed: CliCommandResult;
  readonly started: CliCommandResult;
  readonly changeInventory: unknown;
  readonly sealedDirectoryBefore: boolean;
  readonly sealedDirectoryAfter: boolean;
  readonly startedDirectory: boolean;
}

/** Seal a run in `world`, then start a run of the changeset `<base>..<head>` there. */
async function observeRunContext(
  world: PayloadDirectoryWorld,
  base: string,
  head: string,
): Promise<RunContextBoundaryObservation> {
  const payloads = createPayloadDirectoryRepository(world);
  const sealedRun = await payloads.startRun();
  const sealedDirectory = payloadDirectoryOf(sealedRun);
  const sealed = await payloads.sealOnly(sealedRun);
  const sealedDirectoryBefore = await payloads.isDirectory(sealedDirectory);
  const run = await createVerifyRunStarter({ ...world, cwd: world.productDir }).startRun(
    VERIFY_SCOPE_TYPE.CHANGESET,
    `${base}${VERIFY_SCOPE_SEPARATOR}${head}`,
    VERIFY_VERIFICATION_TYPE.REVIEW,
  );
  const report = run.runToken === undefined ? undefined : (JSON.parse(run.started.output) as VerifyStartReport);
  return {
    sealed,
    started: run.started,
    changeInventory: run.runContextData[0]?.[VERIFY_RUN_CONTEXT_EVENT_FIELD.CHANGE_INVENTORY],
    sealedDirectoryBefore,
    sealedDirectoryAfter: await payloads.isDirectory(sealedDirectory),
    startedDirectory: report !== undefined && await payloads.isDirectory(report.payloadDirectory),
  };
}

/** The observation over an in-memory repository whose changeset changes `paths`. */
export async function observeInMemoryRunContext(
  paths: VerifyMixedChangesetPaths,
): Promise<RunContextBoundaryObservation> {
  const { repository, fs } = createInMemoryVerifyRepository();
  const { productDir } = repository;
  await fs.mkdir(productDir, { recursive: true });
  const base = repository.commit(
    { [paths.renamedFrom]: RENAMED_CONTENT, [paths.deleted]: DELETED_CONTENT },
    BASE_MESSAGE,
  );
  const head = repository.commit({
    [paths.renamedFrom]: SCRIPTED_REMOVAL,
    [paths.renamedTo]: RENAMED_CONTENT,
    [paths.deleted]: SCRIPTED_REMOVAL,
    [paths.added]: ADDED_CONTENT,
  }, HEAD_MESSAGE);
  const linkedPaths = createLinkedPaths((path) => fs.lstat(path));
  return observeRunContext(
    {
      productDir,
      filePath: paths.added,
      git: repository.git,
      fs,
      realpath: linkedPaths.realpath,
      readPayloadSource: async (path) => fs.readFile(path, STATE_STORE_TEXT_ENCODING),
      symlink: async (target, path) => {
        linkedPaths.links.set(path, target);
      },
    },
    base,
    head,
  );
}

/** The observation over a real repository in a temporary directory whose changeset changes `paths`. */
export async function observeRealRunContext(paths: VerifyMixedChangesetPaths): Promise<RunContextBoundaryObservation> {
  return withTempDir(VERIFY_REPOSITORY_TEMP_PREFIX, async (tempDir) => {
    const productDir = await realpath(tempDir);
    const commitAll = async (message: string): Promise<string> => {
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, "."]);
      await runGit(productDir, [
        ...GIT_COMMIT_IDENTITY_ARGS,
        GIT_TEST_SUBCOMMANDS.COMMIT,
        GIT_TEST_FLAGS.COMMIT_MESSAGE,
        message,
      ]);
      return readGit(productDir, [GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_REF.HEAD_NAME]);
    };
    const writeProductFile = async (path: string, content: string): Promise<void> => {
      await mkdir(dirname(join(productDir, path)), { recursive: true });
      await writeFile(join(productDir, path), content);
    };
    await initializeVerifyRepository(productDir, paths.renamedFrom);
    await writeProductFile(paths.renamedFrom, RENAMED_CONTENT);
    await writeProductFile(paths.deleted, DELETED_CONTENT);
    const base = await commitAll(BASE_MESSAGE);
    await mkdir(dirname(join(productDir, paths.renamedTo)), { recursive: true });
    await runGit(productDir, [GIT_TEST_SUBCOMMANDS.MV, paths.renamedFrom, paths.renamedTo]);
    await runGit(productDir, [GIT_TEST_SUBCOMMANDS.RM, paths.deleted]);
    await writeProductFile(paths.added, ADDED_CONTENT);
    const head = await commitAll(HEAD_MESSAGE);
    return observeRunContext(
      {
        productDir,
        filePath: paths.added,
        git: realVerifyGitDependencies(),
        fs: defaultStateStoreFileSystem,
        readPayloadSource: async (path) => readFile(path, STATE_STORE_TEXT_ENCODING),
        symlink: async (target, path) => symlink(target, path),
      },
      base,
      head,
    );
  });
}
