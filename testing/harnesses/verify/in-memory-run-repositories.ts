/**
 * The repositories verify runs start in, held in memory for level-1 tests: the scripted repository
 * answers every git command, and the checkout and its `.spx/` store live in the in-memory file system.
 *
 * @module harnesses/verify/in-memory-run-repositories
 */

import { createHash } from "node:crypto";
import { dirname, join } from "node:path";

import { STATE_STORE_SCOPE_PATH, STATE_STORE_TEXT_ENCODING, type StateStoreFileSystem } from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { RECONCILIATION_WORKING_TREE_ACTION } from "@testing/generators/verify/reconciliation";
import {
  sampleVerifyTestValue,
  VERIFY_CHANGE_OPERATION,
  VERIFY_TEST_GENERATOR,
  type VerifyChangeOperation,
} from "@testing/generators/verify/verify";
import { createDelegatingStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import {
  createInMemoryVerifyRepository,
  IN_MEMORY_DEFAULT_BRANCH,
} from "@testing/harnesses/verify/in-memory-repository";
import { createLinkedFileSystem, createLinkedPaths, type LinkedPaths } from "@testing/harnesses/verify/linked-paths";
import {
  createVerifyChangeInventoryRepository,
  createVerifyCommitlessDirectory,
  createVerifyHeadCommitRepository,
  REPOSITORY_STATE_ENTRY_KIND,
  type RepositoryStateEntry,
  unrelatedWorkingTreePath,
  VERIFY_COMMITLESS_DIRECTORY,
  type VerifyChangeInventoryRepository,
  type VerifyCommitlessDirectory,
  type VerifyCommitlessDirectoryKind,
  type VerifyHeadCommitRepository,
} from "@testing/harnesses/verify/run-repositories";
import {
  SCRIPTED_REMOVAL,
  type ScriptedPathChange,
  type ScriptedRepository,
} from "@testing/harnesses/verify/scripted-repository";

const FILE_CONTENT = "Add the verified file";
const MODIFIED_FILE_CONTENT = `${FILE_CONTENT}\nmodified`;
const UNBORN_BRANCH = `${IN_MEMORY_DEFAULT_BRANCH}-unborn`;
const OUTSIDE_DIRECTORY_SUFFIX = "-outside";
const LINKED_STORE_DIRECTORY_SUFFIX = "-store";
const DIGEST_ALGORITHM = "sha256";
const DIGEST_ENCODING = "hex";

/**
 * `fs` with a count of its modifications, and the count at which each path was last modified: the
 * in-memory counterpart of a modification time.
 */
function createModificationTrackingFileSystem(fs: StateStoreFileSystem): {
  readonly fs: StateStoreFileSystem;
  readonly modifiedAt: ReadonlyMap<string, number>;
} {
  const modifiedAt = new Map<string, number>();
  let modifications = 0;
  const modified = (...paths: readonly string[]): void => {
    modifications += 1;
    for (const path of paths) {
      modifiedAt.set(path, modifications);
      modifiedAt.set(dirname(path), modifications);
    }
  };
  return {
    modifiedAt,
    fs: createDelegatingStateStoreFileSystem(fs, {
      mkdir: async (path, options) => {
        await fs.mkdir(path, options);
        modified(path);
      },
      writeFile: async (path, data, options) => {
        await fs.writeFile(path, data, options);
        modified(path);
      },
      appendFile: async (path, data) => {
        await fs.appendFile(path, data);
        modified(path);
      },
      link: async (existingPath, newPath) => {
        await fs.link(existingPath, newPath);
        modified(newPath);
      },
      rename: async (from, to) => {
        await fs.rename(from, to);
        modified(from, to);
      },
      rm: async (path, options) => {
        await fs.rm(path, options);
        modified(path);
      },
    }),
  };
}

/** An in-memory repository whose checkout directory exists in its file system, which follows symbolic links. */
interface InMemoryRunWorld {
  readonly repository: ScriptedRepository;
  readonly fs: StateStoreFileSystem;
  readonly linkedPaths: LinkedPaths;
  /** Every file and directory of the checkout and of each linked directory, ordered by path. */
  snapshotState(): Promise<readonly RepositoryStateEntry[]>;
  /** Write `content` at the product-relative `path` of the checkout. */
  writeCheckoutFile(path: string, content: string): Promise<void>;
}

async function createInMemoryRunWorld(): Promise<InMemoryRunWorld> {
  const { repository, fs: store } = createInMemoryVerifyRepository();
  const { productDir } = repository;
  const tracking = createModificationTrackingFileSystem(store);
  const linkedPaths = createLinkedPaths((path) => tracking.fs.lstat(path));
  const fs = createLinkedFileSystem(tracking.fs, linkedPaths.resolve);
  await fs.mkdir(productDir, { recursive: true });

  const entryOf = (
    path: string,
    kind: RepositoryStateEntry["kind"],
    digest: string | undefined,
  ): RepositoryStateEntry => ({ path, kind, mtimeMs: tracking.modifiedAt.get(path) ?? 0, digest });
  const entriesBelow = async (directory: string): Promise<readonly RepositoryStateEntry[]> => {
    const entries: RepositoryStateEntry[] = [entryOf(directory, REPOSITORY_STATE_ENTRY_KIND.DIRECTORY, undefined)];
    for (const entry of await store.readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (!entry.isFile()) {
        entries.push(...await entriesBelow(path));
        continue;
      }
      const content = await store.readFile(path, STATE_STORE_TEXT_ENCODING);
      const digest = createHash(DIGEST_ALGORITHM).update(content).digest(DIGEST_ENCODING);
      entries.push(entryOf(path, REPOSITORY_STATE_ENTRY_KIND.FILE, digest));
    }
    return entries;
  };

  return {
    repository,
    fs,
    linkedPaths,
    snapshotState: async () => {
      const entries: RepositoryStateEntry[] = [];
      for (const root of [productDir, ...linkedPaths.links.values()]) entries.push(...await entriesBelow(root));
      return entries.sort((left, right) => left.path.localeCompare(right.path));
    },
    writeCheckoutFile: async (path, content) => {
      const absoluteFile = join(productDir, path);
      await fs.mkdir(dirname(absoluteFile), { recursive: true });
      await fs.writeFile(absoluteFile, content);
    },
  };
}

/** Build the head-commit repository in memory and hand it to the callback. */
export async function withInMemoryVerifyHeadCommitRepository<T>(
  callback: (repository: VerifyHeadCommitRepository) => Promise<T>,
): Promise<T> {
  const { repository, fs, linkedPaths, snapshotState, writeCheckoutFile } = await createInMemoryRunWorld();
  const { productDir } = repository;
  const layout = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
  const baseCommit = repository.headCommit();
  const headCommit = repository.commit({ [layout.filePath]: FILE_CONTENT }, FILE_CONTENT);
  repository.setBranch(layout.headBranch, headCommit);
  repository.detachHead(baseCommit);
  return callback(
    createVerifyHeadCommitRepository({
      cwd: productDir,
      git: repository.git,
      fs,
      realpath: linkedPaths.realpath,
      baseCommit,
      headCommit,
      ...layout,
      writeCheckoutFile: async (path) => writeCheckoutFile(path, path),
      snapshotState,
      linkStateStore: async () => {
        const storeDirectory = `${productDir}${LINKED_STORE_DIRECTORY_SUFFIX}`;
        await fs.mkdir(storeDirectory, { recursive: true });
        linkedPaths.links.set(join(productDir, STATE_STORE_SCOPE_PATH.SPX_DIR), storeDirectory);
        return storeDirectory;
      },
      addLinkedWorktree: async () => {
        const worktreeDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.linkedWorktreeRoot(productDir));
        repository.addWorktree(worktreeDir, { detachedAt: baseCommit });
        return worktreeDir;
      },
    }),
  );
}

/** Build a directory of `kind` in memory and hand it to the callback. */
export async function withInMemoryVerifyCommitlessDirectory<T>(
  kind: VerifyCommitlessDirectoryKind,
  callback: (directory: VerifyCommitlessDirectory) => Promise<T>,
): Promise<T> {
  const { repository, fs, linkedPaths } = await createInMemoryRunWorld();
  const { filePath } = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
  const outside = kind === VERIFY_COMMITLESS_DIRECTORY.OUTSIDE_REPOSITORY;
  const cwd = outside ? `${repository.productDir}${OUTSIDE_DIRECTORY_SUFFIX}` : repository.productDir;
  if (!outside) repository.checkoutUnbornBranch(UNBORN_BRANCH);
  await fs.mkdir(cwd, { recursive: true });
  const binding = { cwd, git: repository.git, fs, realpath: linkedPaths.realpath };
  return callback(await createVerifyCommitlessDirectory(kind, binding, filePath));
}

/** What the head commit of `operation` changes on top of a commit that holds `sourcePath`. */
function changesOf(
  operation: VerifyChangeOperation,
  sourcePath: string,
  targetPath: string,
): Readonly<Record<string, ScriptedPathChange>> {
  switch (operation) {
    case VERIFY_CHANGE_OPERATION.ADD:
      return {};
    case VERIFY_CHANGE_OPERATION.MODIFY:
      return { [sourcePath]: MODIFIED_FILE_CONTENT };
    case VERIFY_CHANGE_OPERATION.TYPE_CHANGE:
      return { [sourcePath]: { linkTo: targetPath } };
    case VERIFY_CHANGE_OPERATION.DELETE:
      return { [sourcePath]: SCRIPTED_REMOVAL };
    case VERIFY_CHANGE_OPERATION.RENAME:
      return { [sourcePath]: SCRIPTED_REMOVAL, [targetPath]: FILE_CONTENT };
    case VERIFY_CHANGE_OPERATION.COPY:
      return { [targetPath]: FILE_CONTENT };
  }
}

/** Build the change-inventory repository for `operation` in memory and hand it to the callback. */
export async function withInMemoryVerifyChangeInventoryRepository<T>(
  operation: VerifyChangeOperation,
  callback: (repository: VerifyChangeInventoryRepository) => Promise<T>,
): Promise<T> {
  const { repository, fs, linkedPaths, snapshotState, writeCheckoutFile } = await createInMemoryRunWorld();
  const { productDir } = repository;
  const layout = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.changeOperationPaths());
  const emptyCommit = repository.headCommit();
  const sourceCommit = repository.commit({ [layout.sourcePath]: FILE_CONTENT }, FILE_CONTENT);
  // The operation adds the source path itself, so its base is the empty commit; every other
  // operation starts from the commit that holds the source path.
  const adds = operation === VERIFY_CHANGE_OPERATION.ADD;
  const baseCommit = adds ? emptyCommit : sourceCommit;
  const headCommit = adds
    ? sourceCommit
    : repository.commit(changesOf(operation, layout.sourcePath, layout.targetPath), operation);
  repository.setBranch(layout.headBranch, headCommit);
  repository.detachHead(baseCommit);

  const unrelatedPath = unrelatedWorkingTreePath(layout);
  const removeCheckoutFile = async (path: string): Promise<void> => fs.rm(join(productDir, path), { force: true });
  const checkOutBase = async (): Promise<void> => {
    for (const path of [layout.sourcePath, layout.targetPath, unrelatedPath]) await removeCheckoutFile(path);
    if (!adds) await writeCheckoutFile(layout.sourcePath, FILE_CONTENT);
  };
  await checkOutBase();

  return callback(
    createVerifyChangeInventoryRepository({
      cwd: productDir,
      git: repository.git,
      fs,
      realpath: linkedPaths.realpath,
      baseCommit,
      removeHeadBranch: async () => {
        repository.deleteBranch(layout.headBranch);
      },
      // No index stands beside the in-memory checkout, so a staged change is its working-tree change.
      dirtyWorkingTree: async (steps) => {
        for (const { action, content } of steps) {
          switch (action) {
            case RECONCILIATION_WORKING_TREE_ACTION.MODIFY_CHANGED_PATH:
              await writeCheckoutFile(layout.sourcePath, content);
              break;
            case RECONCILIATION_WORKING_TREE_ACTION.REMOVE_CHANGED_PATH:
            case RECONCILIATION_WORKING_TREE_ACTION.STAGE_REMOVAL_OF_CHANGED_PATH:
              await removeCheckoutFile(layout.sourcePath);
              break;
            case RECONCILIATION_WORKING_TREE_ACTION.STAGE_NEW_TARGET_PATH:
            case RECONCILIATION_WORKING_TREE_ACTION.WRITE_UNTRACKED_TARGET_PATH:
              await writeCheckoutFile(layout.targetPath, content);
              break;
            case RECONCILIATION_WORKING_TREE_ACTION.WRITE_UNRELATED_UNTRACKED_PATH:
              await writeCheckoutFile(unrelatedPath, content);
              break;
          }
        }
      },
      restoreWorkingTree: checkOutBase,
      observeGit: async () => repository.refs(),
      observeWorkingTree: snapshotState,
    }, layout),
  );
}
