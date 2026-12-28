import { join } from "node:path";

import { type FileTree, type FileTreeEntry, nodeFileTree } from "@/lib/file-system/file-tree";
import { KIND_REGISTRY, SPEC_TREE_CONFIG } from "@/lib/spec-tree";

import { NODE_STATUS_FILENAME } from "./read";

export function nodeStatusPath(productDir: string, nodeId: string): string {
  return join(productDir, SPEC_TREE_CONFIG.ROOT_DIRECTORY, nodeId, NODE_STATUS_FILENAME);
}

/** What one walk of the tree finds for a status read: every claim file, and every variant directory with or without one. */
export interface NodeStatusLayout {
  readonly statusPaths: readonly string[];
  readonly variantDirectories: readonly string[];
}

export async function collectNodeStatusLayout(
  directory: string,
  files: FileTree = nodeFileTree,
): Promise<NodeStatusLayout> {
  const entries = await readDirectoryEntries(directory, files);

  const statusPaths: string[] = [];
  const variantDirectories: string[] = [];
  for (const entry of entries) {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory) {
      if (entry.name.endsWith(KIND_REGISTRY.variant.suffix)) variantDirectories.push(entryPath);
      const below = await collectNodeStatusLayout(entryPath, files);
      statusPaths.push(...below.statusPaths);
      variantDirectories.push(...below.variantDirectories);
    } else if (entry.isFile && entry.name === NODE_STATUS_FILENAME) {
      statusPaths.push(entryPath);
    }
  }
  return { statusPaths, variantDirectories };
}

export async function collectNodeStatusFiles(
  directory: string,
  files: FileTree = nodeFileTree,
): Promise<readonly string[]> {
  return (await collectNodeStatusLayout(directory, files)).statusPaths;
}

async function readDirectoryEntries(directory: string, files: FileTree): Promise<readonly FileTreeEntry[]> {
  try {
    return await files.readDirectory(directory);
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") return [];
    throw error;
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
