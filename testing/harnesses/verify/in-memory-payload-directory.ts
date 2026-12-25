/**
 * The payload-directory lifecycle over an in-memory repository: the checkout stands detached at an
 * empty base commit while its file is committed on a branch, every store write lands in the in-memory
 * file system, and symbolic links are held as a table the path resolver follows.
 *
 * @module harnesses/verify/in-memory-payload-directory
 */

import { STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { createInMemoryVerifyRepository } from "@testing/harnesses/verify/in-memory-repository";
import { createLinkedPaths } from "@testing/harnesses/verify/linked-paths";
import {
  createPayloadDirectoryRepository,
  type PayloadDirectoryRepository,
} from "@testing/harnesses/verify/payload-run";

const HEAD_COMMIT_MESSAGE = "Add the verified file";

/** The payload-directory repository in memory, which adds linked worktrees. */
export interface InMemoryPayloadDirectoryRepository extends PayloadDirectoryRepository {
  /** Add a linked worktree detached at the base commit and return its root. */
  linkWorktree(): string;
}

/** Build the payload-directory repository in memory and hand it to the callback. */
export async function withInMemoryPayloadDirectoryRepository<T>(
  callback: (payloads: InMemoryPayloadDirectoryRepository) => Promise<T>,
): Promise<T> {
  const { repository, fs } = createInMemoryVerifyRepository();
  const { productDir } = repository;
  await fs.mkdir(productDir, { recursive: true });
  const layout = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
  const baseCommit = repository.headCommit();
  const headCommit = repository.commit({ [layout.filePath]: HEAD_COMMIT_MESSAGE }, HEAD_COMMIT_MESSAGE);
  repository.setBranch(layout.headBranch, headCommit);
  repository.detachHead(baseCommit);
  const linkedPaths = createLinkedPaths((path) => fs.lstat(path));
  return callback({
    ...createPayloadDirectoryRepository({
      productDir,
      filePath: layout.filePath,
      git: repository.git,
      fs,
      realpath: linkedPaths.realpath,
      readPayloadSource: async (path) => fs.readFile(path, STATE_STORE_TEXT_ENCODING),
      symlink: async (target, path) => {
        linkedPaths.links.set(path, target);
      },
    }),
    linkWorktree: () => {
      const worktreeDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.linkedWorktreeRoot(productDir));
      repository.addWorktree(worktreeDir, { detachedAt: baseCommit });
      return worktreeDir;
    },
  });
}
