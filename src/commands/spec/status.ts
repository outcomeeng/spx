import { CONFIG_PROCESS_CWD } from "@/lib/config/cwd";
import { type FileTree, nodeFileTree } from "@/lib/file-system/file-tree";
import { defaultGitDependencies, type GitDependencies } from "@/lib/git/root";
import {
  type ActiveProbeCompositePinSource,
  compareNodeStatusClaims,
  createNodeStatusProvider,
  createNodeStatusTreeSource,
  NODE_STATUS_CLAIM_DIFFERENCE,
  type NodeAttributedResultResolver,
  type NodeOutcomeResolver,
  type NodeProbeResultResolver,
  type NodeReadPathResolver,
  type NodeStatusClaimDifference,
  type NodeStatusClaimReport,
  readNodeStatusReports,
  regenerateNodeStatusClaims,
  updateNodeStatus,
} from "@/lib/node-status";
import {
  projectSpecTree,
  readSpecTree,
  type SpecTreeProjectedNode,
  type SpecTreeProjection,
  type SpecTreeSource,
} from "@/lib/spec-tree";
import { resolveKindLabel, SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import type { StateStoreFileSystem } from "@/lib/state-store";
import {
  authoredText,
  externalValue,
  joinTerminalText,
  jsonDocument,
  terminal,
  type TerminalText,
} from "@/lib/terminal-text/terminal-text";
import { lockfileNamesOf, testingRegistry } from "@/test/registry";

import { resolveSpecProductDir, type SpecProductDirWarningHandler } from "./root";

export const OUTPUT_FORMAT = {
  TEXT: "text",
  JSON: "json",
  MARKDOWN: "markdown",
  TABLE: "table",
} as const;

export const SPEC_STATUS_MESSAGE = {
  EMPTY: `No spec-tree nodes found in ${SPEC_TREE_CONFIG.ROOT_DIRECTORY}`,
} as const;

export const SPEC_STATUS_CHECK_MESSAGE = {
  DIFFERENCES: "Committed node status differs from the regenerated projection",
} as const;

const DEFAULT_FORMAT: OutputFormat = OUTPUT_FORMAT.TEXT;
const JSON_INDENTATION = 2;
const LINE_SEPARATOR = authoredText("\n");
const NODE_INDENT = "  ";
const MARKDOWN_NODE_PREFIX = "- ";
/** The column separator of `table` output: it opens, divides, and closes every row. */
export const SPEC_STATUS_TABLE_SEPARATOR = "|";
const TABLE_HEADER_SEPARATOR = "---";
const TABLE_HEADER = {
  KIND: "Kind",
  PATH: "Path",
  STATE: "State",
} as const;
export const SPEC_STATUS_TABLE_HEADER: TerminalText = formatTableRow([
  authoredText(TABLE_HEADER.KIND),
  authoredText(TABLE_HEADER.PATH),
  authoredText(TABLE_HEADER.STATE),
]);

export type OutputFormat = (typeof OUTPUT_FORMAT)[keyof typeof OUTPUT_FORMAT];

export class SpecStatusUpdateRequiresProductDirError extends Error {
  constructor() {
    super("Cannot update spec status for an injected in-memory source");
    this.name = "SpecStatusUpdateRequiresProductDirError";
  }
}

/** The rejection `--update --check` ends with when the committed claims differ from the regenerated ones. */
export class SpecStatusCheckDifferencesError extends Error {
  readonly differences: readonly NodeStatusClaimDifference[];
  readonly report: TerminalText;

  constructor(differences: readonly NodeStatusClaimDifference[]) {
    super(SPEC_STATUS_CHECK_MESSAGE.DIFFERENCES);
    this.name = "SpecStatusCheckDifferencesError";
    this.differences = differences;
    this.report = formatCheckDifferences(differences);
  }
}

interface StatusBaseOptions {
  cwd?: string;
  format?: OutputFormat;
  gitDependencies?: GitDependencies;
  /** The files of the product, read and written; the real file system when absent. */
  files?: FileTree;
  onWarning?: SpecProductDirWarningHandler;
  source?: SpecTreeSource;
  /** Active composite probe tuple for checking committed `probe` entry `compositePin` currency. */
  activeCompositePin?: ActiveProbeCompositePinSource;
}

/** What the status and next commands read and write through; the real file system and git when absent. */
export interface StatusCollaborators {
  readonly files?: FileTree;
  readonly gitDependencies?: GitDependencies;
  /** The store recorded runs are read from. */
  readonly stateFiles?: StateStoreFileSystem;
}

// The read path takes no resolver; the --update path requires one. The injected
// source/update arm keeps the fail-fast path testable while the filesystem update
// arm continues to reject `update: true` without a resolver at compile time.
interface StatusReadOptions extends StatusBaseOptions {
  update?: false;
  resolveOutcomeFor?: never;
  check?: never;
}

interface StatusUpdateOptions extends Omit<StatusBaseOptions, "source"> {
  source?: never;
  /** Refresh each node's spx.status.json before reporting the rollup. */
  update: true;
  /** Builds the per-node outcome resolver --update injects. */
  resolveOutcomeFor: (productDir: string) => NodeOutcomeResolver;
  /** Builds the resolver of the paths each linked reference's recorded result read. */
  resolveReadPathsFor?: (productDir: string) => NodeReadPathResolver;
  /** Builds the resolver of the audit and evidence results sealed audit runs recorded. */
  resolveAttributedResultsFor?: (productDir: string) => NodeAttributedResultResolver;
  /** Builds the resolver of the CI-signed `driveMode: spx` probe results sealed probe runs recorded. */
  resolveProbeResultsFor?: (productDir: string) => NodeProbeResultResolver;
  /** The dependency lockfile names an Agentic pin strips; defaults to those the testing registry's languages declare. */
  lockfileNames?: readonly string[];
  /** Compare the committed claims with the regenerated ones and write nothing. */
  check?: boolean;
}

interface StatusInMemoryUpdateOptions extends StatusBaseOptions {
  source: SpecTreeSource;
  /** Refresh each node's spx.status.json before reporting the rollup. */
  update: true;
  resolveOutcomeFor?: never;
  check?: never;
}

export type StatusOptions = StatusReadOptions | StatusUpdateOptions | StatusInMemoryUpdateOptions;

export async function statusCommand(
  options: StatusOptions = {},
): Promise<TerminalText> {
  if (options.source !== undefined) {
    if (options.update === true) {
      throw new SpecStatusUpdateRequiresProductDirError();
    }
    // Injected sources are in-memory and carry no productDir, so the node-status
    // read-back provider — which resolves each spx.status.json under productDir —
    // cannot apply here; this path bypasses filesystem and git resolution and
    // derives state live.
    return renderSpecStatus(projectSpecTree(await readSpecTree({ source: options.source })), options.format);
  }

  const gitDependencies = options.gitDependencies ?? defaultGitDependencies;
  const files = options.files ?? nodeFileTree;
  const productDir = await resolveSpecProductDir(
    options.cwd ?? CONFIG_PROCESS_CWD.read(),
    gitDependencies,
    options.onWarning,
  );
  if (options.update === true && options.check === true) {
    return checkNodeStatusClaims(options, productDir, gitDependencies);
  }
  if (options.update === true) {
    // --update refreshes each node's spx.status.json before the read-back below, so
    // the reported rollup reflects the just-written state. The resolver and git runner
    // are injected at the command edge; updateNodeStatus restricts writes to git-tracked
    // node directories so a stale, untracked, node-shaped directory is neither written
    // nor retained by the stale-file sweep.
    await updateNodeStatus(buildNodeStatusUpdateInput(options, productDir, gitDependencies));
  }
  // Read-back: a node's committed spx.status.json overrides live derivation; a node
  // with no status file yields undefined, routing the spec-tree library back to live
  // derivation.
  const providerOptions = {
    gitDependencies,
    files,
    ...(options.activeCompositePin === undefined ? {} : { activeCompositePin: options.activeCompositePin }),
  };
  const snapshot = await readSpecTree({
    source: createNodeStatusTreeSource(productDir, files),
    evidence: await createNodeStatusProvider(productDir, providerOptions),
  });
  return renderSpecStatus(
    projectSpecTree(snapshot),
    options.format,
    await readNodeStatusReports(productDir, providerOptions),
  );
}

/** The inputs `--update` and `--update --check` share: the resolvers the command edge injects. */
function buildNodeStatusUpdateInput(
  options: StatusUpdateOptions,
  productDir: string,
  gitDependencies: GitDependencies,
) {
  return {
    productDir,
    resolveOutcome: options.resolveOutcomeFor(productDir),
    gitDependencies,
    lockfileNames: options.lockfileNames ?? lockfileNamesOf(testingRegistry),
    ...(options.files === undefined ? {} : { files: options.files }),
    ...(options.activeCompositePin === undefined ? {} : { activeCompositePin: options.activeCompositePin }),
    ...(options.resolveReadPathsFor === undefined
      ? {}
      : { resolveReadPaths: options.resolveReadPathsFor(productDir) }),
    ...(options.resolveAttributedResultsFor === undefined
      ? {}
      : { resolveAttributedResults: options.resolveAttributedResultsFor(productDir) }),
    ...(options.resolveProbeResultsFor === undefined
      ? {}
      : { resolveProbeResults: options.resolveProbeResultsFor(productDir) }),
  };
}

/** Regenerates the claims `--update` would write, in memory, and reports how the committed claims differ; it writes no file and sweeps none. */
async function checkNodeStatusClaims(
  options: StatusUpdateOptions,
  productDir: string,
  gitDependencies: GitDependencies,
): Promise<TerminalText> {
  const { committed, regenerated } = await regenerateNodeStatusClaims(
    buildNodeStatusUpdateInput(options, productDir, gitDependencies),
  );
  const differences = compareNodeStatusClaims(committed, regenerated);
  if (differences.length > 0) throw new SpecStatusCheckDifferencesError(differences);
  return authoredText("");
}

function formatCheckDifferences(differences: readonly NodeStatusClaimDifference[]): TerminalText {
  const lines = differences.map((difference) =>
    difference.kind === NODE_STATUS_CLAIM_DIFFERENCE.ENTRY
      ? terminal`${externalValue(difference.nodeId)} ${authoredText(difference.kind)} ${
        externalValue(difference.section ?? "")
      } ${externalValue(difference.key ?? "")}`
      : terminal`${externalValue(difference.nodeId)} ${authoredText(difference.kind)}`
  );
  return joinTerminalText(LINE_SEPARATOR, [authoredText(SPEC_STATUS_CHECK_MESSAGE.DIFFERENCES), ...lines]);
}

/** The claim a node's JSON entry carries; `claims` is keyed by node id and absent for a node with no committed claim. */
export type SpecStatusClaims = ReadonlyMap<string, NodeStatusClaimReport>;

export function renderSpecStatus(
  projection: SpecTreeProjection,
  format: OutputFormat = DEFAULT_FORMAT,
  claims: SpecStatusClaims = new Map(),
): TerminalText {
  if (projection.nodes.length === 0 && format !== OUTPUT_FORMAT.JSON) {
    return authoredText(SPEC_STATUS_MESSAGE.EMPTY);
  }

  switch (format) {
    case OUTPUT_FORMAT.JSON:
      return formatJSON(projection, claims);
    case OUTPUT_FORMAT.MARKDOWN:
      return formatMarkdown(projection);
    case OUTPUT_FORMAT.TABLE:
      return formatTable(projection);
    case OUTPUT_FORMAT.TEXT:
      return formatText(projection);
    default: {
      const unsupportedFormat: never = format;
      throw new RangeError(`Unsupported spec status output format: ${unsupportedFormat}`);
    }
  }
}

function formatJSON(projection: SpecTreeProjection, claims: SpecStatusClaims): TerminalText {
  return jsonDocument(
    { ...projection, nodes: projection.nodes.map((node) => withClaim(node, claims)) },
    JSON_INDENTATION,
  );
}

type SpecStatusJsonNode = Omit<SpecTreeProjectedNode, "children"> & {
  readonly claim?: NodeStatusClaimReport;
  readonly children: readonly SpecStatusJsonNode[];
};

function withClaim(node: SpecTreeProjectedNode, claims: SpecStatusClaims): SpecStatusJsonNode {
  const claim = claims.get(node.id);
  return {
    ...node,
    ...(claim === undefined ? {} : { claim: { ...claim, state: claim.state ?? node.state } }),
    children: node.children.map((child) => withClaim(child, claims)),
  };
}

function formatText(projection: SpecTreeProjection): TerminalText {
  return joinTerminalText(LINE_SEPARATOR, projection.nodes.map((node) => formatTextNode(node)));
}

function formatTextNode(node: SpecTreeProjectedNode, depth = 0): TerminalText {
  const current = terminal`${authoredText(NODE_INDENT.repeat(depth))}${formatNodeLabel(node)}`;
  const children = node.children.map((child) => formatTextNode(child, depth + 1));
  return joinTerminalText(LINE_SEPARATOR, [current, ...children]);
}

function formatMarkdown(projection: SpecTreeProjection): TerminalText {
  return joinTerminalText(LINE_SEPARATOR, projection.nodes.map((node) => formatMarkdownNode(node)));
}

function formatMarkdownNode(node: SpecTreeProjectedNode, depth = 0): TerminalText {
  const current = terminal`${authoredText(`${NODE_INDENT.repeat(depth)}${MARKDOWN_NODE_PREFIX}`)}${
    formatNodeLabel(node)
  }`;
  const children = node.children.map((child) => formatMarkdownNode(child, depth + 1));
  return joinTerminalText(LINE_SEPARATOR, [current, ...children]);
}

function formatTable(projection: SpecTreeProjection): TerminalText {
  const rows = flattenProjectionNodes(projection.nodes).map((node) =>
    formatTableRow([
      authoredText(resolveKindLabel(node.kind)),
      externalValue(node.id),
      authoredText(node.state),
    ])
  );
  const headerSeparator = authoredText(TABLE_HEADER_SEPARATOR);
  return joinTerminalText(LINE_SEPARATOR, [
    SPEC_STATUS_TABLE_HEADER,
    formatTableRow([headerSeparator, headerSeparator, headerSeparator]),
    ...rows,
  ]);
}

function flattenProjectionNodes(nodes: readonly SpecTreeProjectedNode[]): readonly SpecTreeProjectedNode[] {
  return nodes.flatMap((node) => [node, ...flattenProjectionNodes(node.children)]);
}

function formatTableRow(values: readonly TerminalText[]): TerminalText {
  const edge = authoredText(SPEC_STATUS_TABLE_SEPARATOR);
  const row = joinTerminalText(authoredText(` ${SPEC_STATUS_TABLE_SEPARATOR} `), values);
  return terminal`${edge} ${row} ${edge}`;
}

/** A node's label: the registry-owned kind label, the node path read from the tree, and the derived state. */
function formatNodeLabel(node: SpecTreeProjectedNode): TerminalText {
  return terminal`${authoredText(resolveKindLabel(node.kind))} ${externalValue(node.id)} [${authoredText(node.state)}]`;
}
