/**
 * Level-2 harness that writes one product tree to a file tree and reads it back through the
 * spec-tree source and the status store, so a test compares the in-memory file tree with the real
 * file system.
 *
 * @module harnesses/test-environment/file-tree-boundary
 */

import { dirname, join } from "node:path";

import type { FileTree } from "@/lib/file-system/file-tree";
import { type NodeStatusRead, readNodeStatus } from "@/lib/node-status/read";
import { nodeStatusPath } from "@/lib/node-status/status-files";
import {
  createFilesystemSpecTreeSource,
  readSpecTree,
  SPEC_TREE_ENTRY_TYPE,
  type SpecTreeGrammarSelection,
} from "@/lib/spec-tree";
import type { FileTreeProduct } from "@testing/generators/test-environment/in-memory-file-tree";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const TEMP_DIR_PREFIX = "spx-in-memory-file-tree-";
const IN_MEMORY_SUFFIX = "-in-memory";

/** The two product directories of a boundary case: one on the real file system, one that exists only in memory. */
export type FileTreeBoundaryDirs = {
  readonly onDisk: string;
  readonly inMemory: string;
};

/**
 * Runs the callback with a fresh product directory on the real file system, removed when it returns
 * or throws, and a product directory absent from disk for the in-memory copy, so a read that ignores
 * the injected tree finds nothing there.
 */
export function withFileTreeBoundaryDirs<T>(callback: (dirs: FileTreeBoundaryDirs) => Promise<T>): Promise<T> {
  return withTempDir(TEMP_DIR_PREFIX, (onDisk) => callback({ onDisk, inMemory: `${onDisk}${IN_MEMORY_SUFFIX}` }));
}

/** What a read of a product tree returns: its Nodes, the text of each spec, and each Node's status claim. */
export type ProductTreeRead = {
  readonly nodes: readonly { readonly id: string; readonly kind: string }[];
  readonly specs: Readonly<Record<string, string>>;
  readonly claims: Readonly<Record<string, NodeStatusRead | undefined>>;
};

/** Writes every file of the product tree under the product directory through the file tree. */
export async function writeProductTree(files: FileTree, productDir: string, product: FileTreeProduct): Promise<void> {
  for (const [path, text] of product.files) await files.writeText(join(productDir, path), text);
}

/** Reads the product tree under the product directory through the spec-tree source and the status store. */
export async function readProductTree(
  files: FileTree,
  productDir: string,
  selection: SpecTreeGrammarSelection,
): Promise<ProductTreeRead> {
  const source = createFilesystemSpecTreeSource({ productDir, files, selection });
  const snapshot = await readSpecTree({ source });
  const specs: Record<string, string> = {};
  for (const entry of snapshot.entries) {
    const holdsText = entry.type === SPEC_TREE_ENTRY_TYPE.NODE || entry.type === SPEC_TREE_ENTRY_TYPE.DECISION;
    if (holdsText && entry.ref?.path !== undefined) {
      specs[entry.ref.path] = await source.readText!(entry.ref);
    }
  }
  const claims: Record<string, NodeStatusRead | undefined> = {};
  for (const node of snapshot.allNodes) {
    claims[node.id] = readNodeStatus(dirname(nodeStatusPath(productDir, node.id)), files);
  }
  return {
    nodes: snapshot.allNodes.map((node) => ({ id: node.id, kind: node.kind })),
    specs,
    claims,
  };
}
