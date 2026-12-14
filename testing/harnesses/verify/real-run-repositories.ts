/**
 * The repositories verify runs start in, built on real Git in temporary directories for level-2 tests.
 *
 * @module harnesses/verify/real-run-repositories
 */

import { copyFile, mkdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { GIT_ROOT_COMMAND } from "@/lib/git/root";
import { defaultStateStoreFileSystem, STATE_STORE_SCOPE_PATH } from "@/lib/state-store";
import { RECONCILIATION_WORKING_TREE_ACTION } from "@testing/generators/verify/reconciliation";
import {
  sampleVerifyTestValue,
  VERIFY_CHANGE_OPERATION,
  VERIFY_TEST_GENERATOR,
  type VerifyChangeOperation,
} from "@testing/generators/verify/verify";
import {
  GIT_TEST_FLAGS,
  GIT_TEST_REF,
  GIT_TEST_SUBCOMMANDS,
  readGit,
  runGit,
} from "@testing/harnesses/git-test-constants";
import {
  GIT_COMMIT_IDENTITY_ARGS,
  initializeVerifyRepository,
  realVerifyGitDependencies,
  snapshotRepositoryState,
  VERIFY_REPOSITORY_TEMP_PREFIX,
} from "@testing/harnesses/verify/repository";
import {
  createVerifyChangeInventoryRepository,
  createVerifyCommitlessDirectory,
  createVerifyHeadCommitRepository,
  unrelatedWorkingTreePath,
  VERIFY_COMMITLESS_DIRECTORY,
  type VerifyChangeInventoryRepository,
  type VerifyCommitlessDirectory,
  type VerifyCommitlessDirectoryKind,
  type VerifyHeadCommitRepository,
} from "@testing/harnesses/verify/run-repositories";
import { createTempDir, removeTempDir, withTempDir } from "@testing/harnesses/with-temp-dir";

const MODIFIED_CONTENT_SUFFIX = "\nmodified";

/** Write `content` at the product-relative `path` of the checkout at `productDir`. */
async function writeCheckoutFile(productDir: string, path: string, content: string): Promise<void> {
  const absoluteFile = join(productDir, path);
  await mkdir(dirname(absoluteFile), { recursive: true });
  await writeFile(absoluteFile, content);
}

/**
 * Create the head-commit repository in a temporary directory and hand it to the callback. The
 * directory and every run recorded under its `.spx/` store are removed when the callback settles.
 */
export async function withVerifyHeadCommitRepository<T>(
  callback: (repository: VerifyHeadCommitRepository) => Promise<T>,
): Promise<T> {
  return withTempDir(VERIFY_REPOSITORY_TEMP_PREFIX, async (tempDir) => {
    const productDir = await realpath(tempDir);
    const layout = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
    const commits = await initializeVerifyRepository(productDir, layout.filePath);
    await runGit(productDir, [GIT_TEST_SUBCOMMANDS.CHECKOUT, GIT_TEST_FLAGS.DETACH, commits.baseCommit]);
    // Forced, because the drawn branch name may coincide with the default branch the commits landed on.
    await runGit(productDir, [
      GIT_TEST_SUBCOMMANDS.BRANCH,
      GIT_TEST_FLAGS.FORCE,
      layout.headBranch,
      commits.headCommit,
    ]);
    const linkedDirectories: string[] = [];
    const createLinkedDirectory = async (): Promise<string> => {
      const created = await createTempDir(VERIFY_REPOSITORY_TEMP_PREFIX);
      linkedDirectories.push(created);
      return realpath(created);
    };

    try {
      return await callback(
        createVerifyHeadCommitRepository({
          cwd: productDir,
          git: realVerifyGitDependencies(),
          fs: defaultStateStoreFileSystem,
          ...commits,
          ...layout,
          writeCheckoutFile: async (path) => writeCheckoutFile(productDir, path, path),
          snapshotState: async () => snapshotRepositoryState(productDir),
          linkStateStore: async () => {
            const storeDirectory = await createLinkedDirectory();
            await symlink(storeDirectory, join(productDir, STATE_STORE_SCOPE_PATH.SPX_DIR));
            return storeDirectory;
          },
          addLinkedWorktree: async () => {
            const worktreeDir = await createLinkedDirectory();
            await runGit(productDir, [
              GIT_TEST_SUBCOMMANDS.WORKTREE,
              GIT_TEST_SUBCOMMANDS.ADD,
              GIT_TEST_FLAGS.DETACH,
              worktreeDir,
              commits.baseCommit,
            ]);
            return worktreeDir;
          },
        }),
      );
    } finally {
      await Promise.all(linkedDirectories.map(async (directory) => removeTempDir(directory).catch(() => {})));
    }
  });
}

/**
 * Create a directory of `kind` in a temporary directory and hand it to the callback. Its git
 * dependencies bound repository discovery at the directory itself — git never searches its parent or
 * anything above — so a repository could be found only in the directory. The directory and every run
 * recorded under its `.spx/` store are removed when the callback settles.
 */
export async function withVerifyCommitlessDirectory<T>(
  kind: VerifyCommitlessDirectoryKind,
  callback: (directory: VerifyCommitlessDirectory) => Promise<T>,
): Promise<T> {
  return withTempDir(VERIFY_REPOSITORY_TEMP_PREFIX, async (tempDir) => {
    const productDir = await realpath(tempDir);
    const { filePath } = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
    if (kind === VERIFY_COMMITLESS_DIRECTORY.UNBORN_HEAD) await runGit(productDir, [GIT_TEST_SUBCOMMANDS.INIT]);
    const binding = {
      cwd: productDir,
      git: realVerifyGitDependencies(dirname(productDir)),
      fs: defaultStateStoreFileSystem,
    };
    return callback(await createVerifyCommitlessDirectory(kind, binding, filePath));
  });
}

async function applyChangeOperation(
  productDir: string,
  operation: VerifyChangeOperation,
  sourcePath: string,
  targetPath: string,
): Promise<void> {
  const absoluteSource = join(productDir, sourcePath);
  const absoluteTarget = join(productDir, targetPath);
  switch (operation) {
    case VERIFY_CHANGE_OPERATION.ADD:
      return;
    case VERIFY_CHANGE_OPERATION.MODIFY:
      await writeFile(absoluteSource, `${sourcePath}${MODIFIED_CONTENT_SUFFIX}`);
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, sourcePath]);
      return;
    case VERIFY_CHANGE_OPERATION.TYPE_CHANGE:
      await rm(absoluteSource);
      await symlink(targetPath, absoluteSource);
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, sourcePath]);
      return;
    case VERIFY_CHANGE_OPERATION.DELETE:
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.RM, sourcePath]);
      return;
    case VERIFY_CHANGE_OPERATION.RENAME:
      await mkdir(dirname(absoluteTarget), { recursive: true });
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.MV, sourcePath, targetPath]);
      return;
    case VERIFY_CHANGE_OPERATION.COPY:
      await mkdir(dirname(absoluteTarget), { recursive: true });
      await copyFile(absoluteSource, absoluteTarget);
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, targetPath]);
      return;
  }
}

/**
 * Create the change-inventory repository for `operation` in a temporary directory and hand it to the
 * callback. The directory and every run recorded under its `.spx/` store are removed when the
 * callback settles.
 */
export async function withVerifyChangeInventoryRepository<T>(
  operation: VerifyChangeOperation,
  callback: (repository: VerifyChangeInventoryRepository) => Promise<T>,
): Promise<T> {
  return withTempDir(VERIFY_REPOSITORY_TEMP_PREFIX, async (tempDir) => {
    const productDir = await realpath(tempDir);
    const layout = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.changeOperationPaths());
    const initial = await initializeVerifyRepository(productDir, layout.sourcePath);
    // The operation adds the source path itself, so its base is the empty commit; every other
    // operation starts from the commit that holds the source path.
    const baseCommit = operation === VERIFY_CHANGE_OPERATION.ADD ? initial.baseCommit : initial.headCommit;
    if (operation !== VERIFY_CHANGE_OPERATION.ADD) {
      await applyChangeOperation(productDir, operation, layout.sourcePath, layout.targetPath);
      await runGit(productDir, [
        ...GIT_COMMIT_IDENTITY_ARGS,
        GIT_TEST_SUBCOMMANDS.COMMIT,
        GIT_TEST_FLAGS.COMMIT_MESSAGE,
        operation,
      ]);
    }
    const headCommit = await readGit(productDir, [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD]);
    await runGit(productDir, [GIT_TEST_SUBCOMMANDS.CHECKOUT, GIT_TEST_FLAGS.DETACH, baseCommit]);
    await runGit(productDir, [GIT_TEST_SUBCOMMANDS.BRANCH, GIT_TEST_FLAGS.FORCE, layout.headBranch, headCommit]);
    const unrelatedPath = unrelatedWorkingTreePath(layout);
    return callback(
      createVerifyChangeInventoryRepository({
        cwd: productDir,
        git: realVerifyGitDependencies(),
        fs: defaultStateStoreFileSystem,
        baseCommit,
        removeHeadBranch: async () => {
          await runGit(productDir, [
            GIT_TEST_SUBCOMMANDS.UPDATE_REF,
            GIT_TEST_FLAGS.DELETE,
            `${GIT_TEST_REF.LOCAL_BRANCH_PREFIX}${layout.headBranch}`,
          ]);
        },
        dirtyWorkingTree: async (steps) => {
          for (const { action, content } of steps) {
            switch (action) {
              case RECONCILIATION_WORKING_TREE_ACTION.MODIFY_CHANGED_PATH:
                await writeCheckoutFile(productDir, layout.sourcePath, content);
                break;
              case RECONCILIATION_WORKING_TREE_ACTION.REMOVE_CHANGED_PATH:
                await rm(join(productDir, layout.sourcePath), { force: true });
                break;
              case RECONCILIATION_WORKING_TREE_ACTION.STAGE_REMOVAL_OF_CHANGED_PATH:
                await runGit(productDir, [
                  GIT_TEST_SUBCOMMANDS.RM,
                  GIT_TEST_FLAGS.FORCE,
                  GIT_TEST_FLAGS.IGNORE_UNMATCH,
                  layout.sourcePath,
                ]);
                break;
              case RECONCILIATION_WORKING_TREE_ACTION.STAGE_NEW_TARGET_PATH:
                await writeCheckoutFile(productDir, layout.targetPath, content);
                await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, layout.targetPath]);
                break;
              case RECONCILIATION_WORKING_TREE_ACTION.WRITE_UNTRACKED_TARGET_PATH:
                await writeCheckoutFile(productDir, layout.targetPath, content);
                break;
              case RECONCILIATION_WORKING_TREE_ACTION.WRITE_UNRELATED_UNTRACKED_PATH:
                await writeCheckoutFile(productDir, unrelatedPath, content);
                break;
            }
          }
        },
        restoreWorkingTree: async () => {
          await runGit(productDir, [
            GIT_TEST_SUBCOMMANDS.RESTORE,
            GIT_TEST_FLAGS.SOURCE_HEAD,
            GIT_TEST_FLAGS.STAGED,
            GIT_TEST_FLAGS.WORKTREE,
            GIT_TEST_FLAGS.PATHSPEC_SEPARATOR,
            ".",
          ]);
          for (const path of [layout.targetPath, unrelatedPath]) {
            await rm(join(productDir, path), { force: true });
          }
        },
        observeGit: async () => ({
          head: await readGit(productDir, [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD]),
          refs: await readGit(productDir, [GIT_TEST_SUBCOMMANDS.FOR_EACH_REF]),
          index: await readGit(productDir, [GIT_TEST_SUBCOMMANDS.LS_FILES, GIT_TEST_FLAGS.STAGE]),
          status: await readGit(productDir, [GIT_TEST_SUBCOMMANDS.STATUS, GIT_TEST_FLAGS.PORCELAIN]),
        }),
        observeWorkingTree: async () => snapshotRepositoryState(productDir),
      }, layout),
    );
  });
}
