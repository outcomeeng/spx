import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { execa } from "execa";

import type { CliCommandResult } from "@/config/types";
import { VERIFY_SCOPE_SEPARATOR, VERIFY_SCOPE_TYPE } from "@/domains/verify/verify";
import { type JournalEvent, type JsonValue } from "@/lib/agent-run-journal";
import { GIT_DIR_BASENAME, GIT_ROOT_COMMAND, type GitDependencies } from "@/lib/git/root";
import {
  defaultStateStoreFileSystem,
  STATE_STORE_SCOPE_PATH,
  STATE_STORE_TEXT_ENCODING,
  type StateStoreFileSystem,
} from "@/lib/state-store";
import type { ChangeRunsScenario } from "@testing/generators/verify/change-runs";
import {
  RECONCILIATION_WORKING_TREE_ACTION,
  type ReconciliationWorkingTreeStep,
} from "@testing/generators/verify/reconciliation";
import {
  sampleVerifyTestValue,
  VERIFY_CHANGE_OPERATION,
  VERIFY_TEST_GENERATOR,
  type VerifyChangeOperation,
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
  type AppendedRepositoryScope,
  createVerifyCommittedFileRepository,
  createVerifyFinishRepository,
  createVerifyRunStarter,
  sampleFinishRepositoryLayout,
  type StartedRepositoryRun,
  type VerifyCommittedFileRepository,
  type VerifyFinishRepository,
  type VerifyFinishRepositoryWorld,
} from "@testing/harnesses/verify/finish-repository";
import {
  createStagingPayloadRunLifecycle,
  type StagingPayloadRunLifecycle,
} from "@testing/harnesses/verify/payload-run";
import { createTempDir, removeTempDir, withTempDir } from "@testing/harnesses/with-temp-dir";

const CHANGE_RUNS_TEMP_PREFIX = "verify-change-runs-";

const VERIFY_REPOSITORY_TEMP_PREFIX = "verify-repository-";
const GIT_FAILURE_EXIT_CODE = 1;
const BASE_COMMIT_MESSAGE = "Initialize verify repository fixture";
const HEAD_COMMIT_MESSAGE = "Add the verified file";
const GIT_TEST_WORKTREE_ADD = "add";

/** The two commits a verify repository fixture holds: an empty base commit and a head commit adding one file. */
export interface VerifyRepositoryCommits {
  readonly baseCommit: string;
  readonly headCommit: string;
}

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
      const result = await execa(command, [...args], {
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
export async function initializeVerifyRepository(
  productDir: string,
  filePath: string,
): Promise<VerifyRepositoryCommits> {
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.INIT]);
  await runGit(productDir, [GIT_ROOT_COMMAND.CONFIG, GIT_TEST_CONFIG.EMAIL_KEY, GIT_TEST_CONFIG.EMAIL]);
  await runGit(productDir, [GIT_ROOT_COMMAND.CONFIG, GIT_TEST_CONFIG.USER_NAME_KEY, GIT_TEST_CONFIG.USER_NAME]);
  await runGit(productDir, [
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
  await runGit(productDir, [GIT_TEST_SUBCOMMANDS.COMMIT, GIT_TEST_FLAGS.COMMIT_MESSAGE, HEAD_COMMIT_MESSAGE]);
  const headCommit = await readGit(productDir, [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD]);
  return { baseCommit, headCommit };
}

/** The `describe.each` title format that names one verification type. */
export const VERIFICATION_TYPE_CASE_TITLE = "verification type %s";

/** The kinds of entry a repository state snapshot records. */
export const REPOSITORY_STATE_ENTRY_KIND = {
  FILE: "file",
  DIRECTORY: "directory",
} as const;

export type RepositoryStateEntryKind = (typeof REPOSITORY_STATE_ENTRY_KIND)[keyof typeof REPOSITORY_STATE_ENTRY_KIND];

/**
 * One file or directory of a repository's checkout, at its canonical path with every symbolic link
 * resolved: its kind, its modification time, and, for a file, the digest of its content.
 */
export interface RepositoryStateEntry {
  readonly path: string;
  readonly kind: RepositoryStateEntryKind;
  readonly mtimeMs: number;
  readonly digest: string | undefined;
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
 * A real Git repository whose checkout is detached at the base commit while the head commit stays
 * reachable through the branch `headBranch`, so the commit a changeset range names differs from the
 * checkout's HEAD. `startRun` opens a run of the given scope type through the production `start`
 * operation — a changeset scope as `<baseCommit>..<headBranch>`, a file scope as `filePath` — and
 * returns the run-context events the run's journal holds; `appendScope` records scope evidence on
 * such a run through the production `scope add` operation and returns the scope events the journal
 * then holds.
 */
export interface VerifyHeadCommitRepository extends VerifyRepositoryCommits {
  readonly productDir: string;
  readonly filePath: string;
  readonly headBranch: string;
  /**
   * Start a run of `scopeType`, of `verificationType` when given and of a drawn verification type
   * otherwise, bound to the `expectations` source when given.
   */
  startRun(scopeType: string, verificationType?: string, expectations?: string): Promise<StartedRepositoryRun>;
  /** Append `payload` as scope evidence to a started run through the production `scope add` operation. */
  appendScope(run: StartedRepositoryRun, payload: JsonValue): Promise<AppendedRepositoryScope>;
  /** Write a file at the product-relative `path` into the checkout without adding it to any commit. */
  writeCheckoutFile(path: string): Promise<void>;
  /** Reconcile a started run's judged scope through the production reconciliation operation. */
  reconcile(run: StartedRepositoryRun): Promise<CliCommandResult>;
  /**
   * Ask the production write-path report for the directories a run of `scopeType` and
   * `verificationType` writes, of a drawn verification type when none is given.
   */
  reportWritePaths(scopeType: string, verificationType?: string): Promise<CliCommandResult>;
  /** Observe every file and directory of the checkout, the Git directory excluded, at canonical paths. */
  snapshotState(): Promise<readonly RepositoryStateEntry[]>;
  /**
   * Replace the checkout's state store location with a symbolic link to an empty directory outside
   * the checkout, and return that directory's canonical path.
   */
  linkStateStore(): Promise<string>;
  /**
   * Add a linked Git worktree of this repository, outside the checkout and detached at the base
   * commit, and bind the production `start` and write-path report operations to run from it.
   */
  linkWorktree(): Promise<VerifyLinkedWorktree>;
}

/**
 * A linked Git worktree of a verify repository: `worktreeDir` is its canonical root, which differs
 * from the repository's checkout directory. `startRun` and `reportWritePaths` invoke the production
 * operations with the worktree as the working directory.
 */
export interface VerifyLinkedWorktree {
  readonly worktreeDir: string;
  startRun(scopeType: string, verificationType?: string): Promise<StartedRepositoryRun>;
  reportWritePaths(scopeType: string, verificationType?: string): Promise<CliCommandResult>;
}

/** The operations that report a selector's write paths and start a run of it. */
export type WritePathRunner = Omit<VerifyLinkedWorktree, "worktreeDir">;

/**
 * What one write-path report followed by one started run observed: the report command result, the
 * started run, the checkout's paths before and after the run, and the directories of the files the
 * run then created.
 */
export interface ObservedWritePathRun {
  readonly reported: CliCommandResult;
  readonly run: StartedRepositoryRun;
  readonly before: ReadonlySet<string>;
  readonly after: ReadonlySet<string>;
  readonly writtenDirectories: readonly string[];
}

/**
 * Ask `runner` for the write-path report of `scopeType` and `verificationType`, then start a run of
 * the same selector through `runner` and observe the checkout's state around the run. `runner` is the
 * repository or one of its linked worktrees; the observations are returned without any verdict.
 */
export async function observeWritePathRun(
  repository: VerifyHeadCommitRepository,
  runner: WritePathRunner,
  scopeType: string,
  verificationType: string,
): Promise<ObservedWritePathRun> {
  const reported = await runner.reportWritePaths(scopeType, verificationType);
  const beforeEntries = await repository.snapshotState();
  const run = await runner.startRun(scopeType, verificationType);
  const afterEntries = await repository.snapshotState();
  const before = new Set(beforeEntries.map((entry) => entry.path));
  return {
    reported,
    run,
    before,
    after: new Set(afterEntries.map((entry) => entry.path)),
    writtenDirectories: afterEntries
      .filter((entry) => entry.kind === REPOSITORY_STATE_ENTRY_KIND.FILE && !before.has(entry.path))
      .map((entry) => dirname(entry.path)),
  };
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
    const { appendScope, reconcile, reportWritePaths, startRun } = createVerifyRunStarter({
      cwd: productDir,
      git: realVerifyGitDependencies(),
      fs: defaultStateStoreFileSystem,
    });
    const scopeFor = (scopeType: string): string =>
      scopeType === VERIFY_SCOPE_TYPE.CHANGESET
        ? `${commits.baseCommit}${VERIFY_SCOPE_SEPARATOR}${layout.headBranch}`
        : layout.filePath;
    const linkedStoreDirectories: string[] = [];
    const linkedWorktreeDirectories: string[] = [];

    try {
      return await callback({
        productDir,
        filePath: layout.filePath,
        headBranch: layout.headBranch,
        ...commits,
        startRun: async (scopeType, verificationType, expectations) =>
          startRun(scopeType, scopeFor(scopeType), verificationType, expectations),
        appendScope,
        reconcile,
        writeCheckoutFile: async (path) => {
          const absoluteFile = join(productDir, path);
          await mkdir(dirname(absoluteFile), { recursive: true });
          await writeFile(absoluteFile, path);
        },
        reportWritePaths: async (scopeType, verificationType) =>
          reportWritePaths(scopeType, scopeFor(scopeType), verificationType),
        snapshotState: async () => snapshotRepositoryState(productDir),
        linkStateStore: async () => {
          const createdDirectory = await createTempDir(VERIFY_REPOSITORY_TEMP_PREFIX);
          linkedStoreDirectories.push(createdDirectory);
          const storeDirectory = await realpath(createdDirectory);
          await symlink(storeDirectory, join(productDir, STATE_STORE_SCOPE_PATH.SPX_DIR));
          return storeDirectory;
        },
        linkWorktree: async () => {
          const createdDirectory = await createTempDir(VERIFY_REPOSITORY_TEMP_PREFIX);
          linkedWorktreeDirectories.push(createdDirectory);
          const worktreeDir = await realpath(createdDirectory);
          await runGit(productDir, [
            GIT_TEST_SUBCOMMANDS.WORKTREE,
            GIT_TEST_WORKTREE_ADD,
            GIT_TEST_FLAGS.DETACH,
            worktreeDir,
            commits.baseCommit,
          ]);
          const linked = createVerifyRunStarter({
            cwd: worktreeDir,
            git: realVerifyGitDependencies(),
            fs: defaultStateStoreFileSystem,
          });
          return {
            worktreeDir,
            startRun: async (scopeType, verificationType) =>
              linked.startRun(scopeType, scopeFor(scopeType), verificationType),
            reportWritePaths: async (scopeType, verificationType) =>
              linked.reportWritePaths(scopeType, scopeFor(scopeType), verificationType),
          };
        },
      });
    } finally {
      await Promise.all(
        linkedWorktreeDirectories.map(async (directory) => removeTempDir(directory).catch(() => {})),
      );
      await Promise.all(linkedStoreDirectories.map(async (directory) => removeTempDir(directory).catch(() => {})));
    }
  });
}

/**
 * A temporary directory that no Git repository encloses. The git dependencies its runs use bound
 * repository discovery at the directory itself — git never searches its parent or anything above —
 * so the directory's own entries are the only place a repository could be found. `gitEntries` lists
 * the directory's entries named like a Git directory, read before any run starts; `startFileRun` opens
 * a file-scope run on `filePath` through the production `start` operation with those dependencies, and
 * `appendScope` records scope evidence on such a run through the production `scope add` operation.
 */
export interface VerifyOutsideRepositoryDirectory {
  readonly productDir: string;
  readonly filePath: string;
  readonly gitEntries: readonly string[];
  /** Start a file-scope run, of `verificationType` when given and of a drawn verification type otherwise. */
  startFileRun(verificationType?: string): Promise<StartedRepositoryRun>;
  /** Append `payload` as scope evidence to a started run through the production `scope add` operation. */
  appendScope(run: StartedRepositoryRun, payload: JsonValue): Promise<AppendedRepositoryScope>;
}

/**
 * Create a directory outside any Git repository in a temporary directory and hand it to the callback.
 * The directory and every run recorded under its `.spx/` store are removed when the callback settles.
 */
export async function withVerifyOutsideRepositoryDirectory<T>(
  callback: (directory: VerifyOutsideRepositoryDirectory) => Promise<T>,
): Promise<T> {
  return withTempDir(VERIFY_REPOSITORY_TEMP_PREFIX, async (tempDir) => {
    const productDir = await realpath(tempDir);
    const layout = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
    const gitEntries = (await readdir(productDir)).filter((entry) => entry === GIT_DIR_BASENAME);
    const { appendScope, startRun } = createVerifyRunStarter({
      cwd: productDir,
      git: realVerifyGitDependencies(dirname(productDir)),
      fs: defaultStateStoreFileSystem,
    });
    return callback({
      productDir,
      filePath: layout.filePath,
      gitEntries,
      startFileRun: async (verificationType) => startRun(VERIFY_SCOPE_TYPE.FILE, layout.filePath, verificationType),
      appendScope,
    });
  });
}

/**
 * A real Git repository initialized with `git init` that holds no commit, so its HEAD names a branch
 * no commit exists for. Its git dependencies bound repository discovery at the repository itself.
 * `headVerifyExitCode` is the exit code `git rev-parse --verify HEAD` reported in the repository,
 * read before any run starts; `startFileRun` opens a file-scope run on `filePath` through the
 * production `start` operation.
 */
export interface VerifyUnbornHeadRepository {
  readonly productDir: string;
  readonly filePath: string;
  readonly headVerifyExitCode: number;
  /** Start a file-scope run, of `verificationType` when given and of a drawn verification type otherwise. */
  startFileRun(verificationType?: string): Promise<StartedRepositoryRun>;
}

/**
 * Create the unborn-HEAD repository in a temporary directory and hand it to the callback. The
 * directory and every run recorded under its `.spx/` store are removed when the callback settles.
 */
export async function withVerifyUnbornHeadRepository<T>(
  callback: (repository: VerifyUnbornHeadRepository) => Promise<T>,
): Promise<T> {
  return withTempDir(VERIFY_REPOSITORY_TEMP_PREFIX, async (tempDir) => {
    const productDir = await realpath(tempDir);
    const layout = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
    await runGit(productDir, [GIT_TEST_SUBCOMMANDS.INIT]);
    const git = realVerifyGitDependencies(dirname(productDir));
    const headVerify = await git.execa(
      GIT_ROOT_COMMAND.EXECUTABLE,
      [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.VERIFY, GIT_ROOT_COMMAND.HEAD],
      { cwd: productDir },
    );
    const { startRun } = createVerifyRunStarter({ cwd: productDir, git: git, fs: defaultStateStoreFileSystem });
    return callback({
      productDir,
      filePath: layout.filePath,
      headVerifyExitCode: headVerify.exitCode,
      startFileRun: async (verificationType) => startRun(VERIFY_SCOPE_TYPE.FILE, layout.filePath, verificationType),
    });
  });
}

/**
 * A real Git repository whose base commit and head commit differ by exactly one change operation on
 * `sourcePath`, with `targetPath` the path a move or copy produces. The checkout is detached at the
 * base commit and the head commit stays reachable through `headBranch`. `startChangesetRun` opens a
 * changeset-scoped run over `<base>..<headBranch>` through the production `start` operation and
 * returns the run-context events the run's journal holds.
 */
export interface VerifyChangeInventoryRepository extends VerifyRepositoryCommits {
  readonly productDir: string;
  readonly sourcePath: string;
  readonly targetPath: string;
  startChangesetRun(verificationType?: string): Promise<StartedRepositoryRun>;
  /** Append `payload` as scope evidence to a started run through the production `scope add` operation. */
  appendScope(run: StartedRepositoryRun, payload: JsonValue): Promise<AppendedRepositoryScope>;
  /** Reconcile a started run's judged scope through the production reconciliation operation. */
  reconcile(run: StartedRepositoryRun): Promise<CliCommandResult>;
  /** Remove the branch that names the changeset head, so the run's changeset selector no longer resolves. */
  removeHeadBranch(): Promise<void>;
  /**
   * Dirty the checkout without committing by applying `steps` in order: each modifies, removes, or
   * stages the changed path, writes or stages the target path, or writes a path outside the
   * changeset. The commits and every recorded run stay as they were.
   */
  dirtyWorkingTree(steps: readonly ReconciliationWorkingTreeStep[]): Promise<void>;
  /** Return the checkout's index and working tree to the head of the checkout, removing every path `dirtyWorkingTree` wrote. */
  restoreWorkingTree(): Promise<void>;
  /** Observe the run's journal events and the repository's HEAD, refs, index, working-tree status, and every file of the checkout. */
  observe(run: StartedRepositoryRun): Promise<VerifyRepositoryObservation>;
}

/** What an observation of a run and its repository reads, compared before and after an operation to show it changed nothing. */
export interface VerifyRepositoryObservation {
  readonly events: readonly JournalEvent[];
  readonly head: string;
  readonly refs: string;
  readonly index: string;
  readonly status: string;
  readonly workingTree: readonly RepositoryStateEntry[];
}

const MODIFIED_CONTENT_SUFFIX = "\nmodified";
const UNRELATED_UNTRACKED_PATH_SUFFIX = ".untracked";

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
      await writeFile(absoluteSource, `${HEAD_COMMIT_MESSAGE}${MODIFIED_CONTENT_SUFFIX}`);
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
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.COMMIT, GIT_TEST_FLAGS.COMMIT_MESSAGE, operation]);
    }
    const headCommit = await readGit(productDir, [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD]);
    await runGit(productDir, [GIT_TEST_SUBCOMMANDS.CHECKOUT, GIT_TEST_FLAGS.DETACH, baseCommit]);
    await runGit(productDir, [GIT_TEST_SUBCOMMANDS.BRANCH, GIT_TEST_FLAGS.FORCE, layout.headBranch, headCommit]);
    const { startRun, appendScope, reconcile, readEvents } = createVerifyRunStarter({
      cwd: productDir,
      git: realVerifyGitDependencies(),
      fs: defaultStateStoreFileSystem,
    });
    const scope = `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${layout.headBranch}`;
    return callback({
      productDir,
      sourcePath: layout.sourcePath,
      targetPath: layout.targetPath,
      baseCommit,
      headCommit,
      startChangesetRun: async (verificationType) => startRun(VERIFY_SCOPE_TYPE.CHANGESET, scope, verificationType),
      appendScope,
      reconcile,
      removeHeadBranch: async () => {
        await runGit(productDir, [
          GIT_TEST_SUBCOMMANDS.UPDATE_REF,
          GIT_TEST_FLAGS.DELETE,
          `${GIT_TEST_REF.LOCAL_BRANCH_PREFIX}${layout.headBranch}`,
        ]);
      },
      dirtyWorkingTree: async (steps) => {
        const unrelatedPath = `${layout.sourcePath}${UNRELATED_UNTRACKED_PATH_SUFFIX}`;
        const writeAt = async (path: string, content: string): Promise<void> => {
          await mkdir(dirname(join(productDir, path)), { recursive: true });
          await writeFile(join(productDir, path), content);
        };
        for (const { action, content } of steps) {
          switch (action) {
            case RECONCILIATION_WORKING_TREE_ACTION.MODIFY_CHANGED_PATH:
              await writeAt(layout.sourcePath, content);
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
              await writeAt(layout.targetPath, content);
              await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, layout.targetPath]);
              break;
            case RECONCILIATION_WORKING_TREE_ACTION.WRITE_UNTRACKED_TARGET_PATH:
              await writeAt(layout.targetPath, content);
              break;
            case RECONCILIATION_WORKING_TREE_ACTION.WRITE_UNRELATED_UNTRACKED_PATH:
              await writeAt(unrelatedPath, content);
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
        for (const path of [layout.targetPath, `${layout.sourcePath}${UNRELATED_UNTRACKED_PATH_SUFFIX}`]) {
          await rm(join(productDir, path), { force: true });
        }
      },
      observe: async (run) => ({
        events: await readEvents(run),
        head: await readGit(productDir, [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD]),
        refs: await readGit(productDir, [GIT_TEST_SUBCOMMANDS.FOR_EACH_REF]),
        index: await readGit(productDir, [GIT_TEST_SUBCOMMANDS.LS_FILES, GIT_TEST_FLAGS.STAGE]),
        status: await readGit(productDir, [GIT_TEST_SUBCOMMANDS.STATUS, GIT_TEST_FLAGS.PORCELAIN]),
        workingTree: await snapshotRepositoryState(productDir),
      }),
    });
  });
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
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.COMMIT, GIT_TEST_FLAGS.COMMIT_MESSAGE, path]);
      const commit = await readGit(productDir, [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD]);
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.CHECKOUT, GIT_TEST_FLAGS.DETACH, initial.headCommit]);
      return commit;
    },
    setBranch: async (branch, commit) => {
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.BRANCH, GIT_TEST_FLAGS.FORCE, branch, commit]);
    },
  };
}

/** A real repository with one empty commit, and the git runner and file system the production operations run against. */
export interface RealVerifyRepositoryBinding {
  readonly productDir: string;
  readonly git: GitDependencies;
  readonly fs: StateStoreFileSystem;
}

/**
 * Create a real repository holding one empty commit in a temporary directory and hand its binding to
 * the callback. The directory and every run recorded under its `.spx/` store are removed when the
 * callback settles.
 */
export async function withRealVerifyRepository<T>(
  callback: (binding: RealVerifyRepositoryBinding) => Promise<T>,
): Promise<T> {
  return withTempDir(VERIFY_REPOSITORY_TEMP_PREFIX, async (tempDir) => {
    const productDir = await realpath(tempDir);
    await runGit(productDir, [GIT_TEST_SUBCOMMANDS.INIT]);
    await runGit(productDir, [GIT_ROOT_COMMAND.CONFIG, GIT_TEST_CONFIG.EMAIL_KEY, GIT_TEST_CONFIG.EMAIL]);
    await runGit(productDir, [GIT_ROOT_COMMAND.CONFIG, GIT_TEST_CONFIG.USER_NAME_KEY, GIT_TEST_CONFIG.USER_NAME]);
    await runGit(productDir, [
      GIT_TEST_SUBCOMMANDS.COMMIT,
      GIT_TEST_FLAGS.ALLOW_EMPTY,
      GIT_TEST_FLAGS.COMMIT_MESSAGE,
      BASE_COMMIT_MESSAGE,
    ]);
    return callback({ productDir, git: realVerifyGitDependencies(), fs: defaultStateStoreFileSystem });
  });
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
