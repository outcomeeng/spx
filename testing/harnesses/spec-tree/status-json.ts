/**
 * The `spx spec status --json` document as a test reads it.
 *
 * @module testing/harnesses/spec-tree/status-json
 */

import { OUTPUT_FORMAT, statusCommand } from "@/commands/spec/status";
import type { FileTree } from "@/lib/file-system/file-tree";
import type { GitDependencies } from "@/lib/git/root";

/** A result as the `spx spec status --json` document carries it; every field is read as the document spells it. */
export interface ReportedStatusResult {
  readonly section: string;
  readonly key: string;
  readonly verdict: string;
  readonly commit?: string;
  readonly read?: readonly string[];
  readonly actor?: { readonly kind: string; readonly id: string };
  readonly run?: string;
  readonly currency: string;
}

/** A node as the `spx spec status --json` document carries it, with the claim it reports when it has one. */
export interface ReportedStatusNode {
  readonly id: string;
  readonly state: string;
  readonly children: readonly ReportedStatusNode[];
  readonly claim?: {
    readonly shape: string;
    readonly state: string;
    readonly results: readonly ReportedStatusResult[];
  };
}

/**
 * Runs `spx spec status --json` through the production status command against `productDir` and returns the
 * document's entry for `nodeId`, or `undefined` when the document holds none. The command reads the real
 * file system unless `files` gives it another file tree.
 */
export async function readStatusJsonNode(
  productDir: string,
  nodeId: string,
  gitDependencies: GitDependencies,
  files?: FileTree,
): Promise<ReportedStatusNode | undefined> {
  const output = await statusCommand({ cwd: productDir, format: OUTPUT_FORMAT.JSON, gitDependencies, files });
  const document = JSON.parse(output) as { readonly nodes: readonly ReportedStatusNode[] };
  const search = (nodes: readonly ReportedStatusNode[]): ReportedStatusNode | undefined => {
    for (const node of nodes) {
      if (node.id === nodeId) return node;
      const found = search(node.children);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return search(document.nodes);
}
