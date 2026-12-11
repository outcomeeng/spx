import { CONFIG_PROCESS_CWD } from "@/lib/config/cwd";
import { type FileTree, nodeFileTree } from "@/lib/file-system/file-tree";
import type { GitDependencies } from "@/lib/git/root";
import { createNodeStatusTreeSource } from "@/lib/node-status";
import {
  findNextSpecTreeNode,
  readSpecTree,
  type SpecTreeNode,
  type SpecTreeSnapshot,
  type SpecTreeSource,
} from "@/lib/spec-tree";
import { resolveKindLabel, SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import {
  authoredText,
  externalValue,
  joinTerminalText,
  terminal,
  type TerminalText,
} from "@/lib/terminal-text/terminal-text";
import { resolveSpecProductDir, type SpecProductDirWarningHandler } from "./root";

export const SPEC_NEXT_MESSAGE = {
  EMPTY: `No spec-tree nodes found in ${SPEC_TREE_CONFIG.ROOT_DIRECTORY}`,
  COMPLETE: "All spec-tree nodes are passing",
  HEADING: "Next spec-tree node:",
  KIND_LABEL: "Kind",
  PATH_LABEL: "Path",
  STATE_LABEL: "State",
} as const;

const INDENT = "  ";

export interface NextOptions {
  cwd?: string;
  gitDependencies?: GitDependencies;
  /** The files of the product; the real file system when absent. */
  files?: FileTree;
  onWarning?: SpecProductDirWarningHandler;
  source?: SpecTreeSource;
}

export async function nextCommand(options: NextOptions = {}): Promise<TerminalText> {
  if (options.source !== undefined) {
    // Injected sources bypass filesystem and git resolution.
    const snapshot = await readSpecTree({ source: options.source });
    return formatNextSpecTreeNode(snapshot);
  }

  const productDir = await resolveSpecProductDir(
    options.cwd ?? CONFIG_PROCESS_CWD.read(),
    options.gitDependencies,
    options.onWarning,
  );
  const source = createNodeStatusTreeSource(productDir, options.files ?? nodeFileTree);
  const snapshot = await readSpecTree({ source });

  return formatNextSpecTreeNode(snapshot);
}

function formatNextSpecTreeNode(snapshot: SpecTreeSnapshot): TerminalText {
  if (snapshot.allNodes.length === 0) {
    return authoredText(SPEC_NEXT_MESSAGE.EMPTY);
  }

  const next = findNextSpecTreeNode(snapshot);

  if (next === null) {
    return authoredText(SPEC_NEXT_MESSAGE.COMPLETE);
  }

  return formatNextNode(next);
}

function formatNextNode(node: SpecTreeNode): TerminalText {
  const indent = authoredText(INDENT);
  return joinTerminalText(authoredText("\n"), [
    authoredText(SPEC_NEXT_MESSAGE.HEADING),
    authoredText(""),
    terminal`${indent}${authoredText(SPEC_NEXT_MESSAGE.PATH_LABEL)}: ${externalValue(node.id)}`,
    terminal`${indent}${authoredText(SPEC_NEXT_MESSAGE.KIND_LABEL)}: ${authoredText(resolveKindLabel(node.kind))}`,
    terminal`${indent}${authoredText(SPEC_NEXT_MESSAGE.STATE_LABEL)}: ${authoredText(node.state)}`,
  ]);
}
