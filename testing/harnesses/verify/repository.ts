import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { execa } from "execa";

import { GIT_DIR_BASENAME, GIT_ROOT_COMMAND, type GitDependencies } from "@/lib/git/root";
import { defaultStateStoreFileSystem, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import type { ChangeRunsScenario } from "@testing/generators/verify/change-runs";
import {
  sampleVerifyTestValue,
  VERIFY_TEST_GENERATOR,
  type VerifyFinishRepositoryPaths,
} from "@testing/generators/verify/verify";
import {
  buildGitTestEnvironment,
  GIT_TEST_CONFIG,
  GIT_TEST_ENVIRONMENT_KEYS,
  GIT_TEST_FLAGS,
  GIT_TEST_REF,
  GIT_TEST_SUBCOMMANDS,
  readGit,
  resolveGitExecutable,
  runGit,
} from "@testing/harnesses/git-test-constants";
import {
  CHANGE_RUNS_COMMIT_FILES_MESSAGE,
  CHANGE_RUNS_MAIN_CHECKOUT_DIRECTORY,
  type ChangeRunsRepository,
  type ChangeRunsWorld,
  createChangeRunsRepository,
} from "@testing/harnesses/verify/change-runs";
import {
  createVerifyCommittedFileRepository,
  createVerifyFinishRepository,
  sampleFinishRepositoryLayout,
  type VerifyCommittedFileRepository,
  type VerifyFinishRepository,
  type VerifyFinishRepositoryWorld,
} from "@testing/harnesses/verify/finish-repository";
import {
  createStagingPayloadRunLifecycle,
  type StagingPayloadRunLifecycle,
} from "@testing/harnesses/verify/payload-run";
import {
  REPOSITORY_STATE_ENTRY_KIND,
  type RepositoryStateEntry,
  type VerifyRepositoryCommits,
} from "@testing/harnesses/verify/run-repositories";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const CHANGE_RUNS_TEMP_PREFIX = "verify-change-runs-";

export const VERIFY_REPOSITORY_TEMP_PREFIX = "verify-repository-";
const GIT_FAILURE_EXIT_CODE = 1;
const BASE_COMMIT_MESSAGE = "Initialize verify repository fixture";
const HEAD_COMMIT_MESSAGE = "Add the verified file";

/**
 * Git dependencies that run real `git` in a clean environment, reporting a missing exit code as a
 * failure. With `discoveryCeiling`, git's repository discovery stops before entering that directory,
 * so no repository at or above it is visible to the commands these dependencies run.
 */
export function realVerifyGitDependencies(discoveryCeiling?: string): GitDependencies {
  const env = discoveryCeiling === undefined
    ? buildGitTestEnvironment()
    : { ...buildGitTestEnvironment(), [GIT_TEST_ENVIRONMENT_KEYS.CEILING_DIRECTORIES]: discoveryCeiling };
  return {
    execa: async (command, args, options) => {
      const executable = command === GIT_ROOT_COMMAND.EXECUTABLE ? resolveGitExecutable(env) : command;
      const result = await execa(executable, [...args], {
        ...(options?.cwd === undefined ? {} : { cwd: options.cwd }),
        env,
        extendEnv: false,
        reject: false,
      });
      return { exitCode: result.exitCode ?? GIT_FAILURE_EXIT_CODE, stdout: result.stdout, stderr: result.stderr };
    },
  };
}

/**
 * Initialize a real Git repository in `productDir` with an empty base commit and a head commit that
 * adds `filePath`, and return both commits as Git reported them when they were created.
 */
export const GIT_COMMIT_IDENTITY_ARGS = [
  GIT_TEST_FLAGS.CONFIG_OVERRIDE,
  `${GIT_TEST_CONFIG.EMAIL_KEY}=${GIT_TEST_CONFIG.EMAIL}`,
  GIT_TEST_FLAGS.CONFIG_OVERRIDE,
  `${GIT_TEST_CONFIG.USER_NAME_KEY}=${GIT_TEST_CONFIG.USER_NAME}`,
] as const;

export async function initializeVerifyRepository(
  productDir: string,
  filePath: string,
): Promise<VerifyRepositoryCommits> {
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.INIT]);
  await runGit(productDir, [
    ...GIT_COMMIT_IDENTITY_ARGS,
    GIT_TEST_SUBCOMMANDS.COMMIT,
    GIT_TEST_FLAGS.ALLOW_EMPTY,
    GIT_TEST_FLAGS.COMMIT_MESSAGE,
    BASE_COMMIT_MESSAGE,
  ]);
  const baseCommit = await readGit(productDir, [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD]);
  const absoluteFile = join(productDir, filePath);
  await mkdir(dirname(absoluteFile), { recursive: true });
  await writeFile(absoluteFile, HEAD_COMMIT_MESSAGE);
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, filePath]);
  await runGit(productDir, [
    ...GIT_COMMIT_IDENTITY_ARGS,
    GIT_TEST_SUBCOMMANDS.COMMIT,
    GIT_TEST_FLAGS.COMMIT_MESSAGE,
    HEAD_COMMIT_MESSAGE,
  ]);
  const headCommit = await readGit(productDir, [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD]);
  return { baseCommit, headCommit };
}

/**
 * Observe every file and directory of the checkout at `productDir`, the root included and the Git
 * directory excluded, following symbolic links so an entry below a link appears at its resolved path.
 * Entries are ordered by path.
 */
export async function snapshotRepositoryState(productDir: string): Promise<readonly RepositoryStateEntry[]> {
  const root = await stat(productDir);
  const entries: RepositoryStateEntry[] = [
    { path: productDir, kind: REPOSITORY_STATE_ENTRY_KIND.DIRECTORY, mtimeMs: root.mtimeMs, digest: undefined },
  ];
  const visit = async (directory: string): Promise<void> => {
    for (const name of await readdir(directory)) {
      if (directory === productDir && name === GIT_DIR_BASENAME) continue;
      const canonical = await realpath(join(directory, name));
      const stats = await stat(canonical);
      if (stats.isDirectory()) {
        entries.push({
          path: canonical,
          kind: REPOSITORY_STATE_ENTRY_KIND.DIRECTORY,
          mtimeMs: stats.mtimeMs,
          digest: undefined,
        });
        await visit(canonical);
      } else {
        entries.push({
          path: canonical,
          kind: REPOSITORY_STATE_ENTRY_KIND.FILE,
          mtimeMs: stats.mtimeMs,
          digest: createHash("sha256").update(await readFile(canonical)).digest("hex"),
        });
      }
    }
  };
  await visit(productDir);
  return entries.sort((left, right) => left.path.localeCompare(right.path));
}

/**
 * Create the finish repository in a temporary directory and hand it to the callback. The directory
 * and every run recorded under its `.spx/` store are removed when the callback settles.
 */
export async function withVerifyFinishRepository<T>(
  callback: (repository: VerifyFinishRepository) => Promise<T>,
): Promise<T> {
  return withTempDir(VERIFY_REPOSITORY_TEMP_PREFIX, async (tempDir) => {
    const layout = sampleFinishRepositoryLayout();
    const world = await createRealFinishRepositoryWorld(await realpath(tempDir), layout);
    return callback(await createVerifyFinishRepository(world, layout));
  });
}

/**
 * A real repository in `productDir` for a finish repository: an empty base commit and a commit adding
 * `layout.unchangedPath`, at which the checkout stands detached. Each commit it makes on top of a
 * parent returns the checkout to that commit.
 */
export async function createRealFinishRepositoryWorld(
  productDir: string,
  layout: VerifyFinishRepositoryPaths,
): Promise<VerifyFinishRepositoryWorld> {
  const initial = await initializeVerifyRepository(productDir, layout.unchangedPath);
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.CHECKOUT, GIT_TEST_FLAGS.DETACH, initial.headCommit]);
  return {
    productDir,
    git: realVerifyGitDependencies(),
    fs: defaultStateStoreFileSystem,
    checkoutCommit: initial.headCommit,
    commitOn: async (parent, path, content) => {
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.CHECKOUT, GIT_TEST_FLAGS.DETACH, parent]);
      const file = join(productDir, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content);
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, path]);
      await runGit(productDir, [
        ...GIT_COMMIT_IDENTITY_ARGS,
        GIT_TEST_SUBCOMMANDS.COMMIT,
        GIT_TEST_FLAGS.COMMIT_MESSAGE,
        path,
      ]);
      const commit = await readGit(productDir, [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD]);
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.CHECKOUT, GIT_TEST_FLAGS.DETACH, initial.headCommit]);
      return commit;
    },
    setBranch: async (branch, commit) => {
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.BRANCH, GIT_TEST_FLAGS.FORCE, branch, commit]);
    },
  };
}

/**
 * Create the committed-file repository in a temporary directory and hand it to the callback. The
 * directory and every run recorded under its `.spx/` store are removed when the callback settles.
 */
export async function withVerifyCommittedFileRepository<T>(
  callback: (repository: VerifyCommittedFileRepository) => Promise<T>,
): Promise<T> {
  return withTempDir(VERIFY_REPOSITORY_TEMP_PREFIX, async (tempDir) => {
    const productDir = await realpath(tempDir);
    const { filePath } = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
    await initializeVerifyRepository(productDir, filePath);
    return callback(
      createVerifyCommittedFileRepository(
        { cwd: productDir, git: realVerifyGitDependencies(), fs: defaultStateStoreFileSystem },
        filePath,
      ),
    );
  });
}

/**
 * The change-runs world over a real repository under `root`: the main checkout in its own directory, on
 * the default branch at a head commit that adds `scenario.filePath` on top of an empty base commit.
 */
export async function createRealChangeRunsWorld(root: string, scenario: ChangeRunsScenario): Promise<ChangeRunsWorld> {
  const productDir = join(root, CHANGE_RUNS_MAIN_CHECKOUT_DIRECTORY);
  await mkdir(productDir);
  const { baseCommit, headCommit } = await initializeVerifyRepository(productDir, scenario.filePath);
  return {
    productDir,
    git: realVerifyGitDependencies(),
    fs: defaultStateStoreFileSystem,
    baseCommit,
    headCommit,
    checkoutNewBranch: (branch) =>
      runGit(productDir, [GIT_TEST_SUBCOMMANDS.CHECKOUT, GIT_TEST_FLAGS.NEW_BRANCH, branch]),
    detachHead: () => runGit(productDir, [GIT_TEST_SUBCOMMANDS.CHECKOUT, GIT_TEST_FLAGS.DETACH]),
    renameBranch: (from, to) => runGit(productDir, [GIT_TEST_SUBCOMMANDS.BRANCH, GIT_TEST_FLAGS.MOVE, from, to]),
    addWorktree: async (directory, branch) => {
      const worktreeDir = join(root, directory);
      await runGit(productDir, [
        GIT_TEST_SUBCOMMANDS.WORKTREE,
        GIT_TEST_SUBCOMMANDS.ADD,
        GIT_TEST_FLAGS.NEW_BRANCH,
        branch,
        worktreeDir,
        headCommit,
      ]);
      return realpath(worktreeDir);
    },
    commitFiles: async (files) => {
      for (const file of files) {
        const absoluteFile = join(productDir, file.path);
        await mkdir(dirname(absoluteFile), { recursive: true });
        await writeFile(absoluteFile, file.content);
        await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, file.path]);
      }
      await runGit(productDir, [
        ...GIT_COMMIT_IDENTITY_ARGS,
        GIT_TEST_SUBCOMMANDS.COMMIT,
        GIT_TEST_FLAGS.COMMIT_MESSAGE,
        CHANGE_RUNS_COMMIT_FILES_MESSAGE,
      ]);
      return readGit(productDir, [GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_REF.HEAD_NAME]);
    },
  };
}

/**
 * Create the change-runs repository over a real repository in a temporary directory and hand it to the
 * callback. The directory and every run recorded under its `.spx/` store are removed when the callback
 * settles.
 */
export async function withChangeRunsRepository<T>(
  scenario: ChangeRunsScenario,
  callback: (repository: ChangeRunsRepository) => Promise<T>,
): Promise<T> {
  return withTempDir(
    CHANGE_RUNS_TEMP_PREFIX,
    async (tempDir) =>
      callback(
        createChangeRunsRepository(await createRealChangeRunsWorld(await realpath(tempDir), scenario), scenario),
      ),
  );
}

/**
 * Hand the callback a staging payload-directory lifecycle over a real repository in a temporary
 * directory, whose checkout stands at the commit that adds a drawn file, so a run judging that file finds
 * it at its head commit. The directory and every run recorded under its `.spx/` store are removed when the
 * callback settles.
 */
export async function withCommittedFilePayloadLifecycle<T>(
  callback: (lifecycle: StagingPayloadRunLifecycle) => Promise<T>,
): Promise<T> {
  return withTempDir(VERIFY_REPOSITORY_TEMP_PREFIX, async (tempDir) => {
    const productDir = await realpath(tempDir);
    const { filePath } = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
    await initializeVerifyRepository(productDir, filePath);
    return callback(
      createStagingPayloadRunLifecycle({
        productDir,
        filePath,
        git: realVerifyGitDependencies(),
        fs: defaultStateStoreFileSystem,
        readPayloadSource: (path) => readFile(path, STATE_STORE_TEXT_ENCODING),
      }),
    );
  });
}
