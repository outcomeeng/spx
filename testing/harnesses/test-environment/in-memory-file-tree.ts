/**
 * An in-memory file tree behind the file-tree port the spec-tree source and the status store read
 * and write through, so a level-1 test builds and reads product state without the file system.
 *
 * @module harnesses/test-environment/in-memory-file-tree
 */

import { posix } from "node:path";

import type { FileTree, FileTreeEntry } from "@/lib/file-system/file-tree";

/** The error codes a file-system read raises for a path it cannot read as asked. */
export const FILE_TREE_ERROR_CODE = {
  NOT_FOUND: "ENOENT",
  NOT_A_DIRECTORY: "ENOTDIR",
  IS_A_DIRECTORY: "EISDIR",
} as const;

export type FileTreeErrorCode = (typeof FILE_TREE_ERROR_CODE)[keyof typeof FILE_TREE_ERROR_CODE];

const ROOT_DIRECTORY = "/";

/** The in-memory file tree, with the write of an empty directory and the removal of a file a test needs to build state. */
export interface InMemoryFileTree extends FileTree {
  /** Creates the directory and each missing parent. */
  writeDirectory(path: string): void;
  /** Removes the file. */
  removeFile(path: string): void;
}

function fileTreeError(code: FileTreeErrorCode, operation: string, path: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: ${operation} '${path}'`), { code, path, syscall: operation });
}

/** A file tree held in memory, empty until a test writes to it. */
export function createInMemoryFileTree(): InMemoryFileTree {
  const files = new Map<string, string>();
  const directories = new Set<string>([ROOT_DIRECTORY]);

  const addParents = (path: string): void => {
    for (let parent = posix.dirname(path); !directories.has(parent); parent = posix.dirname(parent)) {
      if (files.has(parent)) throw fileTreeError(FILE_TREE_ERROR_CODE.NOT_A_DIRECTORY, "mkdir", parent);
      directories.add(parent);
    }
  };

  const readTextSync = (path: string): string => {
    const normalized = posix.normalize(path);
    const text = files.get(normalized);
    if (text !== undefined) return text;
    if (directories.has(normalized)) throw fileTreeError(FILE_TREE_ERROR_CODE.IS_A_DIRECTORY, "read", path);
    throw fileTreeError(FILE_TREE_ERROR_CODE.NOT_FOUND, "open", path);
  };

  return {
    async readDirectory(path): Promise<readonly FileTreeEntry[]> {
      const normalized = posix.normalize(path);
      if (files.has(normalized)) throw fileTreeError(FILE_TREE_ERROR_CODE.NOT_A_DIRECTORY, "scandir", path);
      if (!directories.has(normalized)) throw fileTreeError(FILE_TREE_ERROR_CODE.NOT_FOUND, "scandir", path);
      const entries: FileTreeEntry[] = [];
      for (const directory of directories) {
        if (directory !== normalized && posix.dirname(directory) === normalized) {
          entries.push({ name: posix.basename(directory), isDirectory: true, isFile: false });
        }
      }
      for (const file of files.keys()) {
        if (posix.dirname(file) === normalized) {
          entries.push({ name: posix.basename(file), isDirectory: false, isFile: true });
        }
      }
      return entries;
    },
    readText: async (path) => readTextSync(path),
    readTextSync,
    async writeText(path, text) {
      const normalized = posix.normalize(path);
      if (directories.has(normalized)) throw fileTreeError(FILE_TREE_ERROR_CODE.IS_A_DIRECTORY, "open", path);
      addParents(normalized);
      files.set(normalized, text);
    },
    writeDirectory(path) {
      const normalized = posix.normalize(path);
      if (files.has(normalized)) throw fileTreeError(FILE_TREE_ERROR_CODE.NOT_A_DIRECTORY, "mkdir", path);
      addParents(normalized);
      directories.add(normalized);
    },
    removeFile(path) {
      const normalized = posix.normalize(path);
      if (files.delete(normalized)) return;
      if (directories.has(normalized)) throw fileTreeError(FILE_TREE_ERROR_CODE.IS_A_DIRECTORY, "unlink", path);
      throw fileTreeError(FILE_TREE_ERROR_CODE.NOT_FOUND, "unlink", path);
    },
  };
}
