import { chmod, readFile, stat, symlink } from "node:fs/promises";

import { defaultStateStoreFileSystem, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import {
  createPayloadDirectoryRepository,
  type PayloadDirectoryRepository,
} from "@testing/harnesses/verify/payload-run";
import { withVerifyHeadCommitRepository } from "@testing/harnesses/verify/real-run-repositories";
import { realVerifyGitDependencies } from "@testing/harnesses/verify/repository";

const READ_ONLY_DIRECTORY_MODE = 0o555;
const WRITABLE_DIRECTORY_MODE = 0o755;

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

/** Whether `path` names a directory that exists. */
export async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Create a head-commit repository in a temporary directory and hand its payload directories to the
 * callback. The directory and every run recorded under its `.spx/` store are removed when the callback
 * settles.
 */
export async function withPayloadDirectoryRepository<T>(
  callback: (payloads: PayloadDirectoryRepository) => Promise<T>,
): Promise<T> {
  return withVerifyHeadCommitRepository(async ({ filePath, productDir }) =>
    callback(
      createPayloadDirectoryRepository({
        productDir,
        filePath,
        git: realVerifyGitDependencies(),
        fs: defaultStateStoreFileSystem,
        readPayloadSource: async (path) => readFile(path, STATE_STORE_TEXT_ENCODING),
        symlink: async (target, path) => symlink(target, path),
      }),
    )
  );
}
