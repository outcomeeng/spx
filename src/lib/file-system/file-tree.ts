import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** The text encoding every file-tree read and write uses. */
export const FILE_TREE_TEXT_ENCODING = "utf8";

/** One entry directly below a directory of a file tree. */
export interface FileTreeEntry {
  readonly name: string;
  readonly isDirectory: boolean;
  readonly isFile: boolean;
}

/**
 * The file reads and writes the spec-tree source and the status store make, by absolute path.
 * A read of a path that holds no file or directory rejects, or throws, with code `ENOENT`, as a
 * read of a missing path on the file system does.
 */
export interface FileTree {
  readDirectory(path: string): Promise<readonly FileTreeEntry[]>;
  readText(path: string): Promise<string>;
  readTextSync(path: string): string;
  /** Writes the text at the path, creating each missing parent directory. */
  writeText(path: string, text: string): Promise<void>;
  /** Removes the file; rejects with code `ENOENT` when the path holds none. */
  removeFile(path: string): Promise<void>;
}

/** The file tree of the real file system. */
export const nodeFileTree: FileTree = {
  async readDirectory(path) {
    const entries = await readdir(path, { withFileTypes: true });
    return entries.map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory(), isFile: entry.isFile() }));
  },
  readText: (path) => readFile(path, FILE_TREE_TEXT_ENCODING),
  readTextSync: (path) => readFileSync(path, FILE_TREE_TEXT_ENCODING),
  async writeText(path, text) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text, FILE_TREE_TEXT_ENCODING);
  },
  removeFile: (path) => rm(path),
};
