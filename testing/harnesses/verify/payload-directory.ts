import { chmod, mkdir, readdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { VERIFY_PAYLOAD_PATH } from "@/domains/verify/verify";
import { defaultStateStoreFileSystem, STATE_STORE_SCOPE_PATH, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import {
  createPayloadRunLifecycle,
  payloadDirectoryOf,
  type PayloadRun,
  type PayloadRunLifecycle,
  sampleDirectoryName,
  samplePayloadFileName,
} from "@testing/harnesses/verify/payload-run";
import {
  realVerifyGitDependencies,
  type VerifyHeadCommitRepository,
  withVerifyHeadCommitRepository,
} from "@testing/harnesses/verify/repository";

const READ_ONLY_DIRECTORY_MODE = 0o555;
const WRITABLE_DIRECTORY_MODE = 0o755;

/**
 * Every run payload directory the repository-shared store at `productDir` holds, under every branch
 * scope and verification type.
 */
export async function payloadDirectoriesIn(productDir: string): Promise<readonly string[]> {
  const branchScopes = join(productDir, STATE_STORE_SCOPE_PATH.SPX_DIR, STATE_STORE_SCOPE_PATH.BRANCH_SCOPE);
  const directories: string[] = [];
  for (const branch of await directoryNames(branchScopes)) {
    for (const type of await directoryNames(join(branchScopes, branch))) {
      const root = join(branchScopes, branch, type, VERIFY_PAYLOAD_PATH.ROOT);
      directories.push(
        ...(await directoryNames(root))
          .filter((name) => name.startsWith(VERIFY_PAYLOAD_PATH.RUN_DIRECTORY_PREFIX))
          .map((name) => join(root, name)),
      );
    }
  }
  return directories;
}

async function directoryNames(path: string): Promise<readonly string[]> {
  try {
    return (await readdir(path, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) =>
      entry.name
    );
  } catch {
    return [];
  }
}

/**
 * Make `directory` read-only for the callback, so no entry inside it can be removed or added, and restore
 * its write permission when the callback settles.
 */
export async function withReadOnlyDirectory<T>(directory: string, callback: () => Promise<T>): Promise<T> {
  await chmod(directory, READ_ONLY_DIRECTORY_MODE);
  try {
    return await callback();
  } finally {
    await chmod(directory, WRITABLE_DIRECTORY_MODE);
  }
}

/** Read a payload file as the CLI does. */
export async function readPayloadFile(path: string): Promise<string> {
  return readFile(path, STATE_STORE_TEXT_ENCODING);
}

/** Whether `path` names a directory that exists. */
export async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

/** Create an empty payload directory named for a run no journal names, inside the payload root of `run`, and return its path. */
export async function stageUnjournaledPayloadDirectory(run: PayloadRun): Promise<string> {
  const directory = join(
    dirname(payloadDirectoryOf(run)),
    `${VERIFY_PAYLOAD_PATH.RUN_DIRECTORY_PREFIX}${sampleDirectoryName()}`,
  );
  await mkdir(directory);
  return directory;
}

/** Write `content` as a generated file name in `run`'s payload directory, and return that run-relative name. */
export async function stageRunPayload(run: PayloadRun, content: string): Promise<string> {
  const name = samplePayloadFileName();
  await writeFile(join(payloadDirectoryOf(run), name), content);
  return name;
}

/**
 * Stage `content` in a file of `productDir` outside `run`'s payload directory, plus a symbolic link to it
 * inside the payload directory, and return the outside file's absolute path and the link's run-relative
 * name.
 */
export async function stageEscapingPayload(
  productDir: string,
  run: PayloadRun,
  content: string,
): Promise<{ readonly outsidePath: string; readonly linkName: string }> {
  const outsidePath = join(productDir, samplePayloadFileName());
  await writeFile(outsidePath, content);
  const linkName = samplePayloadFileName();
  await symlink(outsidePath, join(payloadDirectoryOf(run), linkName));
  return { outsidePath, linkName };
}

/** A real Git repository for the payload-directory lifecycle, and the production lifecycle bound to it. */
export interface PayloadDirectoryRepository extends PayloadRunLifecycle {
  readonly repository: VerifyHeadCommitRepository;
}

/**
 * Create a head-commit repository in a temporary directory and hand the payload-directory lifecycle
 * bound to it to the callback. The directory and every run recorded under its `.spx/` store are removed
 * when the callback settles.
 */
export async function withPayloadDirectoryRepository<T>(
  callback: (payloads: PayloadDirectoryRepository) => Promise<T>,
): Promise<T> {
  return withVerifyHeadCommitRepository(async (repository) =>
    callback({
      repository,
      ...createPayloadRunLifecycle({
        productDir: repository.productDir,
        filePath: repository.filePath,
        git: realVerifyGitDependencies(),
        fs: defaultStateStoreFileSystem,
        readPayloadSource: readPayloadFile,
      }),
    })
  );
}
