/**
 * The in-memory file tree with what a file system adds to it: symbolic links, files whose bytes are
 * not UTF-8, and files no read may open.
 *
 * @module harnesses/spec/linked-file-tree
 */

import { posix } from "node:path";

import { compareAsciiStrings, ERROR_CODE_NOT_FOUND, hasErrorCode } from "@/lib/state-store";
import {
  createInMemoryFileTree,
  FILE_TREE_ERROR_CODE,
  type InMemoryFileTree,
} from "@testing/harnesses/test-environment/in-memory-file-tree";
import { createLinkedPaths } from "@testing/harnesses/verify/linked-paths";

const PERMISSION_DENIED_ERROR_CODE = "EACCES";

/** An in-memory file tree every read and write of which follows the symbolic links on its path. */
export interface LinkedFileTree extends InMemoryFileTree {
  /** The path with every link on it followed, failing as a missing path fails when nothing exists there. */
  realPath(path: string): Promise<string>;
  readBytes(path: string): Promise<Uint8Array>;
  /** The names of the directories directly below the path, in code-unit order; none when the path is absent. */
  readDirectoryNames(path: string): Promise<readonly string[]>;
  /** Links `path` to `target`, whether or not anything exists there. */
  symlink(target: string, path: string): void;
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  /** Makes every later read of the file fail with code `EACCES`. */
  makeUnreadable(path: string): void;
}

/** A file tree held in memory, empty until a test writes to it. */
export function createLinkedFileTree(): LinkedFileTree {
  const tree = createInMemoryFileTree();
  const bytesByPath = new Map<string, Uint8Array>();
  const unreadable = new Set<string>();
  const { links, resolve, realpath } = createLinkedPaths(async (path) => {
    try {
      tree.readTextSync(path);
    } catch (error) {
      if (!hasErrorCode(error, FILE_TREE_ERROR_CODE.IS_A_DIRECTORY)) throw error;
    }
  });

  /** The path of the entry itself, the links above it followed but not the entry when it is a link. */
  const entryPath = (path: string): string => {
    const normalized = posix.normalize(path);
    return posix.join(resolve(posix.dirname(normalized)), posix.basename(normalized));
  };
  const readable = (path: string): string => {
    const resolved = resolve(path);
    if (unreadable.has(resolved)) {
      throw Object.assign(new Error(`${PERMISSION_DENIED_ERROR_CODE}: open '${path}'`), {
        code: PERMISSION_DENIED_ERROR_CODE,
      });
    }
    return resolved;
  };
  const readDirectory: LinkedFileTree["readDirectory"] = async (path) => {
    const directory = resolve(path);
    const linked = [...links.keys()].filter((link) => posix.dirname(link) === directory);
    return [
      ...await tree.readDirectory(directory),
      ...linked.map((link) => ({ name: posix.basename(link), isDirectory: false, isFile: false })),
    ];
  };

  return {
    readDirectory,
    readText: async (path) => tree.readTextSync(readable(path)),
    readTextSync: (path) => tree.readTextSync(readable(path)),
    async readBytes(path) {
      const resolved = readable(path);
      return bytesByPath.get(resolved) ?? new TextEncoder().encode(tree.readTextSync(resolved));
    },
    async readDirectoryNames(path) {
      try {
        const directories = (await readDirectory(path)).filter((entry) => entry.isDirectory);
        return directories.map((entry) => entry.name).sort(compareAsciiStrings);
      } catch (error) {
        if (hasErrorCode(error, ERROR_CODE_NOT_FOUND)) return [];
        throw error;
      }
    },
    realPath: (path) => realpath(path),
    async writeText(path, text) {
      const resolved = resolve(path);
      bytesByPath.delete(resolved);
      await tree.writeText(resolved, text);
    },
    async writeBytes(path, bytes) {
      const resolved = resolve(path);
      await tree.writeText(resolved, new TextDecoder().decode(bytes));
      bytesByPath.set(resolved, bytes);
    },
    writeDirectory: (path) => tree.writeDirectory(resolve(path)),
    async removeFile(path) {
      const entry = entryPath(path);
      if (links.delete(entry)) return;
      bytesByPath.delete(entry);
      await tree.removeFile(entry);
    },
    symlink(target, path) {
      const entry = entryPath(path);
      links.set(entry, posix.resolve(posix.dirname(entry), target));
    },
    makeUnreadable(path) {
      unreadable.add(resolve(path));
    },
  };
}
