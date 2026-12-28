import { dirname, join, posix, relative } from "node:path";

import { type FileTree, nodeFileTree } from "@/lib/file-system/file-tree";
import { defaultGitDependencies, type GitDependencies } from "@/lib/git/root";
import { createTrackedPathInclusion, listTrackedPaths } from "@/lib/git/tracked-paths";
import {
  deriveLiveNodeState,
  parseSpecTreeNodeDirectoryName,
  SPEC_TREE_CONFIG,
  SPEC_TREE_ENTRY_TYPE,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_NODE_STATE,
  type SpecTreeEvidenceProvider,
  type SpecTreeEvidenceSourceEntry,
  type SpecTreeNodeSourceEntry,
  type SpecTreeNodeState,
} from "@/lib/spec-tree";
import {
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  NODE_STATUS_CLAIM_SHAPE,
  type NodeStatusClaim,
  nodeStatusClaimResults,
} from "./claim";
import {
  classifyNodeClaim,
  classifyParentOfVariants,
  createClaimHistoryReader,
  governingDeclarationPaths,
} from "./claim-state";
import { classifyNodeStatus, hasNodeStatusVerificationReferences } from "./classify";
import { type ActiveProbeCompositePinSource, createPinChangeReader, resultCurrency } from "./currency";
import { createNodeStatusExcludeReader } from "./exclude";
import { NODE_STATUS_FILENAME, parseNodeStatusFile } from "./read";
import { readNodeSpecDeclaration } from "./spec-declaration";
import { collectNodeStatusLayout } from "./status-files";
import { createNodeStatusTreeSource } from "./tree-source";

const PATH_SEPARATOR = SPEC_TREE_GRAMMAR.PATH_SEPARATOR;
const ROOT_PREFIX = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}${PATH_SEPARATOR}`;

export interface NodeStatusProviderOptions {
  /** Git runner for pin currency and claim history; defaults to the production runner. */
  readonly gitDependencies?: GitDependencies;
  /** The files of the product; the real file system when absent. */
  readonly files?: FileTree;
  /** Active composite probe tuple for checking committed `probe` entry currency. */
  readonly activeCompositePin?: ActiveProbeCompositePinSource;
}

/**
 * Build a spec-tree evidence provider that overrides each node's live-derived
 * state with the state derived from its co-located `spx.status.json`.
 *
 * Each claim is read in the shape it was written: a version-1 claim classifies
 * from spec structure and its mechanism rollups, a 4.0 claim from each result's
 * verdict and the currency of its pin against the checkout. A parent takes its
 * state from its `.variant` children, each counted with the state it reads itself:
 * from its claim of either shape, or live when it has none. A variant directory
 * that holds no claim and no tracked file is left out. A node with no
 * persisted file yields `undefined`, which routes the spec-tree library back to
 * live derivation. The factory resolves every state before it returns, so the
 * provider itself reads nothing and writes nothing.
 *
 * @param productDir - Absolute path to the product directory.
 */
export async function createNodeStatusProvider(
  productDir: string,
  options: NodeStatusProviderOptions = {},
): Promise<SpecTreeEvidenceProvider> {
  const { gitDependencies = defaultGitDependencies, files = nodeFileTree, activeCompositePin } = options;
  const excludeReader = createNodeStatusExcludeReader(productDir, files);
  const pinChanges = createPinChangeReader({
    productDir,
    git: gitDependencies,
    files,
    ...(activeCompositePin === undefined ? {} : { activeCompositePin }),
  });
  const history = createClaimHistoryReader({ productDir, git: gitDependencies });
  let trackedPaths: Promise<ReadonlySet<string> | undefined> | undefined;
  const readTrackedPaths = (): Promise<ReadonlySet<string> | undefined> => (
    trackedPaths ??= listTrackedPaths(productDir, gitDependencies)
  );
  const treeRoot = join(productDir, SPEC_TREE_CONFIG.ROOT_DIRECTORY);
  const statesByNode = new Map<string, SpecTreeNodeState>();
  // The state of a claim keying only `audit` entries whose spec declares only keyed Audit Assertions,
  // which holds while the node has no evidence artifact.
  const auditOnlyStatesByNode = new Map<string, SpecTreeNodeState>();
  const nodeIdOf = (nodeDir: string): string => relative(treeRoot, nodeDir).split(/[\\/]/).join(PATH_SEPARATOR);
  const recordedState = (nodeId: string, holdsEvidence: boolean): SpecTreeNodeState | undefined =>
    (holdsEvidence ? undefined : auditOnlyStatesByNode.get(nodeId)) ?? statesByNode.get(nodeId);

  const layout = await collectNodeStatusLayout(treeRoot, files);
  for (const statusPath of layout.statusPaths) {
    const nodeId = nodeIdOf(dirname(statusPath));
    const read = parseNodeStatusFile(JSON.parse(files.readTextSync(statusPath)), statusPath);
    if (read.shape === NODE_STATUS_CLAIM_SHAPE.VERSION_1) {
      statesByNode.set(
        nodeId,
        classifyNodeStatus({
          hasVerificationReferences: hasNodeStatusVerificationReferences(read.claim.verification),
          isExcluded: excludeReader.isExcluded({ id: nodeId }),
          verification: read.claim.verification,
        }),
      );
      continue;
    }
    const linksArtifacts = claimLinksEvidenceArtifacts(read.claim);
    statesByNode.set(nodeId, await classifyClaim(nodeId, read.claim, !linksArtifacts));
    if (
      !linksArtifacts && claimKeysAuditAssertions(read.claim)
      && (await readNodeSpecDeclaration(productDir, nodeId, files)).declaresOnlyKeyedAuditAssertions
    ) {
      auditOnlyStatesByNode.set(nodeId, await classifyClaim(nodeId, read.claim, false));
    }
  }
  await deriveParentStates(layout.variantDirectories.map(nodeIdOf));
  return {
    // A node with no evidence artifact whose spec declares only keyed Audit Assertions reads its audit-only state;
    // a node that holds evidence artifacts and whose claim records no result for them lacks required results.
    stateForNode: (
      node: SpecTreeNodeSourceEntry,
      evidence: readonly SpecTreeEvidenceSourceEntry[] = [],
    ): SpecTreeNodeState | undefined => recordedState(node.id, evidence.length > 0),
  };

  /**
   * Give each parent of variants the state its variants derive, in place of the state of its own claim. A parent
   * without a claim whose variants have none either keeps no state here, so the library derives it live.
   */
  async function deriveParentStates(variantIds: readonly string[]): Promise<void> {
    if (variantIds.length === 0) return;
    const isTracked = createTrackedPathInclusion(await readTrackedPaths());
    const variantsByParent = new Map<string, string[]>();
    for (const variant of variantIds) {
      if (!statesByNode.has(variant) && !isTracked(`${ROOT_PREFIX}${variant}`)) continue;
      const parent = posix.dirname(variant);
      variantsByParent.set(parent, [...(variantsByParent.get(parent) ?? []), variant]);
    }
    const evidenceByNode = await readEvidenceByNode(productDir, files);
    for (const [parent, variants] of variantsByParent) {
      if (![parent, ...variants].some((nodeId) => statesByNode.has(nodeId))) continue;
      const variantStates = variants.map((variant) => {
        const evidence = evidenceByNode.get(variant) ?? [];
        return recordedState(variant, evidence.length > 0) ?? deriveLiveNodeState(evidence);
      });
      auditOnlyStatesByNode.delete(parent);
      statesByNode.set(parent, classifyParentOfVariants(variantStates));
    }
  }

  async function classifyClaim(
    nodeId: string,
    claim: NodeStatusClaim,
    requiredArtifactsMissing: boolean,
  ): Promise<SpecTreeNodeState> {
    const results = await Promise.all(
      nodeStatusClaimResults(claim).map(async ({ section, key, entry }) => ({
        verdict: entry[NODE_STATUS_CLAIM_FIELD.VERDICT],
        currency: await resultCurrency(section, entry, pinChanges, key),
      })),
    );
    const nodePath = `${ROOT_PREFIX}${nodeId}`;
    const facts = {
      requiredArtifactsMissing,
      results,
    };
    const withoutHistory = classifyNodeClaim({ ...facts, recordedPassingAtOrAfterDeclaration: false });
    if (withoutHistory === SPEC_TREE_NODE_STATE.PASSING) return withoutHistory;
    const tracked = await readTrackedPaths() ?? new Set<string>();
    const declarationPaths = governingDeclarationPaths(nodePath, specPathOf(nodePath, tracked), tracked);
    return classifyNodeClaim({
      ...facts,
      recordedPassingAtOrAfterDeclaration: await history.recordedPassingAtOrAfterDeclaration(
        `${nodePath}${PATH_SEPARATOR}${NODE_STATUS_FILENAME}`,
        declarationPaths,
      ),
    });
  }
}

/** The evidence files of each node that holds one, as the product's spec tree reads them. */
async function readEvidenceByNode(
  productDir: string,
  files: FileTree,
): Promise<ReadonlyMap<string, readonly SpecTreeEvidenceSourceEntry[]>> {
  const evidenceByNode = new Map<string, SpecTreeEvidenceSourceEntry[]>();
  for await (const entry of createNodeStatusTreeSource(productDir, files).entries()) {
    if (entry.type !== SPEC_TREE_ENTRY_TYPE.EVIDENCE) continue;
    evidenceByNode.set(entry.parentId, [...(evidenceByNode.get(entry.parentId) ?? []), entry]);
  }
  return evidenceByNode;
}

/** The tracked spec file of a node: the canonical `{slug}.spec.md` or the prior `{slug}.md`. */
function specPathOf(nodePath: string, trackedPaths: ReadonlySet<string>): string {
  const directoryName = nodePath.slice(nodePath.lastIndexOf(PATH_SEPARATOR) + 1);
  const slug = parseSpecTreeNodeDirectoryName(directoryName)?.slug ?? directoryName;
  const canonical = `${nodePath}${PATH_SEPARATOR}${slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX}`;
  return trackedPaths.has(canonical)
    ? canonical
    : `${nodePath}${PATH_SEPARATOR}${slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX}`;
}

/** Whether the claim keys an `audit` entry, which a node holds for each keyed Audit Assertion of its spec. */
function claimKeysAuditAssertions(claim: NodeStatusClaim): boolean {
  return Object.keys(claim[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.AUDIT] ?? {}).length > 0;
}

/** Whether the claim records a result for a linked test, eval or probe artifact, the entries the writer folds only from the node's evidence paths. */
function claimLinksEvidenceArtifacts(claim: NodeStatusClaim): boolean {
  const verification = claim[NODE_STATUS_CLAIM_FIELD.VERIFICATION];
  return ARTIFACT_SECTIONS.some((section) => Object.keys(verification[section] ?? {}).length > 0);
}

const ARTIFACT_SECTIONS = [
  NODE_STATUS_CLAIM_SECTION.TEST,
  NODE_STATUS_CLAIM_SECTION.EVAL,
  NODE_STATUS_CLAIM_SECTION.PROBE,
] as const;
