/**
 * An in-memory git repository for level-1 verify tests: commits, branches, and worktrees held in
 * memory, whose current state scripts the recording git runner's answers to each command a verify
 * operation runs, so the operation reads a known repository without starting a git process.
 *
 * Blob object names follow git's object hashing, so a comparison of two commits' blobs agrees with
 * real git; commit object names are derived from the commit's parent, tree, and message, and differ
 * from the ones real git assigns.
 *
 * @module harnesses/verify/scripted-repository
 */

import { createHash } from "node:crypto";
import { join, posix } from "node:path";

import { GIT_BLOB_OBJECT_TYPE, GIT_COMMIT_FILES_COMMAND } from "@/lib/git/commit-files";
import {
  GIT_ADD_STATUS_EXAMPLE,
  GIT_COPY_STATUS_EXAMPLE,
  GIT_DELETE_STATUS_EXAMPLE,
  GIT_DIFF_COMMAND,
  GIT_FIND_COPIES_FLAG,
  GIT_FIND_COPIES_HARDER_FLAG,
  GIT_FIND_RENAMES_FLAG,
  GIT_MODIFY_STATUS_EXAMPLE,
  GIT_NAME_STATUS_FLAG,
  GIT_NULL_DELIMITED_FLAG,
  GIT_NULL_RECORD_SEPARATOR,
  GIT_RANGE_SEPARATOR,
  GIT_RENAME_STATUS_EXAMPLE,
} from "@/lib/git/name-status";
import {
  type ExecResult,
  GIT_COMMIT_PEEL_SUFFIX,
  GIT_COMMON_DIR_ARGS,
  GIT_CURRENT_BRANCH_ARGS,
  GIT_DIR_BASENAME,
  GIT_HEAD_SHA_ARGS,
  GIT_REV_PARSE_UNRESOLVED_EXIT_CODE,
  GIT_ROOT_COMMAND,
  GIT_SHOW_REF_MISSING_REF_EXIT_CODE,
  GIT_SHOW_TOPLEVEL_ARGS,
  type GitDependencies,
} from "@/lib/git/root";
import { compareAsciiStrings } from "@/lib/state-store";
import {
  createRecordingGitRunner,
  type RecordedGitCommand,
  type ScriptedGitCommand,
} from "@testing/harnesses/test-environment/recording-git-runner";

const OBJECT_HASH_ALGORITHM = "sha1";
const OBJECT_HASH_ENCODING = "hex";
const BLOB_OBJECT_HEADER = "blob";
const COMMIT_OBJECT_HEADER = "commit";
const GIT_SUCCESS_EXIT_CODE = 0;
/** The exit code git reports for a fatal error, such as a directory outside every repository. */
const GIT_FATAL_EXIT_CODE = 128;
/** The exit code `git symbolic-ref --quiet` reports when the head names no branch. */
const GIT_DETACHED_SYMBOLIC_REF_EXIT_CODE = 1;
const NOT_A_REPOSITORY_MESSAGE = "fatal: not a git repository (or any of the parent directories): .git";
const UNRESOLVED_REVISION_MESSAGE = "fatal: Needed a single revision";
const AMBIGUOUS_HEAD_MESSAGE = "fatal: ambiguous argument 'HEAD': unknown revision or path not in the working tree.";
const REGULAR_FILE_MODE = "100644";
const SYMBOLIC_LINK_MODE = "120000";
const LOCAL_BRANCH_REF_PREFIX = "refs/heads/";
/** The status git reports for a path whose file type a commit changes. */
const TYPE_CHANGE_STATUS = "T";

/** One path's entry in a commit: its file mode and its content, the link target for a symbolic link. */
interface ScriptedTreeEntry {
  readonly mode: string;
  readonly content: string;
}

/** The entries one commit holds, by product-relative path. */
type ScriptedTree = ReadonlyMap<string, ScriptedTreeEntry>;

/** What a commit does to one path: gives it a file's content, makes it a symbolic link, or removes it. */
export type ScriptedPathChange = string | { readonly linkTo: string } | { readonly removed: true };

/** A path change that removes the path. */
export const SCRIPTED_REMOVAL: ScriptedPathChange = { removed: true };

/** The tree `changes` make of `parent`. */
function changedTree(
  parent: ScriptedTree,
  changes: Readonly<Record<string, ScriptedPathChange>>,
): ScriptedTree {
  const tree = new Map(parent);
  for (const [path, change] of Object.entries(changes)) {
    if (typeof change === "string") tree.set(path, { mode: REGULAR_FILE_MODE, content: change });
    else if ("linkTo" in change) tree.set(path, { mode: SYMBOLIC_LINK_MODE, content: change.linkTo });
    else tree.delete(path);
  }
  return tree;
}

function sameEntry(left: ScriptedTreeEntry | undefined, right: ScriptedTreeEntry | undefined): boolean {
  return left?.mode === right?.mode && left?.content === right?.content;
}

interface ScriptedCommit {
  readonly id: string;
  readonly tree: ScriptedTree;
}

interface ScriptedWorktree {
  /** The branch the worktree has checked out, or `undefined` for a detached head. */
  readonly branch: string | undefined;
  /** The commit a detached head stands at; ignored while a branch is checked out. */
  readonly detachedAt: string | undefined;
}

/** The git object name of a blob holding `content`, as git computes it. */
export function scriptedBlobName(content: string): string {
  const bytes = Buffer.from(content);
  return createHash(OBJECT_HASH_ALGORITHM)
    .update(`${BLOB_OBJECT_HEADER} ${bytes.length.toString()}\0`)
    .update(bytes)
    .digest(OBJECT_HASH_ENCODING);
}

function commitName(parent: string | undefined, tree: ScriptedTree, message: string): string {
  const entries = [...tree.entries()].sort(([left], [right]) => compareAsciiStrings(left, right));
  return createHash(OBJECT_HASH_ALGORITHM)
    .update(`${COMMIT_OBJECT_HEADER}\0${parent ?? ""}\0${JSON.stringify(entries)}\0${message}`)
    .digest(OBJECT_HASH_ENCODING);
}

function success(stdout: string): ExecResult {
  return { exitCode: GIT_SUCCESS_EXIT_CODE, stdout, stderr: "" };
}

function failure(exitCode: number, stderr: string): ExecResult {
  return { exitCode, stdout: "", stderr };
}

function sameArgs(args: readonly string[], expected: readonly string[]): boolean {
  return args.length === expected.length && args.every((arg, index) => arg === expected[index]);
}

/**
 * An in-memory repository: its product directory, the git runner verify operations read it
 * through, every command that runner received, and the operations that change its state.
 */
export interface ScriptedRepository {
  readonly productDir: string;
  /** The git runner that answers each command from the repository's state when the command runs. */
  readonly git: GitDependencies;
  /** Every git command the runner received, in the order received. */
  readonly received: readonly RecordedGitCommand[];
  /** Commit `changes` on top of the head of `worktreeDir`, advancing its branch or detached head; returns the commit. */
  commit(changes: Readonly<Record<string, ScriptedPathChange>>, message: string, worktreeDir?: string): string;
  /** Create `branch` at the head of `worktreeDir` and check it out there. */
  checkoutNewBranch(branch: string, worktreeDir?: string): void;
  /** Check out `ref` — a branch name or a commit — detached in `worktreeDir`. */
  detachHead(ref?: string, worktreeDir?: string): void;
  /** Point `branch` at `commit`, creating it when absent. */
  setBranch(branch: string, commit: string): void;
  /** Delete `branch`, so its name no longer resolves; its commits stay. */
  deleteBranch(branch: string): void;
  /** Check out `branch` in `worktreeDir` before any commit exists for it, leaving the head unborn. */
  checkoutUnbornBranch(branch: string, worktreeDir?: string): void;
  /** Every branch with the commit it names, and every worktree with the branch or commit it has checked out. */
  refs(): Readonly<Record<string, string>>;
  /** Rename `from` to `to`, moving every worktree that has `from` checked out. */
  renameBranch(from: string, to: string): void;
  /**
   * Add a worktree at `worktreeDir`: with a new `branch` created at the commit `at` names, the head of
   * the main checkout when absent, or detached at the commit `detachedAt` names.
   */
  addWorktree(
    worktreeDir: string,
    head: { readonly branch: string; readonly at?: string } | { readonly detachedAt: string },
  ): void;
  /** The commit the head of `worktreeDir` stands at. */
  headCommit(worktreeDir?: string): string;
  /** The commit `ref` names — a branch, a commit, or `HEAD` of `worktreeDir` — or `undefined`. */
  resolve(ref: string, worktreeDir?: string): string | undefined;
}

/**
 * A repository at `productDir` whose main checkout has `branch` checked out at one commit holding
 * `files`.
 */
export function createScriptedRepository(
  productDir: string,
  options: {
    readonly branch: string;
    readonly files: Readonly<Record<string, string>>;
    readonly message: string;
  },
): ScriptedRepository {
  const commits = new Map<string, ScriptedCommit>();
  const branches = new Map<string, string>();
  const worktrees = new Map<string, ScriptedWorktree>();
  const received: RecordedGitCommand[] = [];

  const addCommit = (parent: string | undefined, tree: ScriptedTree, message: string): string => {
    const id = commitName(parent, tree, message);
    commits.set(id, { id, tree });
    return id;
  };

  const worktreeOf = (worktreeDir: string): ScriptedWorktree => {
    const worktree = worktrees.get(worktreeDir);
    if (worktree === undefined) throw new Error(`scripted repository holds no worktree at ${worktreeDir}`);
    return worktree;
  };

  /** The commit the head of `worktreeDir` names, or `undefined` while its branch holds no commit. */
  const bornHeadOf = (worktreeDir: string): string | undefined => {
    const worktree = worktreeOf(worktreeDir);
    return worktree.branch === undefined ? worktree.detachedAt : branches.get(worktree.branch);
  };

  const headOf = (worktreeDir: string): string => {
    const head = bornHeadOf(worktreeDir);
    if (head === undefined) throw new Error(`scripted repository worktree ${worktreeDir} has no head commit`);
    return head;
  };

  const resolve = (ref: string, worktreeDir: string = productDir): string | undefined => {
    if (ref === GIT_ROOT_COMMAND.HEAD) return worktrees.has(worktreeDir) ? bornHeadOf(worktreeDir) : undefined;
    return branches.get(ref) ?? (commits.has(ref) ? ref : undefined);
  };

  const treeOf = (commit: string): ScriptedTree => {
    const found = commits.get(commit);
    if (found === undefined) throw new Error(`scripted repository holds no commit ${commit}`);
    return found.tree;
  };

  /** The worktree whose root holds `cwd`, the deepest when worktrees nest. */
  const enclosingWorktree = (cwd: string): string | undefined => {
    const normalized = posix.normalize(cwd);
    let found: string | undefined;
    for (const root of worktrees.keys()) {
      const inside = normalized === root || normalized.startsWith(`${root}/`);
      if (inside && (found === undefined || root.length > found.length)) found = root;
    }
    return found;
  };

  const nameStatus = (base: ScriptedTree, head: ScriptedTree, detectCopies: boolean): string => {
    const records: { readonly path: string; readonly fields: readonly string[] }[] = [];
    const added = [...head.keys()].filter((path) => !base.has(path));
    const deleted = new Set([...base.keys()].filter((path) => !head.has(path)));
    for (const path of head.keys()) {
      const before = base.get(path);
      const after = head.get(path);
      if (before === undefined || sameEntry(before, after)) continue;
      const status = before.mode === after?.mode ? GIT_MODIFY_STATUS_EXAMPLE : TYPE_CHANGE_STATUS;
      records.push({ path, fields: [status, path] });
    }
    for (const path of added) {
      const content = head.get(path);
      const renamedFrom = detectCopies
        ? [...deleted].find((source) => sameEntry(base.get(source), content))
        : undefined;
      if (renamedFrom !== undefined) {
        deleted.delete(renamedFrom);
        records.push({ path, fields: [GIT_RENAME_STATUS_EXAMPLE, renamedFrom, path] });
        continue;
      }
      const copiedFrom = detectCopies
        ? [...base.keys()].find((source) => sameEntry(base.get(source), content))
        : undefined;
      records.push({
        path,
        fields: copiedFrom === undefined ? [GIT_ADD_STATUS_EXAMPLE, path] : [GIT_COPY_STATUS_EXAMPLE, copiedFrom, path],
      });
    }
    for (const path of deleted) records.push({ path, fields: [GIT_DELETE_STATUS_EXAMPLE, path] });
    return records
      .sort((left, right) => compareAsciiStrings(left.path, right.path))
      .map((record) => record.fields.map((field) => `${field}${GIT_NULL_RECORD_SEPARATOR}`).join(""))
      .join("");
  };

  const diffAnswer = (args: readonly string[], worktreeDir: string): ExecResult | undefined => {
    const plain = [GIT_DIFF_COMMAND, GIT_NAME_STATUS_FLAG, GIT_NULL_DELIMITED_FLAG];
    const withCopies = [...plain, GIT_FIND_RENAMES_FLAG, GIT_FIND_COPIES_FLAG, GIT_FIND_COPIES_HARDER_FLAG];
    const detectCopies = sameArgs(args.slice(0, -1), withCopies);
    if (!detectCopies && !sameArgs(args.slice(0, -1), plain)) return undefined;
    const range = args.at(-1) ?? "";
    const separator = range.indexOf(GIT_RANGE_SEPARATOR);
    if (separator === -1) return undefined;
    const base = resolve(range.slice(0, separator), worktreeDir);
    const head = resolve(range.slice(separator + GIT_RANGE_SEPARATOR.length), worktreeDir);
    if (base === undefined || head === undefined) return failure(GIT_FATAL_EXIT_CODE, UNRESOLVED_REVISION_MESSAGE);
    return success(nameStatus(treeOf(base), treeOf(head), detectCopies));
  };

  const lsTreeAnswer = (args: readonly string[], worktreeDir: string): ExecResult | undefined => {
    const prefix = [
      GIT_COMMIT_FILES_COMMAND.LITERAL_PATHSPECS,
      GIT_COMMIT_FILES_COMMAND.LS_TREE,
      GIT_COMMIT_FILES_COMMAND.NUL_TERMINATED,
      GIT_COMMIT_FILES_COMMAND.FULL_TREE,
    ];
    if (!sameArgs(args.slice(0, prefix.length), prefix)) return undefined;
    if (args[prefix.length + 1] !== GIT_COMMIT_FILES_COMMAND.PATHS_SEPARATOR) return undefined;
    const commit = resolve(args[prefix.length] ?? "", worktreeDir);
    if (commit === undefined) return failure(GIT_FATAL_EXIT_CODE, UNRESOLVED_REVISION_MESSAGE);
    const tree = treeOf(commit);
    const paths = [...new Set(args.slice(prefix.length + 2))].sort(compareAsciiStrings);
    return success(
      paths
        .flatMap((path) => {
          const entry = tree.get(path);
          return entry === undefined
            ? []
            : [`${entry.mode} ${GIT_BLOB_OBJECT_TYPE} ${scriptedBlobName(entry.content)}\t${path}\0`];
        })
        .join(""),
    );
  };

  const revParseAnswer = (args: readonly string[], worktreeDir: string): ExecResult | undefined => {
    if (sameArgs(args, GIT_SHOW_TOPLEVEL_ARGS)) return success(worktreeDir);
    if (sameArgs(args, GIT_COMMON_DIR_ARGS)) return success(join(productDir, GIT_DIR_BASENAME));
    if (sameArgs(args, GIT_CURRENT_BRANCH_ARGS)) {
      if (bornHeadOf(worktreeDir) === undefined) return failure(GIT_FATAL_EXIT_CODE, AMBIGUOUS_HEAD_MESSAGE);
      return success(worktreeOf(worktreeDir).branch ?? GIT_ROOT_COMMAND.HEAD);
    }
    if (sameArgs(args, GIT_HEAD_SHA_ARGS)) {
      const head = bornHeadOf(worktreeDir);
      return head === undefined ? failure(GIT_FATAL_EXIT_CODE, AMBIGUOUS_HEAD_MESSAGE) : success(head);
    }
    const peeled = args.at(-1) ?? "";
    if (!peeled.endsWith(GIT_COMMIT_PEEL_SUFFIX)) return undefined;
    const revision = resolve(peeled.slice(0, -GIT_COMMIT_PEEL_SUFFIX.length), worktreeDir);
    const verify = [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.VERIFY, GIT_ROOT_COMMAND.END_OF_OPTIONS, peeled];
    const quiet = [
      GIT_ROOT_COMMAND.REV_PARSE,
      GIT_ROOT_COMMAND.VERIFY,
      GIT_ROOT_COMMAND.QUIET,
      GIT_ROOT_COMMAND.END_OF_OPTIONS,
      peeled,
    ];
    if (sameArgs(args, verify)) {
      return revision === undefined ? failure(GIT_FATAL_EXIT_CODE, UNRESOLVED_REVISION_MESSAGE) : success(revision);
    }
    if (sameArgs(args, quiet)) {
      return revision === undefined ? failure(GIT_REV_PARSE_UNRESOLVED_EXIT_CODE, "") : success(revision);
    }
    return undefined;
  };

  const refAnswer = (args: readonly string[], worktreeDir: string): ExecResult | undefined => {
    if (sameArgs(args, [GIT_ROOT_COMMAND.SYMBOLIC_REF, GIT_ROOT_COMMAND.QUIET, GIT_ROOT_COMMAND.HEAD])) {
      const { branch } = worktreeOf(worktreeDir);
      return branch === undefined
        ? failure(GIT_DETACHED_SYMBOLIC_REF_EXIT_CODE, "")
        : success(`${LOCAL_BRANCH_REF_PREFIX}${branch}`);
    }
    const shown = args.at(-1) ?? "";
    if (!sameArgs(args, [GIT_ROOT_COMMAND.SHOW_REF, GIT_ROOT_COMMAND.VERIFY, GIT_ROOT_COMMAND.QUIET, shown])) {
      return undefined;
    }
    return shown.startsWith(LOCAL_BRANCH_REF_PREFIX) && branches.has(shown.slice(LOCAL_BRANCH_REF_PREFIX.length))
      ? success("")
      : failure(GIT_SHOW_REF_MISSING_REF_EXIT_CODE, "");
  };

  /** The answer the repository's current state gives to `args` run from `cwd`, when it scripts one. */
  const answer = (args: readonly string[], cwd: string): ExecResult | undefined => {
    const worktreeDir = enclosingWorktree(cwd);
    if (worktreeDir === undefined) return failure(GIT_FATAL_EXIT_CODE, NOT_A_REPOSITORY_MESSAGE);
    return revParseAnswer(args, worktreeDir)
      ?? diffAnswer(args, worktreeDir)
      ?? lsTreeAnswer(args, worktreeDir)
      ?? refAnswer(args, worktreeDir);
  };

  const git: GitDependencies = {
    async execa(command, args, options) {
      const cwd = options?.cwd ?? productDir;
      received.push({ command, args: [...args], cwd });
      const scripted: ScriptedGitCommand[] = [];
      const reply = answer(args, cwd);
      if (reply !== undefined) scripted.push({ args: [...args], ...reply });
      return createRecordingGitRunner({ commands: scripted }).execa(command, args, options);
    },
  };

  const initial = addCommit(undefined, changedTree(new Map(), options.files), options.message);
  branches.set(options.branch, initial);
  worktrees.set(productDir, { branch: options.branch, detachedAt: undefined });

  return {
    productDir,
    git,
    received,
    commit(changes, message, worktreeDir = productDir) {
      const parent = headOf(worktreeDir);
      const id = addCommit(parent, changedTree(treeOf(parent), changes), message);
      const worktree = worktreeOf(worktreeDir);
      if (worktree.branch === undefined) worktrees.set(worktreeDir, { branch: undefined, detachedAt: id });
      else branches.set(worktree.branch, id);
      return id;
    },
    checkoutNewBranch(branch, worktreeDir = productDir) {
      branches.set(branch, headOf(worktreeDir));
      worktrees.set(worktreeDir, { branch, detachedAt: undefined });
    },
    detachHead(ref = GIT_ROOT_COMMAND.HEAD, worktreeDir = productDir) {
      const commit = resolve(ref, worktreeDir);
      if (commit === undefined) throw new Error(`scripted repository cannot resolve ${ref}`);
      worktrees.set(worktreeDir, { branch: undefined, detachedAt: commit });
    },
    setBranch(branch, commit) {
      if (!commits.has(commit)) throw new Error(`scripted repository holds no commit ${commit}`);
      branches.set(branch, commit);
    },
    deleteBranch(branch) {
      if (!branches.delete(branch)) throw new Error(`scripted repository holds no branch ${branch}`);
    },
    checkoutUnbornBranch(branch, worktreeDir = productDir) {
      if (branches.has(branch)) throw new Error(`scripted repository branch ${branch} holds a commit`);
      worktrees.set(worktreeDir, { branch, detachedAt: undefined });
    },
    refs: () =>
      Object.fromEntries([
        ...[...branches].map(([branch, commit]) => [`${LOCAL_BRANCH_REF_PREFIX}${branch}`, commit] as const),
        ...[...worktrees].map(([dir, worktree]) => [dir, worktree.branch ?? worktree.detachedAt ?? ""] as const),
      ]),
    renameBranch(from, to) {
      const commit = branches.get(from);
      if (commit === undefined) throw new Error(`scripted repository holds no branch ${from}`);
      branches.delete(from);
      branches.set(to, commit);
      for (const [dir, worktree] of worktrees) {
        if (worktree.branch === from) worktrees.set(dir, { branch: to, detachedAt: undefined });
      }
    },
    addWorktree(worktreeDir, head) {
      const root = posix.normalize(worktreeDir);
      if ("branch" in head) {
        const start = head.at === undefined ? headOf(productDir) : resolve(head.at);
        if (start === undefined) throw new Error(`scripted repository cannot resolve ${head.at ?? ""}`);
        branches.set(head.branch, start);
        worktrees.set(root, { branch: head.branch, detachedAt: undefined });
        return;
      }
      const commit = resolve(head.detachedAt);
      if (commit === undefined) throw new Error(`scripted repository cannot resolve ${head.detachedAt}`);
      worktrees.set(root, { branch: undefined, detachedAt: commit });
    },
    headCommit: (worktreeDir = productDir) => headOf(worktreeDir),
    resolve,
  };
}
