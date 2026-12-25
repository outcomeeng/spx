/**
 * Temp directories standing in for spx's `methodology/` directory: each
 * supplied line carries a tree per coding agent and an optional source
 * record, so tree reads, provider checks, and diagnose probes run over a
 * real filesystem shaped like the shipped layout.
 *
 * @module harnesses/methodology/tree-root
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { type ShippedLineLayout, shippedTreeFiles } from "@testing/harnesses/methodology/in-memory-tree-root";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const TREE_ROOT_TEMP_PREFIX = "spx-methodology-tree-root-";

/** Materializes a temp directory standing in for spx's `methodology/` directory with the supplied lines. */
export async function withShippedTreeRoot(
  layout: Readonly<Record<string, ShippedLineLayout>>,
  callback: (treeRoot: string) => Promise<void>,
): Promise<void> {
  await withTempDir(TREE_ROOT_TEMP_PREFIX, async (treeRoot) => {
    for (const line of Object.keys(layout)) await mkdir(join(treeRoot, line), { recursive: true });
    for (const [path, text] of shippedTreeFiles(layout)) {
      await mkdir(dirname(join(treeRoot, path)), { recursive: true });
      await writeFile(join(treeRoot, path), text);
    }
    await callback(treeRoot);
  });
}
