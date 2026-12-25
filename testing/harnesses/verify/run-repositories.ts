/**
 * The repositories verify runs start in, over an injected world, so the same operations run against
 * an in-memory repository at level 1 and a real repository at level 2.
 *
 * @module harnesses/verify/run-repositories
 */

import { dirname } from "node:path";

import type { CliCommandResult } from "@/config/types";
import { VERIFY_SCOPE_SEPARATOR, VERIFY_SCOPE_TYPE } from "@/domains/verify/verify";
import type { JournalEvent, JsonValue } from "@/lib/agent-run-journal";
import { GIT_HEAD_SHA_ARGS, GIT_ROOT_COMMAND, GIT_SHOW_TOPLEVEL_ARGS } from "@/lib/git/root";
import type { ReconciliationWorkingTreeStep } from "@testing/generators/verify/reconciliation";
import type { VerifyChangeOperationPaths } from "@testing/generators/verify/verify";
import {
  type AppendedRepositoryScope,
  createVerifyRunStarter,
  type StartedRepositoryRun,
  type VerifyRunBinding,
} from "@testing/harnesses/verify/finish-repository";

/** The two commits a verify repository fixture holds: an empty base commit and a head commit adding one file. */
export interface VerifyRepositoryCommits {
  readonly baseCommit: string;
  readonly headCommit: string;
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
 * A Git repository whose checkout is detached at the base commit while the head commit stays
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
   * Add a linked Git worktree of this repository, detached at the base commit, and bind the
   * production `start` and write-path report operations to run from it.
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

/** The world a head-commit repository is built on, at the state `VerifyHeadCommitRepository` describes. */
export interface VerifyHeadCommitWorld extends VerifyRunBinding, VerifyRepositoryCommits {
  readonly filePath: string;
  readonly headBranch: string;
  writeCheckoutFile(path: string): Promise<void>;
  snapshotState(): Promise<readonly RepositoryStateEntry[]>;
  linkStateStore(): Promise<string>;
  /** Add a linked worktree detached at the base commit and return its canonical root. */
  addLinkedWorktree(): Promise<string>;
}

/** The head-commit repository on `world`. */
export function createVerifyHeadCommitRepository(world: VerifyHeadCommitWorld): VerifyHeadCommitRepository {
  const { appendScope, reconcile, reportWritePaths, startRun } = createVerifyRunStarter(world);
  const scopeFor = (scopeType: string): string =>
    scopeType === VERIFY_SCOPE_TYPE.CHANGESET
      ? `${world.baseCommit}${VERIFY_SCOPE_SEPARATOR}${world.headBranch}`
      : world.filePath;
  return {
    productDir: world.cwd,
    filePath: world.filePath,
    headBranch: world.headBranch,
    baseCommit: world.baseCommit,
    headCommit: world.headCommit,
    startRun: async (scopeType, verificationType, expectations) =>
      startRun(scopeType, scopeFor(scopeType), verificationType, expectations),
    appendScope,
    reconcile,
    writeCheckoutFile: world.writeCheckoutFile,
    reportWritePaths: async (scopeType, verificationType) =>
      reportWritePaths(scopeType, scopeFor(scopeType), verificationType),
    snapshotState: world.snapshotState,
    linkStateStore: world.linkStateStore,
    linkWorktree: async () => {
      const worktreeDir = await world.addLinkedWorktree();
      const linked = createVerifyRunStarter({ ...world, cwd: worktreeDir });
      return {
        worktreeDir,
        startRun: async (scopeType, verificationType) =>
          linked.startRun(scopeType, scopeFor(scopeType), verificationType),
        reportWritePaths: async (scopeType, verificationType) =>
          linked.reportWritePaths(scopeType, scopeFor(scopeType), verificationType),
      };
    },
  };
}

/**
 * A directory in which git names no head commit. `gitExitCode` is the exit code git reported there
 * before any run started; `startFileRun` opens a file-scope run on `filePath` through the production
 * `start` operation, and `appendScope` records scope evidence on such a run through the production
 * `scope add` operation.
 */
export interface VerifyCommitlessDirectory {
  readonly filePath: string;
  readonly gitExitCode: number;
  /** Start a file-scope run, of `verificationType` when given and of a drawn verification type otherwise. */
  startFileRun(verificationType?: string): Promise<StartedRepositoryRun>;
  /** Append `payload` as scope evidence to a started run through the production `scope add` operation. */
  appendScope(run: StartedRepositoryRun, payload: JsonValue): Promise<AppendedRepositoryScope>;
}

/** The kinds of directory in which git names no head commit. */
export const VERIFY_COMMITLESS_DIRECTORY = {
  /** No Git repository encloses the directory. */
  OUTSIDE_REPOSITORY: "outside any Git repository",
  /** The directory is a Git repository whose HEAD names a branch no commit exists for. */
  UNBORN_HEAD: "in a Git repository holding no commit",
} as const;

export type VerifyCommitlessDirectoryKind =
  (typeof VERIFY_COMMITLESS_DIRECTORY)[keyof typeof VERIFY_COMMITLESS_DIRECTORY];

/** The read that shows `kind`: the worktree root outside a repository, the head commit under an unborn HEAD. */
const COMMITLESS_PROBE: Readonly<Record<VerifyCommitlessDirectoryKind, readonly string[]>> = {
  [VERIFY_COMMITLESS_DIRECTORY.OUTSIDE_REPOSITORY]: GIT_SHOW_TOPLEVEL_ARGS,
  [VERIFY_COMMITLESS_DIRECTORY.UNBORN_HEAD]: GIT_HEAD_SHA_ARGS,
};

/** The commitless directory of `kind` at `binding`, after the git read that shows its kind. */
export async function createVerifyCommitlessDirectory(
  kind: VerifyCommitlessDirectoryKind,
  binding: VerifyRunBinding,
  filePath: string,
): Promise<VerifyCommitlessDirectory> {
  const probe = await binding.git.execa(GIT_ROOT_COMMAND.EXECUTABLE, [...COMMITLESS_PROBE[kind]], {
    cwd: binding.cwd,
    reject: false,
  });
  const { appendScope, startRun } = createVerifyRunStarter(binding);
  return {
    filePath,
    gitExitCode: probe.exitCode,
    startFileRun: async (verificationType) => startRun(VERIFY_SCOPE_TYPE.FILE, filePath, verificationType),
    appendScope,
  };
}

/** What an observation of a run and its repository reads, compared before and after an operation to show it changed nothing. */
export interface VerifyRepositoryObservation {
  readonly events: readonly JournalEvent[];
  /** What git holds: its head and refs and, where the repository has one, its index and status. */
  readonly git: Readonly<Record<string, string>>;
  readonly workingTree: readonly RepositoryStateEntry[];
}

/**
 * A Git repository whose base commit and head commit differ by exactly one change operation on
 * `sourcePath`, with `targetPath` the path a move or copy produces. The checkout is detached at the
 * base commit and the head commit stays reachable through a branch. `startChangesetRun` opens a
 * changeset-scoped run over `<base>..<head branch>` through the production `start` operation and
 * returns the run-context events the run's journal holds.
 */
export interface VerifyChangeInventoryRepository {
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
   * Dirty the checkout without committing by applying `steps` in order: each modifies or removes the
   * changed path, writes the target path, or writes a path outside the changeset. The commits and
   * every recorded run stay as they were.
   */
  dirtyWorkingTree(steps: readonly ReconciliationWorkingTreeStep[]): Promise<void>;
  /** Undo every change `dirtyWorkingTree` made. */
  restoreWorkingTree(): Promise<void>;
  /** Observe the run's journal events and the state of the repository. */
  observe(run: StartedRepositoryRun): Promise<VerifyRepositoryObservation>;
}

/** The world a change-inventory repository is built on, at the state `VerifyChangeInventoryRepository` describes. */
export interface VerifyChangeInventoryWorld extends VerifyRunBinding {
  readonly baseCommit: string;
  removeHeadBranch(): Promise<void>;
  dirtyWorkingTree(steps: readonly ReconciliationWorkingTreeStep[]): Promise<void>;
  restoreWorkingTree(): Promise<void>;
  observeGit(): Promise<Readonly<Record<string, string>>>;
  observeWorkingTree(): Promise<readonly RepositoryStateEntry[]>;
}

/** The path outside the changeset that dirtying the checkout of a change-inventory repository writes. */
export function unrelatedWorkingTreePath(layout: VerifyChangeOperationPaths): string {
  return `${layout.sourcePath}.untracked`;
}

/** The change-inventory repository on `world`, whose branch `layout.headBranch` names the head commit. */
export function createVerifyChangeInventoryRepository(
  world: VerifyChangeInventoryWorld,
  layout: VerifyChangeOperationPaths,
): VerifyChangeInventoryRepository {
  const { appendScope, readEvents, reconcile, startRun } = createVerifyRunStarter(world);
  const scope = `${world.baseCommit}${VERIFY_SCOPE_SEPARATOR}${layout.headBranch}`;
  return {
    productDir: world.cwd,
    sourcePath: layout.sourcePath,
    targetPath: layout.targetPath,
    startChangesetRun: async (verificationType) => startRun(VERIFY_SCOPE_TYPE.CHANGESET, scope, verificationType),
    appendScope,
    reconcile,
    removeHeadBranch: world.removeHeadBranch,
    dirtyWorkingTree: world.dirtyWorkingTree,
    restoreWorkingTree: world.restoreWorkingTree,
    observe: async (run) => ({
      events: await readEvents(run),
      git: await world.observeGit(),
      workingTree: await world.observeWorkingTree(),
    }),
  };
}
