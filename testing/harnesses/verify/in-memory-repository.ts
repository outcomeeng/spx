/**
 * Level-1 verify repositories: the production verify operations run against the in-memory state
 * store file system and the scripted repository's recording git runner, so a test reads and writes
 * a repository and its `.spx/` store without the file system or a git process.
 *
 * @module harnesses/verify/in-memory-repository
 */

import { STATE_STORE_TEXT_ENCODING, type StateStoreFileSystem } from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import {
  sampleVerifyTestValue,
  VERIFY_TEST_GENERATOR,
  type VerifyFinishRepositoryPaths,
} from "@testing/generators/verify/verify";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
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
import { createScriptedRepository, type ScriptedRepository } from "@testing/harnesses/verify/scripted-repository";

const BASE_COMMIT_MESSAGE = "Initialize verify repository fixture";
const HEAD_COMMIT_MESSAGE = "Add the verified file";
/** The branch the main checkout of an in-memory repository starts on. */
export const IN_MEMORY_DEFAULT_BRANCH = "main";

/** An in-memory repository with its file system, both empty of runs. */
export interface InMemoryVerifyRepository {
  readonly repository: ScriptedRepository;
  readonly fs: StateStoreFileSystem;
}

/** A path resolver for a file system held in memory, where no path is a symbolic link. */
export async function inMemoryRealpath(path: string): Promise<string> {
  return path;
}

/**
 * An in-memory repository at a drawn product directory, with an empty base commit on the default
 * branch, and an empty in-memory file system.
 */
export function createInMemoryVerifyRepository(): InMemoryVerifyRepository {
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  return {
    repository: createScriptedRepository(productDir, {
      branch: IN_MEMORY_DEFAULT_BRANCH,
      files: {},
      message: BASE_COMMIT_MESSAGE,
    }),
    fs: createInMemoryStateStoreFileSystem(),
  };
}

/**
 * The finish repository world over an in-memory repository: a commit adding `layout.unchangedPath`
 * on the base commit, at which the checkout stands detached.
 */
export function createInMemoryFinishRepositoryWorld(layout: VerifyFinishRepositoryPaths): VerifyFinishRepositoryWorld {
  const { repository, fs } = createInMemoryVerifyRepository();
  const checkoutCommit = repository.commit({ [layout.unchangedPath]: HEAD_COMMIT_MESSAGE }, HEAD_COMMIT_MESSAGE);
  repository.detachHead(checkoutCommit);
  return {
    productDir: repository.productDir,
    git: repository.git,
    fs,
    realpath: inMemoryRealpath,
    checkoutCommit,
    commitOn: async (parent, path, content) => {
      repository.detachHead(parent);
      const commit = repository.commit({ [path]: content }, path);
      repository.detachHead(checkoutCommit);
      return commit;
    },
    setBranch: async (branch, commit) => {
      repository.setBranch(branch, commit);
    },
  };
}

/** Build the finish repository in memory and hand it to the callback. */
export async function withInMemoryVerifyFinishRepository<T>(
  callback: (repository: VerifyFinishRepository) => Promise<T>,
): Promise<T> {
  const layout = sampleFinishRepositoryLayout();
  return callback(await createVerifyFinishRepository(createInMemoryFinishRepositoryWorld(layout), layout));
}

/**
 * Build the committed-file repository in memory, its checkout on the default branch at the commit that
 * adds a drawn file, and hand it to the callback.
 */
export async function withInMemoryVerifyCommittedFileRepository<T>(
  callback: (repository: VerifyCommittedFileRepository) => Promise<T>,
): Promise<T> {
  const { repository, fs } = createInMemoryVerifyRepository();
  const { filePath } = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
  repository.commit({ [filePath]: HEAD_COMMIT_MESSAGE }, HEAD_COMMIT_MESSAGE);
  return callback(
    createVerifyCommittedFileRepository(
      { cwd: repository.productDir, git: repository.git, fs, realpath: inMemoryRealpath },
      filePath,
    ),
  );
}

/**
 * Hand the callback a staging payload-directory lifecycle over an in-memory repository whose checkout
 * stands on the default branch at the commit that adds a drawn file, so a run judging that file finds it
 * at its head commit.
 */
export async function withInMemoryCommittedFilePayloadLifecycle<T>(
  callback: (lifecycle: StagingPayloadRunLifecycle) => Promise<T>,
): Promise<T> {
  const { repository, fs } = createInMemoryVerifyRepository();
  const { filePath } = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
  repository.commit({ [filePath]: HEAD_COMMIT_MESSAGE }, HEAD_COMMIT_MESSAGE);
  return callback(
    createStagingPayloadRunLifecycle({
      productDir: repository.productDir,
      filePath,
      git: repository.git,
      fs,
      realpath: inMemoryRealpath,
      readPayloadSource: async (path) => fs.readFile(path, STATE_STORE_TEXT_ENCODING),
    }),
  );
}
