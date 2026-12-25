/**
 * An in-memory directory standing in for spx's `methodology/` directory: each supplied line
 * carries a tree per coding agent and an optional source record, so a level-1 test of a tree read
 * runs over the shipped layout without the file system.
 *
 * @module harnesses/methodology/in-memory-tree-root
 */

import { join } from "node:path";

import {
  formatMethodologySourceRecord,
  FOUNDATION_MANIFEST_RELATIVE_PATH,
  FOUNDATION_PLUGIN_NAME,
  type MethodologySourceRecord,
  type MethodologyTreeFileSystem,
  SOURCE_RECORD_RELATIVE_PATH,
} from "@/lib/methodology";
import { createInMemoryHookFileSystem } from "@testing/harnesses/hooks/in-memory-claim-store";

const TREE_ROOT = "/in-memory-methodology";
const MANIFEST_PLACEHOLDER = "{}";

/** What a tree root carries per line: the coding agents with a tree, and an optional source record. */
export interface ShippedLineLayout {
  readonly codingAgents: readonly string[];
  readonly sourceRecord?: MethodologySourceRecord;
}

/** The files of a tree root with the supplied lines, by their path below it. */
export function shippedTreeFiles(layout: Readonly<Record<string, ShippedLineLayout>>): ReadonlyMap<string, string> {
  const files = new Map<string, string>();
  for (const [line, { codingAgents, sourceRecord }] of Object.entries(layout)) {
    for (const codingAgent of codingAgents) {
      files.set(
        join(line, codingAgent, FOUNDATION_PLUGIN_NAME, FOUNDATION_MANIFEST_RELATIVE_PATH),
        MANIFEST_PLACEHOLDER,
      );
    }
    if (sourceRecord !== undefined) {
      files.set(join(line, SOURCE_RECORD_RELATIVE_PATH), formatMethodologySourceRecord(sourceRecord));
    }
  }
  return files;
}

/** Holds a tree root with the supplied lines in memory. */
export async function withInMemoryShippedTreeRoot(
  layout: Readonly<Record<string, ShippedLineLayout>>,
  callback: (treeRoot: string, fs: MethodologyTreeFileSystem) => Promise<void>,
): Promise<void> {
  const files = createInMemoryHookFileSystem();
  for (const line of Object.keys(layout)) await files.writeDirectory(join(TREE_ROOT, line));
  for (const [path, text] of shippedTreeFiles(layout)) await files.writeFile(join(TREE_ROOT, path), text);
  await callback(TREE_ROOT, files.methodologyTree);
}
