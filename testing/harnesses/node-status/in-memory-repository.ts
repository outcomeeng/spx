/**
 * A git repository over an in-memory file tree: it keeps the index and a linear history, and answers
 * the git commands a status read or write runs with the answers real git gives, starting no process.
 *
 * @module testing/harnesses/node-status/in-memory-repository
 */

import { createHash } from "node:crypto";
import { join, posix } from "node:path";

import type { FileTree } from "@/lib/file-system/file-tree";
import {
  GIT_LS_FILES_COMMAND,
  GIT_LS_FILES_EXCLUDE_STANDARD_FLAG,
  GIT_LS_FILES_OTHERS_FLAG,
} from "@/lib/git/changed-paths";
import {
  GIT_ADD_STATUS_EXAMPLE,
  GIT_DELETE_STATUS_EXAMPLE,
  GIT_DIFF_COMMAND,
  GIT_MODIFY_STATUS_EXAMPLE,
  GIT_NAME_STATUS_FLAG,
  GIT_NULL_DELIMITED_FLAG,
  GIT_NULL_RECORD_SEPARATOR,
} from "@/lib/git/name-status";
import { GIT_RELEASE_SUBCOMMAND } from "@/lib/git/release";
import {
  type ExecResult,
  GIT_COMMON_DIR_ARGS,
  GIT_CURRENT_BRANCH_ARGS,
  GIT_DIR_BASENAME,
  GIT_HEAD_SHA_ARGS,
  GIT_ROOT_COMMAND,
  GIT_SHOW_TOPLEVEL_ARGS,
  GIT_STATUS_PORCELAIN_ARGS,
  type GitDependencies,
} from "@/lib/git/root";
import { compareAsciiStrings } from "@/lib/state-store";
import { listFilePaths } from "@testing/harnesses/file-tree-walk";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

const BRANCH_NAME = "main";
const EXIT_CODE = { SUCCESS: 0, NOT_ANCESTOR: 1, REFUSED: 128 } as const;
const REFUSED: ExecResult = { exitCode: EXIT_CODE.REFUSED, stdout: "", stderr: "fatal" };
const COMMIT_ID_ALGORITHM = "sha256";
/** The length of a commit id, in hexadecimal digits. */
const COMMIT_ID_LENGTH = 40;

const LOG_COMMAND = "log";
const LOG_HASH_FORMAT = "--format=%H";
const LOG_SINGLE_ENTRY = "-1";
const PATH_SEPARATOR_ARG = "--";
const MERGE_BASE_COMMAND = "merge-base";
const IS_ANCESTOR_FLAG = "--is-ancestor";
const BLOB_TYPE = "blob";
/** What stands between the revision and the path of an object name whose path is relative to the working directory. */
const REVISION_PATH_SEPARATOR = `:.${posix.sep}`;
const WHOLE_TREE = ".";
const UNCHANGED_STATUS = " ";
const UNTRACKED_STATUS = "??";

/** Each file's text by its path from the product directory. */
type TreeText = ReadonlyMap<string, string>;

interface Commit {
  readonly id: string;
  readonly tree: TreeText;
}

/** The repository a product directory may hold, and the operations a scenario builds its state through. */
export interface ProductRepository {
  /** The runner that answers for the repository; before the first `track` or `commit` there is none to answer for. */
  readonly git: GitDependencies;
  /** Makes the product directory a git repository whose index holds every file at or below each path. */
  track(paths: readonly string[]): Promise<void>;
  /** Records every file at or below each path in a commit, and returns its id. */
  commit(paths: readonly string[]): Promise<string>;
}

function succeed(stdout = ""): ExecResult {
  return { exitCode: EXIT_CODE.SUCCESS, stdout, stderr: "" };
}

function records(entries: readonly string[]): ExecResult {
  return succeed(entries.map((entry) => `${entry}${GIT_NULL_RECORD_SEPARATOR}`).join(""));
}

function covers(selector: string, path: string): boolean {
  return selector === WHOLE_TREE || path === selector || path.startsWith(`${selector}${posix.sep}`);
}

function sortedPaths(...trees: readonly TreeText[]): readonly string[] {
  return [...new Set(trees.flatMap((tree) => [...tree.keys()]))].sort(compareAsciiStrings);
}

/** The status letter of one path's change between two trees; undefined when its text is the same in both. */
function changeBetween(before: TreeText, after: TreeText, path: string): string | undefined {
  if (before.get(path) === after.get(path)) return undefined;
  if (!before.has(path)) return GIT_ADD_STATUS_EXAMPLE;
  return after.has(path) ? GIT_MODIFY_STATUS_EXAMPLE : GIT_DELETE_STATUS_EXAMPLE;
}

function startsWith(args: readonly string[], prefix: readonly string[]): boolean {
  return prefix.every((arg, index) => args[index] === arg);
}

function equals(args: readonly string[], expected: readonly string[]): boolean {
  return args.length === expected.length && startsWith(args, expected);
}

export function createInMemoryRepository(files: FileTree, productDir: string): ProductRepository {
  let index: TreeText | undefined;
  const commits: Commit[] = [];

  async function workingTree(): Promise<TreeText> {
    const paths = await listFilePaths(files, productDir);
    return new Map(
      await Promise.all(
        paths.map(async (path) => [posix.relative(productDir, path), await files.readText(path)] as const),
      ),
    );
  }

  async function stage(paths: readonly string[]): Promise<TreeText> {
    const selected = (path: string): boolean => paths.some((selector) => covers(selector, path));
    const kept = [...(index ?? [])].filter(([path]) => !selected(path));
    const added = [...await workingTree()].filter(([path]) => selected(path));
    const staged: TreeText = new Map([...kept, ...added]);
    index = staged;
    return staged;
  }

  function commitAt(revision: string): Commit | undefined {
    const peeled = revision.endsWith("^{commit}") ? revision.slice(0, -"^{commit}".length) : revision;
    if (peeled.endsWith("^1") || peeled.endsWith("^")) {
      const target = peeled.endsWith("^1") ? peeled.slice(0, -2) : peeled.slice(0, -1);
      const child = commitAt(target);
      if (child === undefined) return undefined;
      const position = commits.indexOf(child);
      return position > 0 ? commits[position - 1] : undefined;
    }
    return peeled === GIT_ROOT_COMMAND.HEAD ? commits.at(-1) : commits.find(({ id }) => id === peeled);
  }

  function headTree(): TreeText {
    return commits.at(-1)?.tree ?? new Map<string, string>();
  }

  async function diffFrom(revision: string, tracked: TreeText): Promise<ExecResult> {
    if (revision.includes("..")) {
      const [baseRev = "", headRev = ""] = revision.split("..", 2);
      const base = commitAt(baseRev);
      const head = commitAt(headRev);
      if (base === undefined || head === undefined) return REFUSED;
      return records(
        sortedPaths(base.tree, head.tree).flatMap((path) => {
          const change = changeBetween(base.tree, head.tree, path);
          return change === undefined ? [] : [change, path];
        }),
      );
    }
    const base = commitAt(revision);
    if (base === undefined) return REFUSED;
    const working = await workingTree();
    const checkedOut: TreeText = new Map([...working].filter(([path]) => tracked.has(path)));
    return records(
      sortedPaths(base.tree, checkedOut).flatMap((path) => {
        const change = changeBetween(base.tree, checkedOut, path);
        return change === undefined ? [] : [change, path];
      }),
    );
  }

  async function status(tracked: TreeText): Promise<ExecResult> {
    const working = await workingTree();
    const checkedOut: TreeText = new Map([...working].filter(([path]) => tracked.has(path)));
    const head = headTree();
    const changed = sortedPaths(head, tracked).flatMap((path) => {
      const staged = changeBetween(head, tracked, path);
      const unstaged = changeBetween(tracked, checkedOut, path);
      return staged === undefined && unstaged === undefined
        ? []
        : [`${staged ?? UNCHANGED_STATUS}${unstaged ?? UNCHANGED_STATUS} ${path}`];
    });
    return records([...changed, ...untracked(working, tracked).map((path) => `${UNTRACKED_STATUS} ${path}`)]);
  }

  function untracked(working: TreeText, tracked: TreeText): readonly string[] {
    return sortedPaths(working).filter((path) => !tracked.has(path));
  }

  /** The ids of the commits that changed a file at or below one of the paths, newest first. */
  function commitsTouching(paths: readonly string[]): readonly string[] {
    return commits
      .filter(({ tree }, position) => {
        const parent = commits[position - 1]?.tree ?? new Map<string, string>();
        return sortedPaths(parent, tree).some((path) =>
          changeBetween(parent, tree, path) !== undefined && paths.some((selector) => covers(selector, path))
        );
      })
      .map(({ id }) => id)
      .reverse();
  }

  function log(args: readonly string[]): ExecResult {
    const ids = commitsTouching(args.slice(args.indexOf(PATH_SEPARATOR_ARG) + 1));
    return succeed((args.includes(LOG_SINGLE_ENTRY) ? ids.slice(0, 1) : ids).join("\n"));
  }

  function isAncestor(ancestor: string, descendant: string): ExecResult {
    const [older, newer] = [commitAt(ancestor), commitAt(descendant)];
    if (older === undefined || newer === undefined) return REFUSED;
    return commits.indexOf(older) <= commits.indexOf(newer)
      ? succeed()
      : { exitCode: EXIT_CODE.NOT_ANCESTOR, stdout: "", stderr: "" };
  }

  function blob(objectName: string): ExecResult {
    const separator = objectName.indexOf(REVISION_PATH_SEPARATOR);
    const text = commitAt(objectName.slice(0, separator))?.tree.get(
      objectName.slice(separator + REVISION_PATH_SEPARATOR.length),
    );
    return text === undefined ? REFUSED : succeed(text);
  }

  function revParse(args: readonly string[]): ExecResult | undefined {
    if (equals(args, GIT_SHOW_TOPLEVEL_ARGS)) return succeed(productDir);
    if (equals(args, GIT_COMMON_DIR_ARGS)) return succeed(join(productDir, GIT_DIR_BASENAME));
    const head = commits.at(-1);
    if (equals(args, GIT_CURRENT_BRANCH_ARGS)) return head === undefined ? REFUSED : succeed(BRANCH_NAME);
    if (equals(args, GIT_HEAD_SHA_ARGS)) return head === undefined ? REFUSED : succeed(head.id);
    if (args.length >= 3 && args[1] === "--verify") {
      const resolved = commitAt(args.at(-1) ?? "");
      return resolved === undefined ? REFUSED : succeed(resolved.id);
    }
    return undefined;
  }

  async function listFiles(args: readonly string[], tracked: TreeText): Promise<ExecResult | undefined> {
    if (equals(args, [GIT_LS_FILES_COMMAND, GIT_NULL_DELIMITED_FLAG])) return records(sortedPaths(tracked));
    const others = [
      GIT_LS_FILES_COMMAND,
      GIT_LS_FILES_OTHERS_FLAG,
      GIT_LS_FILES_EXCLUDE_STANDARD_FLAG,
      GIT_NULL_DELIMITED_FLAG,
    ];
    return equals(args, others) ? records(untracked(await workingTree(), tracked)) : undefined;
  }

  /** What the repository answers a command; undefined for a command it has no answer to. */
  async function answer(args: readonly string[]): Promise<ExecResult | undefined> {
    const tracked = index;
    if (tracked === undefined) return REFUSED;
    const last = args.at(-1) ?? "";
    if (startsWith(args, [GIT_ROOT_COMMAND.REV_PARSE])) return revParse(args);
    if (startsWith(args, [GIT_LS_FILES_COMMAND])) return listFiles(args, tracked);
    if (startsWith(args, [GIT_DIFF_COMMAND, GIT_NAME_STATUS_FLAG]) && args.includes(GIT_NULL_DELIMITED_FLAG)) {
      return diffFrom(last, tracked);
    }
    if (equals(args, [...GIT_STATUS_PORCELAIN_ARGS, GIT_NULL_DELIMITED_FLAG])) return status(tracked);
    if (startsWith(args, [GIT_RELEASE_SUBCOMMAND.CAT_FILE, BLOB_TYPE])) return blob(last);
    if (startsWith(args, [LOG_COMMAND, LOG_HASH_FORMAT])) return log(args);
    if (startsWith(args, [MERGE_BASE_COMMAND, IS_ANCESTOR_FLAG])) return isAncestor(args.at(-2) ?? "", last);
    return undefined;
  }

  return {
    git: {
      execa: async (command, args, options) => {
        const answered = await answer(args);
        const commands = answered === undefined ? [] : [{ args, ...answered }];
        return createRecordingGitRunner({ commands }).execa(command, args, options);
      },
    },
    track: async (paths) => {
      await stage(paths);
    },
    commit: async (paths) => {
      const tree = await stage(paths);
      const content = JSON.stringify([commits.at(-1)?.id ?? null, [...tree]]);
      const id = createHash(COMMIT_ID_ALGORITHM).update(content).digest("hex").slice(0, COMMIT_ID_LENGTH);
      commits.push({ id, tree });
      return id;
    },
  };
}
