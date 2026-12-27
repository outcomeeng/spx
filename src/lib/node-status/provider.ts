import { dirname, join, relative } from "node:path";

import { type FileTree, nodeFileTree } from "@/lib/file-system/file-tree";
import { defaultGitDependencies, type GitDependencies } from "@/lib/git/root";
import { listTrackedPaths } from "@/lib/git/tracked-paths";
import {
  KIND_REGISTRY,
  parseSpecTreeNodeDirectoryName,
  SPEC_TREE_CONFIG,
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
import { collectNodeStatusFiles } from "./status-files";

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
 * verdict and the currency of its pin against the checkout. A parent whose
 * `.variant` children carry claims takes its state from theirs. A node with no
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
  let trackedPaths: Promise<ReadonlySet<string>> | undefined;
  const readTrackedPaths = (): Promise<
    ReadonlySet<string>
  > => (trackedPaths ??= listTrackedPaths(productDir, gitDependencies).then((paths) => paths ?? new Set<string>()));
  const treeRoot = join(productDir, SPEC_TREE_CONFIG.ROOT_DIRECTORY);
  const statesByNode = new Map<string, SpecTreeNodeState>();
  // The state of a claim keying only `audit` entries whose spec declares no Test, Evaluate or Probe Assertion,
  // read as the claim of a node whose only Assertions are Audit Assertions.
  const auditOnlyStatesByNode = new Map<string, SpecTreeNodeState>();
  const variantsByParent = new Map<string, string[]>();

  for (const statusPath of await collectNodeStatusFiles(treeRoot, files)) {
    const nodeDir = dirname(statusPath);
    const nodeId = relative(treeRoot, nodeDir).split(/[\\/]/).join(PATH_SEPARATOR);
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
      && !(await readNodeSpecDeclaration(productDir, nodeId, files)).declaresNonAuditAssertion
    ) {
      auditOnlyStatesByNode.set(nodeId, await classifyClaim(nodeId, read.claim, false));
    }
    if (nodeId.endsWith(KIND_REGISTRY.variant.suffix)) {
      const parent = dirname(nodeId);
      variantsByParent.set(parent, [...(variantsByParent.get(parent) ?? []), nodeId]);
    }
  }
  for (const [parent, variants] of variantsByParent) {
    statesByNode.set(
      parent,
      classifyParentOfVariants(variants.map((variant) => statesByNode.get(variant) ?? SPEC_TREE_NODE_STATE.DECLARED)),
    );
  }
  return {
    // A node with no evidence artifact whose spec declares only Audit Assertions reads its audit-only state;
    // a node that holds evidence artifacts and whose claim records no result for them lacks required results.
    stateForNode(
      node: SpecTreeNodeSourceEntry,
      evidence: readonly SpecTreeEvidenceSourceEntry[] = [],
    ): SpecTreeNodeState | undefined {
      const auditOnly = evidence.length === 0 ? auditOnlyStatesByNode.get(node.id) : undefined;
      return auditOnly ?? statesByNode.get(node.id);
    },
  };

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
    const tracked = await readTrackedPaths();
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
