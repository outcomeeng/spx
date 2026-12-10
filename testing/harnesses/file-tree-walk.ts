/**
 * The files below a directory of a file tree.
 *
 * @module testing/harnesses/file-tree-walk
 */

import { posix } from "node:path";

import type { FileTree } from "@/lib/file-system/file-tree";

/** The path of every file below the directory, each starting with the directory's own path. */
export async function listFilePaths(files: FileTree, directory: string): Promise<readonly string[]> {
  const paths: string[] = [];
  for (const entry of await files.readDirectory(directory)) {
    const path = posix.join(directory, entry.name);
    if (entry.isFile) paths.push(path);
    if (entry.isDirectory) paths.push(...await listFilePaths(files, path));
  }
  return paths;
}
