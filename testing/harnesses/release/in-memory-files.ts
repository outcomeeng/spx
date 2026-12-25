/**
 * The in-memory file system level-1 release scenarios stage, read and promote artifacts in. Files,
 * directories, symbolic links, hard links and pipes keep the identities they have on a real file
 * system, so a scenario can swap what a path names while a release command holds it.
 *
 * @module testing/harnesses/release/in-memory-files
 */

import { basename, dirname, join, sep } from "node:path";

import type { ReleaseFileHandle, ReleaseFiles, ReleaseFileStats } from "@/commands/release/release-files";
import { compareAsciiStrings, ERROR_CODE_FILE_EXISTS, ERROR_CODE_NOT_FOUND } from "@/lib/state-store";
import { FILE_TREE_ERROR_CODE } from "@testing/harnesses/test-environment/in-memory-file-tree";

const ROOT_DIRECTORY = "/";
const CURRENT_DIRECTORY = ".";
const PARENT_DIRECTORY = "..";
const TEMP_ROOT = "/in-memory-release-files";
const LINK_LOOP_ERROR_CODE = "ELOOP";
/** The number of links one path may traverse before the read reports a loop. */
const MAX_LINKS = 40;
const DEVICE = 1;

const NODE_TYPE = { FILE: "file", DIRECTORY: "directory", LINK: "link", PIPE: "pipe" } as const;
type NodeType = (typeof NODE_TYPE)[keyof typeof NODE_TYPE];

/** What a path names; two paths that name one node are hard links to it. */
interface FileNode {
  readonly type: NodeType;
  readonly ino: number;
  /** A file's text, or a link's target. */
  text: string;
  changedAt: number;
}

/** The release file operations over memory, with the operations a scenario builds state through. */
export interface InMemoryReleaseFiles extends ReleaseFiles {
  readText(path: string): Promise<string>;
  /** The names directly below the directory, in code-unit order. */
  list(directory: string): Promise<readonly string[]>;
  symlink(target: string, path: string): Promise<void>;
  /** Makes the path another name of the existing file. */
  link(existingPath: string, path: string): Promise<void>;
  makePipe(path: string): Promise<void>;
  /** Runs the callback with a fresh directory and removes it afterwards, keeping the callback's result or error. */
  withDirectory<T>(prefix: string, callback: (directory: string) => Promise<T>): Promise<T>;
}

export function createInMemoryReleaseFiles(): InMemoryReleaseFiles {
  const nodes = new Map<string, FileNode>();
  let clock = 0;

  function tick(): number {
    clock += 1;
    return clock;
  }

  function createNode(type: NodeType, text = ""): FileNode {
    return { type, ino: tick(), text, changedAt: tick() };
  }

  function fail(code: string, operation: string, path: string): never {
    throw Object.assign(new Error(`${code}: ${operation} '${path}'`), { code, path, syscall: operation });
  }

  function assertTraversableAncestor(current: string, operation: string, path: string): void {
    if (current === ROOT_DIRECTORY) return;
    const currentNode = nodes.get(current);
    if (currentNode !== undefined && currentNode.type !== NODE_TYPE.DIRECTORY) {
      fail(FILE_TREE_ERROR_CODE.NOT_A_DIRECTORY, operation, path);
    }
  }

  function stepParent(current: string, operation: string): string {
    if (current === ROOT_DIRECTORY) return ROOT_DIRECTORY;
    requireDirectory(current, operation);
    return dirname(current);
  }

  function linkTargetPath(current: string, target: string): string {
    return target.startsWith(ROOT_DIRECTORY) ? target : `${current}${sep}${target}`;
  }

  function resolvePath(path: string, followLast: boolean, operation: string, traversed = 0): string {
    let links = traversed;
    let current = ROOT_DIRECTORY;
    const shouldFollowLast = followLast || (path.length > 1 && path.endsWith(sep));
    const parts = path.split(sep).filter((part) => part !== "" && part !== CURRENT_DIRECTORY);
    for (const [index, name] of parts.entries()) {
      assertTraversableAncestor(current, operation, path);
      if (name === PARENT_DIRECTORY) {
        current = stepParent(current, operation);
        continue;
      }
      const next = join(current, name);
      const node = nodes.get(next);
      const isLast = index === parts.length - 1;
      if (node?.type !== NODE_TYPE.LINK || (isLast && !shouldFollowLast)) {
        current = next;
        continue;
      }
      links += 1;
      if (links > MAX_LINKS) fail(LINK_LOOP_ERROR_CODE, operation, path);
      current = resolvePath(linkTargetPath(current, node.text), true, operation, links);
    }
    return current;
  }

  /** The path with every link it traverses followed, the last component included. */
  function follow(path: string, operation = "realpath"): string {
    return resolvePath(path, true, operation);
  }

  /** The path of the entry itself, with every link above it followed. */
  function entryPath(path: string, operation = "lstat"): string {
    return resolvePath(path, false, operation);
  }

  function requireDirectory(path: string, operation: string): void {
    const node = nodes.get(path);
    if (node === undefined) fail(ERROR_CODE_NOT_FOUND, operation, path);
    if (node.type !== NODE_TYPE.DIRECTORY) fail(FILE_TREE_ERROR_CODE.NOT_A_DIRECTORY, operation, path);
  }

  function requireNode(path: string, operation: string): FileNode {
    const node = nodes.get(path);
    if (node !== undefined) return node;
    const parent = nodes.get(dirname(path));
    const belowFile = parent !== undefined && parent.type !== NODE_TYPE.DIRECTORY;
    return fail(belowFile ? FILE_TREE_ERROR_CODE.NOT_A_DIRECTORY : ERROR_CODE_NOT_FOUND, operation, path);
  }

  function add(path: string, operation: string, node: FileNode): void {
    const entry = entryPath(path);
    requireDirectory(dirname(entry), operation);
    if (nodes.has(entry)) fail(ERROR_CODE_FILE_EXISTS, operation, path);
    nodes.set(entry, node);
  }

  function makeDirectories(path: string): void {
    const directory = follow(path);
    if (nodes.has(directory)) {
      requireDirectory(directory, "mkdir");
      return;
    }
    if (dirname(directory) !== directory) makeDirectories(dirname(directory));
    nodes.set(directory, createNode(NODE_TYPE.DIRECTORY));
  }

  function write(node: FileNode, text: string): void {
    node.text = text;
    node.changedAt = tick();
  }

  function statsOf({ type, ino, text, changedAt }: FileNode): ReleaseFileStats {
    return {
      dev: DEVICE,
      ino,
      size: text.length,
      mtimeMs: changedAt,
      ctimeMs: changedAt,
      isFile: () => type === NODE_TYPE.FILE,
      isSymbolicLink: () => type === NODE_TYPE.LINK,
    };
  }

  function handleOf(node: FileNode): ReleaseFileHandle {
    return {
      stat: async () => statsOf(node),
      readText: async () => node.text,
      replaceText: async (text) => write(node, text),
      close: async () => {},
    };
  }

  function openWithoutFollowing(path: string): FileNode {
    const node = requireNode(entryPath(path), "open");
    if (node.type === NODE_TYPE.LINK) fail(LINK_LOOP_ERROR_CODE, "open", path);
    return node;
  }

  function removeTree(path: string): void {
    const entry = entryPath(path);
    const prefix = `${entry}${sep}`;
    for (const below of [...nodes.keys()]) {
      if (below === entry || below.startsWith(prefix)) nodes.delete(below);
    }
  }

  function makeTemporaryDirectory(prefix: string): string {
    const directory = join(TEMP_ROOT, `${prefix}${String(tick())}`);
    makeDirectories(directory);
    return directory;
  }

  makeDirectories(TEMP_ROOT);

  return {
    stat: async (path) => statsOf(requireNode(follow(path), "stat")),
    lstat: async (path) => statsOf(requireNode(entryPath(path), "lstat")),
    realpath: async (path) => {
      const followed = follow(path);
      requireNode(followed, "realpath");
      return followed;
    },
    openForReading: async (path) => handleOf(openWithoutFollowing(path)),
    openForWriting: async (path) => handleOf(openWithoutFollowing(path)),
    createForWriting: async (path) => {
      const node = createNode(NODE_TYPE.FILE);
      add(path, "open", node);
      return handleOf(node);
    },
    openDirectory: async (path) => {
      const node = openWithoutFollowing(path);
      if (node.type !== NODE_TYPE.DIRECTORY) fail(FILE_TREE_ERROR_CODE.NOT_A_DIRECTORY, "open", path);
      return handleOf(node);
    },
    makeDirectory: async (path) => add(path, "mkdir", createNode(NODE_TYPE.DIRECTORY)),
    makeDirectories: async (path) => makeDirectories(path),
    makeStageDirectory: async (prefix) => makeTemporaryDirectory(prefix),
    writeText: async (path, text) => {
      const followed = follow(path);
      const node = nodes.get(followed);
      if (node === undefined) {
        requireDirectory(dirname(followed), "open");
        nodes.set(followed, createNode(NODE_TYPE.FILE, text));
        return;
      }
      if (node.type === NODE_TYPE.DIRECTORY) fail(FILE_TREE_ERROR_CODE.IS_A_DIRECTORY, "open", path);
      write(node, text);
    },
    rename: async (from, to) => {
      const source = entryPath(from);
      const destination = entryPath(to);
      const node = requireNode(source, "rename");
      requireDirectory(dirname(destination), "rename");
      if (node.type === NODE_TYPE.DIRECTORY || nodes.get(destination)?.type === NODE_TYPE.DIRECTORY) {
        fail(FILE_TREE_ERROR_CODE.IS_A_DIRECTORY, "rename", to);
      }
      nodes.delete(source);
      nodes.set(destination, node);
    },
    remove: async (path) => {
      const entry = entryPath(path);
      if (nodes.get(entry)?.type === NODE_TYPE.DIRECTORY) fail(FILE_TREE_ERROR_CODE.IS_A_DIRECTORY, "rm", path);
      nodes.delete(entry);
    },
    removeTree: async (path) => removeTree(path),
    readText: async (path) => {
      const node = requireNode(follow(path), "open");
      return node.type === NODE_TYPE.DIRECTORY ? fail(FILE_TREE_ERROR_CODE.IS_A_DIRECTORY, "read", path) : node.text;
    },
    list: async (directory) => {
      const followed = follow(directory);
      requireDirectory(followed, "scandir");
      return [...nodes.keys()]
        .filter((path) => path !== followed && dirname(path) === followed)
        .map((path) => basename(path))
        .sort(compareAsciiStrings);
    },
    symlink: async (target, path) => add(path, "symlink", createNode(NODE_TYPE.LINK, target)),
    link: async (existingPath, path) => add(path, "link", requireNode(entryPath(existingPath), "link")),
    makePipe: async (path) => add(path, "mkfifo", createNode(NODE_TYPE.PIPE)),
    withDirectory: async (prefix, callback) => {
      const directory = makeTemporaryDirectory(prefix);
      try {
        return await callback(directory);
      } finally {
        removeTree(directory);
      }
    },
  };
}

/** The file system every in-memory release scenario shares; each works in a directory of its own. */
export const releaseFiles: InMemoryReleaseFiles = createInMemoryReleaseFiles();
