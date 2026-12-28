import { dirname, join, posix } from "node:path";

import { createNodeOutcomeResolver } from "@/commands/spec/node-outcome-resolver";
import { type RecordedTestRun, runNodeCommand } from "@/commands/test";
import { DEFAULT_METHODOLOGY_SOURCE, METHODOLOGY_SECTION } from "@/config/methodology";
import type { Config } from "@/config/types";
import { PROBE_DRIVE_MODE } from "@/domains/verify/probe-manifest";
import type { FileTree } from "@/lib/file-system/file-tree";
import { GIT_NULL_DELIMITED_FLAG, GIT_NULL_RECORD_SEPARATOR } from "@/lib/git/name-status";
import { GIT_ROOT_COMMAND, GIT_STATUS_PORCELAIN_ARGS, type GitDependencies } from "@/lib/git/root";
import {
  claimShapeOfMethodologyVersion,
  createNodeStatusFile,
  createNodeStatusMechanismRecord,
  createNodeStatusProvider,
  createPinChangeReader,
  NODE_STATUS_ACTOR_KIND,
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  NODE_STATUS_CLAIM_SHAPE,
  NODE_STATUS_DEFAULT_MALLEABILITY,
  NODE_STATUS_EVIDENCE_OUTCOME,
  NODE_STATUS_EXCLUDE_LINE_GRAMMAR,
  NODE_STATUS_FILENAME,
  NODE_STATUS_MALLEABILITY,
  NODE_STATUS_VERIFICATION_MECHANISM,
  type NodeAttributedRequest,
  type NodeAttributedResultResolver,
  type NodeOutcomeResolver,
  type NodeProbeResultResolver,
  type NodeReadPathResolver,
  type NodeStatusClaim,
  type NodeStatusClaimEntry,
  type NodeStatusClaimSection,
  type NodeStatusClaimVerification,
  type NodeStatusEvidenceOutcome,
  type NodeStatusFile,
  type NodeStatusMalleability,
  type PinChangeReader,
  readNodeStatus,
  serializeNodeStatus,
  serializeNodeStatusClaim,
  updateNodeStatus,
} from "@/lib/node-status";
import {
  KIND_REGISTRY,
  readSpecTree,
  SPEC_CONTEXT_SELECTED_METADATA_KEY,
  SPEC_TREE_CONFIG,
  SPEC_TREE_EVIDENCE_FILE,
  SPEC_TREE_EVIDENCE_LINK_TEXT,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_NODE_STATE,
  type SpecTreeNodeState,
} from "@/lib/spec-tree";
import { compareAsciiStrings, type StateStoreFileSystem } from "@/lib/state-store";
import { testingRegistry } from "@/test/registry";
import {
  ALL_EVIDENCE_SPEC,
  AUDIT_ONLY_SPEC,
  AUDIT_ONLY_VERIFICATION_MALLEABLE_SPEC,
  AUDIT_ROWS_AND_PLAIN_AUDIT_TAG_SPEC,
  AUDIT_ROWS_AND_UNSLUGGED_AUDIT_ROW_SPEC,
  AUDIT_ROWS_AND_UNTAGGED_ASSERTION_SPEC,
  AUDIT_ROWS_LEVEL_TWO_SPEC,
  AUDIT_ROWS_SPEC,
  CLASSIFICATION_SPEC,
  CLASSIFICATION_TEST,
  EVAL_LINKED_SPEC,
  LINKED_SPEC,
  PLAIN_TEST_AND_AUDIT_SPEC,
  PLAIN_TEST_AND_AUDIT_VERIFICATION_MALLEABLE_SPEC,
  SPEC_MALLEABLE_SPEC,
  VERIFICATION_MALLEABLE_SPEC,
} from "@testing/fixtures/node-status/payloads";
import { MINIMAL_SPEC_TREE_CONFIG } from "@testing/generators/config/config";
import { arbitraryFixtureAuthoredLine } from "@testing/generators/methodology/tree";
import {
  ANCESTOR_DECISION_PLACEMENT,
  type ClaimComparisonFixture,
  type ClassificationFixtureFacts,
  type ClassificationTreeFixture,
  createClaimedTestStatus,
  DECISION_PLACEMENT,
  type DecisionPlacement,
  NODE_STATUS_TEST_GENERATOR,
  PIN_CHECKOUT_EDIT,
  type PinCurrencyCheckout,
  type PinnedNodeFixture,
  type RecordedRun,
  type RecordedRunSets,
  type StatusWriterTreeFixture,
  type StatusWriterTreeNode,
  type VariantParentFixture,
} from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryProbeCompositePin } from "@testing/generators/verify/probe";
import { listFilePaths } from "@testing/harnesses/file-tree-walk";
import {
  type ProductFiles,
  type StatusProductProvider,
  type StatusTarget,
  statusTargetOf,
  withInMemoryStatusProduct,
} from "@testing/harnesses/node-status/status-product";
import type { SpecTreeEnv } from "@testing/harnesses/spec-tree/spec-tree-env";
import { createRecordingCommandRunner } from "@testing/harnesses/testing/typescript-recording-runner";

const ROOT = SPEC_TREE_CONFIG.ROOT_DIRECTORY;
const PATH_SEPARATOR = SPEC_TREE_GRAMMAR.PATH_SEPARATOR;
const EVIDENCE_DIRECTORY = SPEC_TREE_EVIDENCE_FILE.DIRECTORY_NAME;
const SPEC_FILE_SUFFIX = SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX;
const EXCLUDE_ENTRY_SEPARATOR = NODE_STATUS_EXCLUDE_LINE_GRAMMAR.ENTRY_SEPARATOR;
/**
 * Porcelain v1 `-z` output: each record is a two-character status code, one space,
 * and the path, terminated by NUL; a rename or copy record is followed by one more
 * NUL-terminated record carrying the source path with no status code.
 */
const GIT_PORCELAIN_STATUS_PREFIX_LENGTH = 3;
const GIT_PORCELAIN_SOURCE_PATH_CODES: ReadonlySet<string> = new Set(["R", "C"]);

export type ClassificationTreeNodeExpectation = {
  readonly nodeId: string;
  readonly slug: string;
  readonly facts: ClassificationFixtureFacts;
  readonly evidencePaths: readonly string[];
  readonly statusPath: string;
};

export type ClassificationTreeEnv = {
  readonly env: SpecTreeEnv;
  readonly target: StatusTarget;
  readonly expectations: readonly ClassificationTreeNodeExpectation[];
  readonly fixturePayloads: {
    readonly spec: string;
    readonly test: string;
  };
  /** The production resolver over whatever testing evidence is recorded so far; it records none itself. */
  recordedOutcomeResolver(): NodeOutcomeResolver;
  /**
   * Record the outcome evidence over the tracked spec tree, write the projection `--update` produces from it,
   * commit that projection, and return the resolver over the recorded evidence.
   */
  commitProjection(): Promise<NodeOutcomeResolver>;
  /** Replace the committed status file of `node` with a version-1 claim of every linked reference as `outcome`, and commit it. */
  commitContradiction(node: ClassificationTreeNodeExpectation, outcome: NodeStatusEvidenceOutcome): Promise<void>;
  recordOutcomeEvidence(): Promise<{
    readonly resolveOutcome: NodeOutcomeResolver;
    readonly runs: readonly {
      readonly nodeId: string;
      readonly evidencePaths: readonly string[];
      readonly result: RecordedTestRun;
      readonly runnerCalls: readonly {
        readonly command: string;
        readonly args: readonly string[];
      }[];
    }[];
  }>;
};

// Materialize a generated classification tree into a product: each node becomes a
// directory with a spec file, optional co-located tests, and optional spx/EXCLUDE
// membership, exactly as the classification facts dictate. The product is then a
// git repository whose index holds the whole materialized spec tree, so every node
// spec and linked evidence file is tracked before the callback runs. The product
// declares the minimal spec-tree config, so the harness never reads the real
// repository's configuration.
export async function withClassificationTree(
  fixture: ClassificationTreeFixture,
  callback: (tree: ClassificationTreeEnv) => Promise<void>,
  withProduct: StatusProductProvider = withInMemoryStatusProduct,
): Promise<void> {
  await withProduct(MINIMAL_SPEC_TREE_CONFIG, async (product) => {
    const { env, git, stateFiles } = product;
    const target = statusTargetOf(product);
    const materialized = await materializeNodes(
      env,
      fixture.nodes.map((node) => ({
        dirName: node.dirName,
        slug: node.slug,
        isExcluded: node.facts.isExcluded,
        evidenceReferences: node.evidenceReference === undefined ? [] : [node.evidenceReference],
      })),
    );
    await product.track([ROOT]);
    const expectations: ClassificationTreeNodeExpectation[] = fixture.nodes.map((node, index) => ({
      nodeId: node.dirName,
      slug: node.slug,
      facts: node.facts,
      evidencePaths: materialized[index]?.evidencePaths ?? [],
      statusPath: nodeTreePath(node.dirName, NODE_STATUS_FILENAME),
    }));
    const outcomeResolver = (): NodeOutcomeResolver =>
      createNodeOutcomeResolver({
        productDir: env.productDir,
        registry: testingRegistry,
        fs: stateFiles,
        files: env.files,
      });

    const recordOutcomeEvidence: ClassificationTreeEnv["recordOutcomeEvidence"] = async () => {
      const runs: Array<{
        readonly nodeId: string;
        readonly evidencePaths: readonly string[];
        readonly result: RecordedTestRun;
        readonly runnerCalls: readonly {
          readonly command: string;
          readonly args: readonly string[];
        }[];
      }> = [];
      for (const expectation of expectations) {
        if (!expectation.facts.hasVerificationReferences || expectation.facts.isExcluded) continue;
        const runner = createRecordingCommandRunner({
          present: true,
          exitCode: expectation.facts.runnerExitCode,
        });
        const result = await runNodeCommand(
          { productDir: env.productDir, nodePath: nodeTreePath(expectation.nodeId) },
          {
            registry: testingRegistry,
            runnerDepsFor: () => runner,
            git,
            fs: stateFiles,
            files: env.files,
          },
        );
        runs.push({
          nodeId: expectation.nodeId,
          evidencePaths: expectation.evidencePaths,
          result,
          runnerCalls: runner.calls,
        });
      }
      return { resolveOutcome: outcomeResolver(), runs };
    };

    await callback({
      env,
      target,
      expectations,
      fixturePayloads: { spec: CLASSIFICATION_SPEC, test: CLASSIFICATION_TEST },
      recordedOutcomeResolver: outcomeResolver,
      recordOutcomeEvidence,
      commitProjection: async () => {
        const { resolveOutcome } = await recordOutcomeEvidence();
        await updateNodeStatus({ ...target, resolveOutcome });
        await product.commit([ROOT]);
        return resolveOutcome;
      },
      commitContradiction: async (node, outcome) => {
        await env.writeRaw(node.statusPath, serializeNodeStatus(createClaimedTestStatus(node.evidencePaths, outcome)));
        await product.commit([ROOT]);
      },
    });
  });
}

type MaterializedNodeSpec = {
  readonly dirName: string;
  readonly slug: string;
  readonly isExcluded: boolean;
  readonly evidenceReferences: readonly string[];
};

/**
 * Write each node's spec file and linked evidence files from the inert payloads, and
 * list every excluded node in `spx/EXCLUDE`; returns each node's product-relative
 * evidence paths in input order.
 */
async function materializeNodes(
  env: SpecTreeEnv,
  nodes: readonly MaterializedNodeSpec[],
): Promise<readonly { readonly evidencePaths: readonly string[] }[]> {
  const materialized: { readonly evidencePaths: readonly string[] }[] = [];
  for (const node of nodes) {
    await env.writeNode(nodeTreePath(node.dirName, `${node.slug}${SPEC_FILE_SUFFIX}`), CLASSIFICATION_SPEC);
    const evidencePaths = node.evidenceReferences.map((reference) => nodeTreePath(node.dirName, reference));
    for (const evidencePath of evidencePaths) {
      await env.writeNode(evidencePath, CLASSIFICATION_TEST);
    }
    materialized.push({ evidencePaths });
  }
  const excludedDirs = nodes.filter((node) => node.isExcluded).map((node) => node.dirName);
  if (excludedDirs.length > 0) {
    await env.writeRaw(
      nodeTreePath(SPEC_TREE_GRAMMAR.EXCLUSION_REGISTRY_FILENAME),
      `${excludedDirs.join(EXCLUDE_ENTRY_SEPARATOR)}${EXCLUDE_ENTRY_SEPARATOR}`,
    );
  }
  return materialized;
}

export type StatusWriterTreeNodeExpectation = {
  readonly nodeId: string;
  /** Product-relative paths of the node's linked evidence, as the fixture materializes them. */
  readonly evidencePaths: readonly string[];
  readonly statusPath: string;
};

export type StatusWriterTreeEnv = {
  readonly env: SpecTreeEnv;
  readonly target: StatusTarget;
  readonly expectations: readonly StatusWriterTreeNodeExpectation[];
  /**
   * A controlled node-outcome resolver answering each consulted evidence path with
   * the outcome the fixture generated for it and omitting the paths the fixture marks
   * covered-but-stale (combinatorial-cost exception: the production resolver needs a
   * recorded run per node and a staleness edit per stale reference to reach the same
   * answers).
   */
  readonly resolveOutcome: NodeOutcomeResolver;
};

/**
 * Materialize a generated status-writer tree into a product directory —
 * spec files, linked evidence, `spx/EXCLUDE` membership, and each node's committed
 * status claims. The directory is left outside any git repository, so a status update
 * over it applies no tracked-path scoping and every generated case varies only the
 * writer's own inputs.
 */
export async function withStatusWriterTree(
  fixture: StatusWriterTreeFixture,
  callback: (tree: StatusWriterTreeEnv) => Promise<void>,
  config: Config = MINIMAL_SPEC_TREE_CONFIG,
): Promise<void> {
  await withInMemoryStatusProduct(config, async (product) => {
    const { env } = product;
    const materialized = await materializeNodes(
      env,
      fixture.nodes.map((node) => ({
        dirName: node.dirName,
        slug: node.slug,
        isExcluded: node.isExcluded,
        evidenceReferences: node.references.map((reference) => reference.reference),
      })),
    );
    const resolverAnswers = new Map<string, NodeStatusEvidenceOutcome>();
    const expectations: StatusWriterTreeNodeExpectation[] = [];

    for (const [index, node] of fixture.nodes.entries()) {
      for (const reference of node.references) {
        if (reference.resolverOutcome !== undefined) {
          resolverAnswers.set(nodeTreePath(node.dirName, reference.reference), reference.resolverOutcome);
        }
      }
      const statusPath = nodeTreePath(node.dirName, NODE_STATUS_FILENAME);
      await writeCommittedClaims(env, statusPath, committedClaims(node));
      expectations.push({ nodeId: node.dirName, evidencePaths: materialized[index]?.evidencePaths ?? [], statusPath });
    }

    await callback({
      env,
      target: statusTargetOf(product),
      expectations,
      resolveOutcome: (_nodeId, evidencePaths) =>
        Promise.resolve(
          Object.fromEntries(
            evidencePaths.flatMap((evidencePath) => {
              const outcome = resolverAnswers.get(evidencePath);
              return outcome === undefined ? [] : [[evidencePath, outcome] as const];
            }),
          ),
        ),
    });
  });
}

/** The committed test claims of a status-writer-tree node, keyed by product-relative evidence path. */
function committedClaims(node: StatusWriterTreeNode): Readonly<Record<string, NodeStatusEvidenceOutcome>> {
  const claims: Record<string, NodeStatusEvidenceOutcome> = {};
  for (const reference of node.references) {
    if (reference.committedOutcome !== undefined) {
      claims[nodeTreePath(node.dirName, reference.reference)] = reference.committedOutcome;
    }
  }
  if (node.unlinkedClaim !== undefined) {
    claims[nodeTreePath(node.dirName, node.unlinkedClaim.reference)] = node.unlinkedClaim.outcome;
  }
  return claims;
}

/** Write `claims` as the node's committed status file, or nothing when the node carries no claim. */
async function writeCommittedClaims(
  env: SpecTreeEnv,
  statusPath: string,
  claims: Readonly<Record<string, NodeStatusEvidenceOutcome>>,
): Promise<void> {
  if (Object.keys(claims).length === 0) return;
  await env.writeRaw(
    statusPath,
    serializeNodeStatus(
      createNodeStatusFile({
        [NODE_STATUS_VERIFICATION_MECHANISM.TEST]: createNodeStatusMechanismRecord(claims),
      }),
    ),
  );
}

/** Write a `.product` spec at the spec-tree root under `name`, from the inert spec payload. */
export async function writeProductSpec(env: SpecTreeEnv, name: string): Promise<void> {
  await env.writeNode(nodeTreePath(`${name}${SPEC_TREE_GRAMMAR.PRODUCT_SUFFIX}`), CLASSIFICATION_SPEC);
}

/** A spec-tree path under the root directory, composed with the spec-tree path grammar. */
function nodeTreePath(...segments: readonly string[]): string {
  return [ROOT, ...segments].join(PATH_SEPARATOR);
}

/** One call the status update made to its injected node-outcome resolver. */
export type NodeOutcomeConsultation = {
  readonly nodeId: string;
  readonly evidencePaths: readonly string[];
};

/**
 * Wrap a node-outcome resolver in a recording collaborator: every consultation is
 * forwarded unchanged to `resolver` and appended to `consultations`, so a test can
 * observe which nodes and evidence paths the status update asked about.
 */
export function createConsultationRecordingResolver(resolver: NodeOutcomeResolver): {
  readonly resolveOutcome: NodeOutcomeResolver;
  readonly consultations: readonly NodeOutcomeConsultation[];
} {
  const consultations: NodeOutcomeConsultation[] = [];
  return {
    consultations,
    resolveOutcome: (nodeId, evidencePaths) => {
      consultations.push({ nodeId, evidencePaths: [...evidencePaths] });
      return resolver(nodeId, evidencePaths);
    },
  };
}

/**
 * Wrap an attributed-result resolver in a recording collaborator: every request is forwarded unchanged to
 * `resolver` and appended to `requests`, so a test can observe which audit rule slugs and evidence kinds the
 * status update asked for.
 */
export function createAttributedRequestRecorder(resolver: NodeAttributedResultResolver): {
  readonly resolveAttributedResults: NodeAttributedResultResolver;
  readonly requests: readonly NodeAttributedRequest[];
} {
  const requests: NodeAttributedRequest[] = [];
  return {
    requests,
    resolveAttributedResults: (nodeId, request) => {
      requests.push({ auditRuleSlugs: [...request.auditRuleSlugs], evidenceKinds: [...request.evidenceKinds] });
      return resolver(nodeId, request);
    },
  };
}

/**
 * Every spec-tree path git reports as changed against the last commit — staged,
 * unstaged, or untracked, under any status code, and both paths of a rename or copy —
 * read untrimmed through the product's git runner and the production working-tree status command in
 * git's NUL-terminated form.
 */
export async function readSpecTreeWorkingChanges(target: StatusTarget): Promise<readonly string[]> {
  const result = await target.gitDependencies.execa(
    GIT_ROOT_COMMAND.EXECUTABLE,
    [...GIT_STATUS_PORCELAIN_ARGS, GIT_NULL_DELIMITED_FLAG],
    { cwd: target.productDir, stripFinalNewline: false },
  );
  const records = result.stdout.split(GIT_NULL_RECORD_SEPARATOR).values();
  const changedPaths: string[] = [];
  for (const record of records) {
    if (record.length === 0) continue;
    changedPaths.push(record.slice(GIT_PORCELAIN_STATUS_PREFIX_LENGTH));
    const statusCode = record.slice(0, GIT_PORCELAIN_STATUS_PREFIX_LENGTH - 1);
    if (![...statusCode].some((code) => GIT_PORCELAIN_SOURCE_PATH_CODES.has(code))) continue;
    const sourcePath = records.next();
    if (sourcePath.done !== true) changedPaths.push(sourcePath.value);
  }
  const specTreePrefix = `${ROOT}${PATH_SEPARATOR}`;
  return changedPaths.filter((path) => path.startsWith(specTreePrefix));
}

/** Every `spx.status.json` under the spec tree of the product, as product-relative paths. */
export async function listNodeStatusFiles({ productDir, files }: ProductFiles): Promise<readonly string[]> {
  const paths = await listFilePaths(files, join(productDir, ROOT));
  return paths
    .filter((path) => posix.basename(path) === NODE_STATUS_FILENAME)
    .map((path) => posix.relative(productDir, path));
}

/** The text of every `spx.status.json` under the spec tree of the product, keyed by product-relative path. */
export async function readNodeStatusFiles(product: ProductFiles): Promise<Readonly<Record<string, string>>> {
  const paths = await listNodeStatusFiles(product);
  return Object.fromEntries(
    await Promise.all(
      paths.map(async (path) => [path, await product.files.readText(join(product.productDir, path))] as const),
    ),
  );
}

/** The version-1 claim co-located in `nodeDir`, or nothing when the node has no status file; a claim of another shape rejects. */
export function readVersion1NodeStatus(nodeDir: string, files: FileTree): NodeStatusFile | undefined {
  const read = readNodeStatus(nodeDir, files);
  if (read === undefined) return undefined;
  if (read.shape !== NODE_STATUS_CLAIM_SHAPE.VERSION_1) {
    throw new Error(`Expected a ${NODE_STATUS_CLAIM_SHAPE.VERSION_1} claim in ${nodeDir}, read ${read.shape}`);
  }
  return read.claim;
}

/**
 * A configuration declaring `version` as the product's methodology version, beside the minimal spec-tree kinds.
 * The materialized trees are authored in the 3.x grammar, so a version of the current claim shape declares the
 * 3.x line the tree is authored in as its migration source, and the read selects the grammar of both.
 */
export function methodologyDeclaringConfig(version: string): Config {
  const migratingFrom = claimShapeOfMethodologyVersion(version) === NODE_STATUS_CLAIM_SHAPE.CURRENT
    ? { migratingFrom: sampleGeneratedValue(arbitraryFixtureAuthoredLine()) }
    : {};
  return {
    ...MINIMAL_SPEC_TREE_CONFIG,
    [METHODOLOGY_SECTION]: { source: DEFAULT_METHODOLOGY_SOURCE, version, ...migratingFrom },
  };
}

/** A configuration declaring a methodology version of the current claim shape, drawn from the node-status generator. */
export function currentMethodologyConfig(): Config {
  return methodologyDeclaringConfig(
    sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.methodologyVersion(NODE_STATUS_CLAIM_SHAPE.CURRENT)),
  );
}

/** The actor and run a recorded agent result carries, naming `actorId` as the agent and `run` as its run. */
export function nodeStatusAttribution(actorId: string, run: string) {
  return {
    [NODE_STATUS_CLAIM_FIELD.ACTOR]: {
      [NODE_STATUS_CLAIM_FIELD.ACTOR_KIND]: NODE_STATUS_ACTOR_KIND.AGENT,
      id: actorId,
    },
    [NODE_STATUS_CLAIM_FIELD.RUN]: run,
  };
}

const TAGGED_AUDIT_SLUGS = ["rule-one", "rule-two"] as const;
const AUDIT_ROW_SLUGS = ["no-implicit-removal", "real-storage-in-tests"] as const;

/** A spec a pinned node holds. */
export interface PinnedSpecFixture {
  /** What sets the spec apart, for a test's messages. */
  readonly name: string;
  readonly text: string;
  /** The slugs of the audit rules the spec declares, in document order: its audit tags' slugs and its Audit rows' slugs. */
  readonly auditSlugs: readonly string[];
}

/** The inert linked specs a pinned node repository materializes; each names what its spec declares and links. */
export const PINNED_SPEC_FIXTURE = {
  /** No malleability front matter, two linked tests, and two audit rules. */
  DEFAULT: { name: "default", text: LINKED_SPEC, auditSlugs: TAGGED_AUDIT_SLUGS },
  /** The default spec's links, declaring the `spec` malleability. */
  SPEC_MALLEABLE: { name: "spec-malleable", text: SPEC_MALLEABLE_SPEC, auditSlugs: TAGGED_AUDIT_SLUGS },
  /** The default spec's links, declaring the `verification` malleability. */
  VERIFICATION_MALLEABLE: {
    name: "verification-malleable",
    text: VERIFICATION_MALLEABLE_SPEC,
    auditSlugs: TAGGED_AUDIT_SLUGS,
  },
  /** The default spec's links plus a linked eval. */
  EVAL_LINKED: { name: "eval-linked", text: EVAL_LINKED_SPEC, auditSlugs: TAGGED_AUDIT_SLUGS },
  /** One linked test, eval, and probe, and one audit rule. */
  ALL_EVIDENCE: { name: "all-evidence", text: ALL_EVIDENCE_SPEC, auditSlugs: [TAGGED_AUDIT_SLUGS[0]] },
  /** One linked test and two 4.0 Audit rows under an `### Audit` heading. */
  AUDIT_ROWS: { name: "audit-rows", text: AUDIT_ROWS_SPEC, auditSlugs: AUDIT_ROW_SLUGS },
  /** The 4.0 Audit-row spec with its Audit group heading at level 2. */
  AUDIT_ROWS_LEVEL_TWO: { name: "audit-rows-level-two", text: AUDIT_ROWS_LEVEL_TWO_SPEC, auditSlugs: AUDIT_ROW_SLUGS },
} as const satisfies Readonly<Record<string, PinnedSpecFixture>>;

/** The inert specs a pinned node repository materializes that link no test, eval, or probe; each names what it declares. */
export const UNLINKED_SPEC_FIXTURE = {
  /** Two 4.0 Audit rows and no other Assertion, declaring no malleability. */
  AUDIT_ONLY: { name: "audit-only", text: AUDIT_ONLY_SPEC, auditSlugs: AUDIT_ROW_SLUGS },
  /** The Audit-only spec, declaring the `verification` malleability. */
  AUDIT_ONLY_VERIFICATION_MALLEABLE: {
    name: "audit-only-verification-malleable",
    text: AUDIT_ONLY_VERIFICATION_MALLEABLE_SPEC,
    auditSlugs: AUDIT_ROW_SLUGS,
  },
  /** The Audit-only spec's two Audit rows plus one plain Test Scenario row that links no test, declaring no malleability. */
  PLAIN_TEST_AND_AUDIT: { name: "plain-test-and-audit", text: PLAIN_TEST_AND_AUDIT_SPEC, auditSlugs: AUDIT_ROW_SLUGS },
  /** The plain-Test-and-Audit spec, declaring the `verification` malleability. */
  PLAIN_TEST_AND_AUDIT_VERIFICATION_MALLEABLE: {
    name: "plain-test-and-audit-verification-malleable",
    text: PLAIN_TEST_AND_AUDIT_VERIFICATION_MALLEABLE_SPEC,
    auditSlugs: AUDIT_ROW_SLUGS,
  },
  /** The Audit-only spec's two Audit rows plus one assertion line whose audit tag names no rule slug. */
  PLAIN_AUDIT_TAG: {
    name: "plain-audit-tag",
    text: AUDIT_ROWS_AND_PLAIN_AUDIT_TAG_SPEC,
    auditSlugs: AUDIT_ROW_SLUGS,
  },
  /** The Audit-only spec's two Audit rows plus one assertion line that carries no evidence tag. */
  UNTAGGED_ASSERTION: {
    name: "untagged-assertion",
    text: AUDIT_ROWS_AND_UNTAGGED_ASSERTION_SPEC,
    auditSlugs: AUDIT_ROW_SLUGS,
  },
  /** The Audit-only spec's two Audit rows plus one row of a second Audit group that opens with no slug. */
  UNSLUGGED_AUDIT_ROW: {
    name: "unslugged-audit-row",
    text: AUDIT_ROWS_AND_UNSLUGGED_AUDIT_ROW_SPEC,
    auditSlugs: AUDIT_ROW_SLUGS,
  },
} as const satisfies Readonly<Record<string, PinnedSpecFixture>>;

const SPEC_LINK_PATTERN = new RegExp(
  String
    .raw`\[(${SPEC_TREE_EVIDENCE_LINK_TEXT.TEST}|${SPEC_TREE_EVIDENCE_LINK_TEXT.EVAL}|${SPEC_TREE_EVIDENCE_LINK_TEXT.PROBE})\]\(([^)\s]+)\)`,
  "g",
);
const SPEC_LINK_TEXT_GROUP = 1;
const SPEC_LINK_TARGET_GROUP = 2;
const SPEC_MALLEABILITY_PATTERN = new RegExp(String.raw`^${SPEC_CONTEXT_SELECTED_METADATA_KEY}:\s*(\S+)\s*$`, "m");
const SPEC_MALLEABILITY_GROUP = 1;
const SUBJECT_APPENDIX = "\n// edited\n";
const SPEC_APPENDIX = "\nAn added sentence.\n";
const REPOSITORY_ROOT_PATHS = ["."] as const;
const UNRELATED_FILE_PATH = "unrelated.txt";
const VARIANT_SUBJECT_DIRECTORY = "src";
/** An index above every index the variant generator draws, so the untracked variant is none of the recorded ones. */
const UNTRACKED_VARIANT_PREFIX = `100${SPEC_TREE_GRAMMAR.ORDER.SEPARATOR}`;

/** A committed single-node repository whose results can be pinned to its spec, tests, and source subjects. */
export type PinnedNodeRepository = {
  readonly env: SpecTreeEnv;
  readonly target: StatusTarget;
  /** The store the repository's runs record in. */
  readonly stateFiles: StateStoreFileSystem;
  readonly nodeId: string;
  readonly nodePath: string;
  readonly specPath: string;
  /** Product-relative paths of the tests the spec links. */
  readonly testPaths: readonly string[];
  /** Product-relative paths of the evals the spec links. */
  readonly evalPaths: readonly string[];
  /** Product-relative paths of the probes the spec links. */
  readonly probePaths: readonly string[];
  /** The kinds of audited evidence the spec links, by link text, in ascending order; a probe is attested, never audited. */
  readonly evidenceKinds: readonly string[];
  /** The malleability the spec's front matter declares; the implementation layer when it declares none. */
  readonly declaredMalleability: NodeStatusMalleability;
  /** The claim key of each test in `testPaths`, in the same order: its path relative to the node directory. */
  readonly testKeys: readonly string[];
  /** The claim key of a product-relative test path under this node. */
  testKey(path: string): string;
  /** The agent attribution a recorded result of this node carries. */
  readonly attribution: ReturnType<typeof nodeStatusAttribution>;
  readonly subjectPaths: readonly string[];
  /** The commit every pin of this repository names. */
  readonly commit: string;
  readonly git: GitDependencies;
  /** The audit rule slugs the spec fixture declares through its tags and its 4.0 Audit rows, as literal fixture data. */
  readonly auditRuleSlugs: readonly string[];
  /** A pin-change reader that has compared no commit with the checkout yet. */
  readonly pinChanges: PinChangeReader;
  /** A passed entry pinned to the repository's commit over `read`. */
  passedEntry(read: readonly string[]): NodeStatusClaimEntry;
  /** The test results of a claim recording the node's first test passed, pinned over the spec, that test, and subject `subjectIndex`. */
  passedTestClaim(subjectIndex: number): NodeStatusClaimVerification;
  /** A resolver answering every consulted evidence path as passed. */
  readonly passingOutcomes: NodeOutcomeResolver;
  /** A resolver answering every requested audit rule slug and evidence kind as passed, each reading `read`. */
  passedAttributedResults(read: readonly string[]): NodeAttributedResultResolver;
  /** A resolver answering every requested probe path as passed with a verified `driveMode: spx` composite pin. */
  passedProbeResults(read: readonly string[]): NodeProbeResultResolver;
  /** A resolver answering each audit rule slug of `audit` with its verdict, reading `read`, and no other result. */
  attributedResultsFor(
    audit: Readonly<Record<string, NodeStatusEvidenceOutcome>>,
    read: readonly string[],
  ): NodeAttributedResultResolver;
  /** The resolvers of the recorded runs `runs` report, each result carrying this repository's attribution. */
  resolversOfRecordedRuns(runs: RecordedRunSets): {
    readonly resolveOutcome: NodeOutcomeResolver;
    readonly resolveReadPaths: NodeReadPathResolver;
    readonly resolveAttributedResults: NodeAttributedResultResolver;
  };
  /** Record the node's first test as passed in a committed claim, the state of which is `passing`. */
  recordPassingClaim(): Promise<void>;
  /** Write a version-1 claim of the node's first test into a sibling node directory, and return that directory. */
  writeVersionOneSiblingClaim(): Promise<string>;
  /** The node's lifecycle state as `spx spec status` reads it from the committed claim and Git history. */
  readState(): Promise<string | undefined>;
  /**
   * The node's lifecycle state after its claim recorded `passing`, and then one subject and the decision record at
   * `placement` changed together in a later commit.
   */
  stateAfterDecisionEdit(placement: DecisionPlacement): Promise<string | undefined>;
  /** Write `verification` as the node's 4.0 claim, recording `state`. */
  writeClaim(verification: NodeStatusClaimVerification, state?: SpecTreeNodeState): Promise<void>;
  /** Commit every change in the repository and return the new head. */
  commitAll(): Promise<string>;
  /** Commit a file no node reads and return the new head. */
  commitUnrelatedFile(): Promise<string>;
  editSubject(index: number): Promise<void>;
  /** Rewrite each spec link to its tree-absolute spelling, keeping every label and target. */
  rewriteSpecLinksTreeAbsolute(): Promise<void>;
  /** Add a sentence to the spec. */
  editSpecText(): Promise<void>;
  /** The product-relative path of the decision record committed at `placement` with the repository. */
  decisionPath(placement: DecisionPlacement): string;
  /** Add a sentence to the decision record at `placement`. */
  editDecision(placement: DecisionPlacement): Promise<void>;
};

/**
 * Materialize and commit a node with a spec linking two tests and tagging two audit rules, the tests, and the
 * source subjects of `fixture`, in a product under the methodology `config` declares.
 */
export async function withPinnedNodeRepository(
  fixture: PinnedNodeFixture,
  config: Config,
  callback: (repository: PinnedNodeRepository) => Promise<void>,
  specFixture: PinnedSpecFixture = PINNED_SPEC_FIXTURE.DEFAULT,
  withProduct: StatusProductProvider = withInMemoryStatusProduct,
): Promise<void> {
  await withProduct(config, async (product) => {
    const { env, git } = product;
    const target = statusTargetOf(product);
    const specContent = specFixture.text;
    const testContent = CLASSIFICATION_TEST;
    const ancestorSegments = fixture.ancestor === undefined ? [] : [fixture.ancestor.dirName];
    const nodePath = nodeTreePath(...ancestorSegments, fixture.dirName);
    const specPath = `${nodePath}${PATH_SEPARATOR}${fixture.slug}${SPEC_FILE_SUFFIX}`;
    const links = [...specContent.matchAll(SPEC_LINK_PATTERN)].flatMap((match) => {
      const text = match.at(SPEC_LINK_TEXT_GROUP);
      const target = match.at(SPEC_LINK_TARGET_GROUP);
      return text === undefined || target === undefined
        ? []
        : [{ text, path: `${nodePath}${PATH_SEPARATOR}${target}` }];
    });
    const pathsLinkedAs = (text: string) => links.filter((link) => link.text === text).map((link) => link.path);
    const testPaths = pathsLinkedAs(SPEC_TREE_EVIDENCE_LINK_TEXT.TEST);
    const evalPaths = pathsLinkedAs(SPEC_TREE_EVIDENCE_LINK_TEXT.EVAL);
    const probePaths = pathsLinkedAs(SPEC_TREE_EVIDENCE_LINK_TEXT.PROBE);
    const declaredMalleability = (SPEC_MALLEABILITY_PATTERN.exec(specContent)?.at(SPEC_MALLEABILITY_GROUP)
      ?? NODE_STATUS_DEFAULT_MALLEABILITY) as NodeStatusMalleability;
    if (fixture.ancestor !== undefined) {
      await env.writeNode(
        nodeTreePath(fixture.ancestor.dirName, `${fixture.ancestor.slug}${SPEC_FILE_SUFFIX}`),
        specContent,
      );
    }
    await env.writeNode(specPath, specContent);
    for (const linkedPath of [...testPaths, ...evalPaths, ...probePaths]) await env.writeNode(linkedPath, testContent);
    for (const subjectPath of fixture.subjectPaths) await env.writeRaw(subjectPath, testContent);
    const nodeOrder = Number(fixture.dirName.split(SPEC_TREE_GRAMMAR.ORDER.SEPARATOR).at(0));
    const decisionPaths = decisionPathsAround(fixture, nodeOrder);
    for (const decisionPath of Object.values(decisionPaths)) await env.writeNode(decisionPath, specContent);
    const commit = await product.commit(REPOSITORY_ROOT_PATHS);

    const nodeId = [...ancestorSegments, fixture.dirName].join(PATH_SEPARATOR);
    const attribution = nodeStatusAttribution(fixture.slug, fixture.dirName);
    const testKeys = testPaths.map((path) => posix.relative(nodePath, path));
    const passedEntry = (read: readonly string[]): NodeStatusClaimEntry => ({
      [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
      [NODE_STATUS_CLAIM_FIELD.COMMIT]: commit,
      [NODE_STATUS_CLAIM_FIELD.READ]: read,
    });
    const answeredBy = (
      verdicts: Readonly<Record<string, NodeStatusEvidenceOutcome>>,
      read: readonly string[],
    ) =>
      Object.fromEntries(
        Object.entries(verdicts).map(([key, verdict]) => [key, { verdict, read, ...attribution }] as const),
      );
    const attributedFrom = (recorded: Readonly<Record<string, RecordedRun | undefined>>) =>
      Object.fromEntries(
        Object.entries(recorded).flatMap(([key, run]) =>
          run === undefined ? [] : [[key, { ...run, ...attribution }] as const]
        ),
      );
    const passedFor = (keys: readonly string[]) =>
      Object.fromEntries(keys.map((key) => [key, NODE_STATUS_EVIDENCE_OUTCOME.PASSED] as const));
    const commitAll = (): Promise<string> => product.commit(REPOSITORY_ROOT_PATHS);
    const editSubject = async (index: number): Promise<void> => {
      const path = fixture.subjectPaths.at(index);
      if (path === undefined) throw new Error(`No subject at index ${index}`);
      await env.writeRaw(path, `${testContent}${SUBJECT_APPENDIX}`);
    };
    const passedTestClaim = (subjectIndex: number): NodeStatusClaimVerification => ({
      [NODE_STATUS_CLAIM_SECTION.TEST]: {
        [testKeys[0] ?? ""]: passedEntry([specPath, testPaths[0] ?? "", fixture.subjectPaths[subjectIndex] ?? ""]),
      },
    });
    const readState = async (): Promise<string | undefined> => {
      const snapshot = await readSpecTree({
        source: env.treeSource(),
        evidence: await createNodeStatusProvider(env.productDir, target),
      });
      return snapshot.allNodes.find((node) => node.id === nodeId)?.state;
    };
    const recordPassingClaim = async (): Promise<void> => {
      await writeClaim(env, nodePath, passedTestClaim(fixture.editedSubject), SPEC_TREE_NODE_STATE.PASSING);
      await commitAll();
    };
    const editDecision = (placement: DecisionPlacement): Promise<void> =>
      env.writeNode(decisionPathAt(decisionPaths, placement), `${specContent}${SPEC_APPENDIX}`);

    await callback({
      env,
      target,
      stateFiles: product.stateFiles,
      nodeId,
      nodePath,
      specPath,
      testPaths,
      evalPaths,
      probePaths,
      evidenceKinds: [
        ...new Set(links.map((link) => link.text).filter((text) => text !== SPEC_TREE_EVIDENCE_LINK_TEXT.PROBE)),
      ]
        .sort(compareAsciiStrings),
      declaredMalleability,
      testKeys,
      testKey: (path) => posix.relative(nodePath, path),
      attribution,
      subjectPaths: fixture.subjectPaths,
      commit,
      git,
      auditRuleSlugs: specFixture.auditSlugs,
      get pinChanges() {
        return createPinChangeReader({ productDir: env.productDir, git, files: env.files });
      },
      passedEntry,
      passedTestClaim,
      passingOutcomes: (_nodeId, evidencePaths) => Promise.resolve(passedFor(evidencePaths)),
      passedAttributedResults: (read) => (_nodeId, request) =>
        Promise.resolve({
          audit: answeredBy(passedFor(request.auditRuleSlugs), read),
          evidence: answeredBy(passedFor(request.evidenceKinds), read),
        }),
      passedProbeResults: (read) => (_nodeId, paths) => {
        const compositePin = sampleGeneratedValue(arbitraryProbeCompositePin({ commitSha: commit }));
        return Promise.resolve(
          Object.fromEntries(
            paths.map((path) => [
              path,
              {
                verdict: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
                driveMode: PROBE_DRIVE_MODE.SPX,
                manifestVerified: true,
                compositePin,
                read,
                ...attribution,
              },
            ]),
          ),
        );
      },
      attributedResultsFor: (audit, read) => () => Promise.resolve({ audit: answeredBy(audit, read) }),
      resolversOfRecordedRuns: (runs) => ({
        resolveOutcome: (_nodeId, evidencePaths) =>
          Promise.resolve(
            Object.fromEntries(
              evidencePaths.map((path) => [path, runs.tests[path]?.verdict ?? NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN]),
            ),
          ),
        resolveReadPaths: (_nodeId, evidencePath) => Promise.resolve(runs.tests[evidencePath]?.read),
        resolveAttributedResults: () =>
          Promise.resolve({ audit: attributedFrom(runs.audit), evidence: attributedFrom(runs.evidence) }),
      }),
      writeClaim: (verification, state) => writeClaim(env, nodePath, verification, state),
      recordPassingClaim,
      writeVersionOneSiblingClaim: async () => {
        const statusPath = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.untrackedNodeStatusPath([nodeId]));
        await env.writeRaw(
          statusPath,
          serializeNodeStatus(createClaimedTestStatus([testPaths[0] ?? ""], NODE_STATUS_EVIDENCE_OUTCOME.PASSED)),
        );
        return dirname(statusPath);
      },
      readState,
      stateAfterDecisionEdit: async (placement) => {
        await recordPassingClaim();
        await editSubject(fixture.editedSubject);
        await editDecision(placement);
        await commitAll();
        return readState();
      },
      commitAll,
      commitUnrelatedFile: async () => {
        await env.writeRaw(UNRELATED_FILE_PATH, testContent);
        return commitAll();
      },
      editSubject,
      rewriteSpecLinksTreeAbsolute: () =>
        env.writeNode(
          specPath,
          specContent.replaceAll(
            `](${EVIDENCE_DIRECTORY}${PATH_SEPARATOR}`,
            `](${nodePath}${PATH_SEPARATOR}${EVIDENCE_DIRECTORY}${PATH_SEPARATOR}`,
          ),
        ),
      editSpecText: () => env.writeNode(specPath, `${specContent}${SPEC_APPENDIX}`),
      decisionPath: (placement) => decisionPathAt(decisionPaths, placement),
      editDecision,
    });
  });
}

/**
 * Materialize a pinned node repository, commit a claim recording its first test passed over the spec, that test,
 * and the subject an edit changes, apply the checkout's edit, and hand the repository to the callback.
 */
export async function withPinCurrencyCheckout(
  checkout: PinCurrencyCheckout,
  callback: (repository: PinnedNodeRepository) => Promise<void>,
  withProduct?: StatusProductProvider,
): Promise<void> {
  const { node, edit } = checkout;
  await withPinnedNodeRepository(
    node,
    currentMethodologyConfig(),
    async (repository) => {
      await repository.writeClaim({
        [NODE_STATUS_CLAIM_SECTION.TEST]: {
          [repository.testKeys[0] ?? ""]: repository.passedEntry([
            repository.specPath,
            repository.testPaths[0] ?? "",
            repository.subjectPaths[node.editedSubject] ?? "",
          ]),
        },
      });
      await repository.commitAll();
      if (edit === PIN_CHECKOUT_EDIT.READ_SUBJECT) await repository.editSubject(node.editedSubject);
      if (edit === PIN_CHECKOUT_EDIT.SPEC) await repository.editSpecText();
      await callback(repository);
    },
    undefined,
    withProduct,
  );
}

/**
 * The lifecycle state a freshly committed pinned node reads as after its claim recorded `passing` and a later
 * commit changed one of its subjects together with the decision record at `placement`, under a current-shape
 * methodology; the observation only, with no verdict.
 */
export async function observeStateAfterDecisionEdit(
  fixture: PinnedNodeFixture,
  placement: DecisionPlacement,
): Promise<string | undefined> {
  let state: string | undefined;
  await withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
    state = await repository.stateAfterDecisionEdit(placement);
  });
  return state;
}

const DECISION_ORDER_BELOW_NODE = 1;
const DECISION_ORDER_ABOVE_NODE = 100;
const DECISION_FILE_SLUG = "decision";
const UNRELATED_NODE_DIRECTORY_PREFIX = "unrelated-";

function decisionPathsAround(
  fixture: PinnedNodeFixture,
  nodeOrder: number,
): Readonly<Partial<Record<DecisionPlacement, string>>> {
  const decisionFile = (order: number) =>
    `${order}${SPEC_TREE_GRAMMAR.ORDER.SEPARATOR}${DECISION_FILE_SLUG}${KIND_REGISTRY.adr.suffix}`;
  const { ancestor } = fixture;
  const rootOrder = ancestor === undefined
    ? nodeOrder
    : Number(ancestor.dirName.split(SPEC_TREE_GRAMMAR.ORDER.SEPARATOR).at(0));
  const own = {
    [DECISION_PLACEMENT.OWN_DIRECTORY]: nodeTreePath(
      ...(ancestor === undefined ? [] : [ancestor.dirName]),
      fixture.dirName,
      decisionFile(nodeOrder),
    ),
    [DECISION_PLACEMENT.ROOT_LOWER_INDEX]: nodeTreePath(decisionFile(DECISION_ORDER_BELOW_NODE)),
    [DECISION_PLACEMENT.ROOT_SAME_INDEX]: nodeTreePath(decisionFile(rootOrder)),
    [DECISION_PLACEMENT.ROOT_HIGHER_INDEX]: nodeTreePath(decisionFile(DECISION_ORDER_ABOVE_NODE)),
    [DECISION_PLACEMENT.UNRELATED_NODE]: nodeTreePath(
      `${UNRELATED_NODE_DIRECTORY_PREFIX}${ancestor?.dirName ?? fixture.dirName}`,
      decisionFile(nodeOrder),
    ),
  };
  if (ancestor === undefined) return own;
  return {
    ...own,
    [ANCESTOR_DECISION_PLACEMENT.ANCESTOR_LOWER_INDEX]: nodeTreePath(
      ancestor.dirName,
      decisionFile(DECISION_ORDER_BELOW_NODE),
    ),
    [ANCESTOR_DECISION_PLACEMENT.ANCESTOR_SAME_INDEX]: nodeTreePath(ancestor.dirName, decisionFile(nodeOrder)),
    [ANCESTOR_DECISION_PLACEMENT.ANCESTOR_HIGHER_INDEX]: nodeTreePath(
      ancestor.dirName,
      decisionFile(DECISION_ORDER_ABOVE_NODE),
    ),
  };
}

function decisionPathAt(
  paths: Readonly<Partial<Record<DecisionPlacement, string>>>,
  placement: DecisionPlacement,
): string {
  const path = paths[placement];
  if (path === undefined) throw new Error(`The node has no decision placed at ${placement}`);
  return path;
}

async function writeClaim(
  env: SpecTreeEnv,
  nodePath: string,
  verification: NodeStatusClaimVerification,
  state: SpecTreeNodeState = SPEC_TREE_NODE_STATE.SPECIFIED,
): Promise<void> {
  await env.writeRaw(
    `${nodePath}${PATH_SEPARATOR}${NODE_STATUS_FILENAME}`,
    serializeNodeStatusClaim({
      [NODE_STATUS_CLAIM_FIELD.STATE]: state,
      [NODE_STATUS_CLAIM_FIELD.MALLEABILITY]: NODE_STATUS_MALLEABILITY.IMPLEMENTATION,
      [NODE_STATUS_CLAIM_FIELD.VERIFICATION]: verification,
    }),
  );
}

/** A committed parent with variants whose committed claims record each variant's passed or failed result. */
export type VariantTreeEnv = {
  readonly env: SpecTreeEnv;
  readonly parentId: string;
  readonly variants: readonly { readonly nodeId: string; readonly passes: boolean }[];
  readonly target: StatusTarget;
  /**
   * Write the parent's claim through `updateNodeStatus`, then commit-pin to each variant's directory a claim whose
   * test and evidence results, or whose audit results in an Audit-only tree, are passed when the variant passes;
   * otherwise its test and evidence results, or its last audit result, are failed. Each result reads the variant's
   * spec, its test when it links one, and its source subject. The variants' claims are written after the update,
   * which rewrites the status file of every node.
   */
  recordClaims(): Promise<void>;
  /** The lifecycle states `spx spec status` reads for the parent and for each variant, in the order of `variants`. */
  readStates(): Promise<{
    readonly parent: SpecTreeNodeState | undefined;
    readonly variants: readonly (SpecTreeNodeState | undefined)[];
  }>;
  /** Remove the claim of the node. */
  removeClaim(nodeId: string): Promise<void>;
  /** Replace the claim of the node by a version-1 claim whose one test reference is passed. */
  writeVersionOneClaim(nodeId: string): Promise<void>;
  /** Write a test file into the node's directory that its spec does not link. */
  writeUnlinkedTest(nodeId: string): Promise<void>;
  /** Write a spec into a variant directory beside the recorded variants that git does not track. */
  writeUntrackedVariant(): Promise<void>;
};

function leadingGrammarToken(tokens: readonly string[]): string {
  const token = tokens.at(0);
  if (token === undefined) throw new Error("The spec-tree evidence grammar declares no tokens");
  return token;
}

export async function withVariantTree(
  fixture: VariantParentFixture,
  config: Config,
  callback: (tree: VariantTreeEnv) => Promise<void>,
  auditOnlySpec?: PinnedSpecFixture,
): Promise<void> {
  await withInMemoryStatusProduct(config, async (product) => {
    const { env } = product;
    const target = statusTargetOf(product);
    const pathOf = (nodeId: string, ...segments: readonly string[]) =>
      nodeTreePath(...nodeId.split(PATH_SEPARATOR), ...segments);
    const testKeyOf = (slug: string) =>
      [
        SPEC_TREE_EVIDENCE_FILE.DIRECTORY_NAME,
        [
          slug,
          leadingGrammarToken(SPEC_TREE_EVIDENCE_FILE.MODES),
          leadingGrammarToken(SPEC_TREE_EVIDENCE_FILE.LEVELS),
          ...SPEC_TREE_EVIDENCE_FILE.TAILS.TYPESCRIPT,
        ].join(SPEC_TREE_EVIDENCE_FILE.SEGMENT_SEPARATOR),
      ].join(PATH_SEPARATOR);
    const parentPath = nodeTreePath(fixture.parentDirName);
    const specText = auditOnlySpec?.text ?? CLASSIFICATION_SPEC;
    await env.writeNode(`${parentPath}${PATH_SEPARATOR}${fixture.parentSlug}${SPEC_FILE_SUFFIX}`, specText);
    const variants = fixture.variants.map((variant) => {
      const nodePath = `${parentPath}${PATH_SEPARATOR}${variant.dirName}`;
      return {
        ...variant,
        nodeId: `${fixture.parentDirName}${PATH_SEPARATOR}${variant.dirName}`,
        nodePath,
        specPath: `${nodePath}${PATH_SEPARATOR}${variant.slug}${SPEC_FILE_SUFFIX}`,
        testPath: `${nodePath}${PATH_SEPARATOR}${testKeyOf(variant.slug)}`,
        subjectPath: `${VARIANT_SUBJECT_DIRECTORY}${PATH_SEPARATOR}${variant.slug}.ts`,
      };
    });
    for (const variant of variants) {
      await env.writeNode(variant.specPath, specText);
      if (auditOnlySpec === undefined) await env.writeNode(variant.testPath, CLASSIFICATION_TEST);
      await env.writeRaw(variant.subjectPath, CLASSIFICATION_TEST);
    }
    const commit = await product.commit(REPOSITORY_ROOT_PATHS);
    await callback({
      env,
      parentId: fixture.parentDirName,
      variants: variants.map((variant) => ({ nodeId: variant.nodeId, passes: variant.passes })),
      target,
      recordClaims: async () => {
        await updateNodeStatus({ ...target, resolveOutcome: () => Promise.resolve({}) });
        const attribution = nodeStatusAttribution(fixture.parentSlug, fixture.parentDirName);
        for (const variant of variants) {
          const entryOf = (passed: boolean): NodeStatusClaimEntry => ({
            [NODE_STATUS_CLAIM_FIELD.VERDICT]: passed
              ? NODE_STATUS_EVIDENCE_OUTCOME.PASSED
              : NODE_STATUS_EVIDENCE_OUTCOME.FAILED,
            [NODE_STATUS_CLAIM_FIELD.COMMIT]: commit,
            [NODE_STATUS_CLAIM_FIELD.READ]: [
              variant.specPath,
              ...(auditOnlySpec === undefined ? [variant.testPath] : []),
              variant.subjectPath,
            ].sort(compareAsciiStrings),
          });
          await writeClaim(
            env,
            variant.nodePath,
            auditOnlySpec === undefined
              ? {
                [NODE_STATUS_CLAIM_SECTION.TEST]: {
                  [posix.relative(variant.nodePath, variant.testPath)]: entryOf(variant.passes),
                },
                [NODE_STATUS_CLAIM_SECTION.EVIDENCE]: {
                  [NODE_STATUS_CLAIM_SECTION.TEST]: { ...entryOf(variant.passes), ...attribution },
                },
              }
              : {
                [NODE_STATUS_CLAIM_SECTION.AUDIT]: Object.fromEntries(
                  auditOnlySpec.auditSlugs.map((slug) => [
                    slug,
                    { ...entryOf(variant.passes || slug !== auditOnlySpec.auditSlugs.at(-1)), ...attribution },
                  ]),
                ),
              },
            variant.passes ? SPEC_TREE_NODE_STATE.PASSING : SPEC_TREE_NODE_STATE.SPECIFIED,
          );
        }
      },
      readStates: async () => {
        const snapshot = await readSpecTree({
          source: env.treeSource(),
          evidence: await createNodeStatusProvider(env.productDir, target),
        });
        const stateOf = (nodeId: string) => snapshot.allNodes.find((node) => node.id === nodeId)?.state;
        return { parent: stateOf(fixture.parentDirName), variants: variants.map(({ nodeId }) => stateOf(nodeId)) };
      },
      removeClaim: (nodeId) => env.files.removeFile(join(env.productDir, pathOf(nodeId, NODE_STATUS_FILENAME))),
      writeVersionOneClaim: (nodeId) =>
        env.writeRaw(
          pathOf(nodeId, NODE_STATUS_FILENAME),
          serializeNodeStatus(
            createClaimedTestStatus(
              [pathOf(nodeId, testKeyOf(fixture.parentSlug))],
              NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
            ),
          ),
        ),
      writeUnlinkedTest: (nodeId) => env.writeNode(pathOf(nodeId, testKeyOf(fixture.parentSlug)), CLASSIFICATION_TEST),
      writeUntrackedVariant: () =>
        env.writeNode(
          pathOf(
            fixture.parentDirName,
            `${UNTRACKED_VARIANT_PREFIX}${fixture.parentSlug}${KIND_REGISTRY.variant.suffix}`,
            `${fixture.parentSlug}${SPEC_FILE_SUFFIX}`,
          ),
          CLASSIFICATION_SPEC,
        ),
    });
  });
}

/**
 * The committed claim set of a comparison fixture: every node holds a passing 4.0 claim with entries in every
 * section, each passed and pinned to the fixture's first commit over its read paths. The probe, audit and evidence
 * entries carry the fixture's first actor and run, and the probe entries a composite pin.
 */
export function committedClaimSet(fixture: ClaimComparisonFixture): ReadonlyMap<string, NodeStatusClaim> {
  const [commit] = fixture.commits;
  const passed = (): NodeStatusClaimEntry => ({
    [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
    [NODE_STATUS_CLAIM_FIELD.COMMIT]: commit,
    [NODE_STATUS_CLAIM_FIELD.READ]: fixture.readPaths,
  });
  const attributed = (): NodeStatusClaimEntry => ({
    ...passed(),
    ...nodeStatusAttribution(fixture.actorIds[0], fixture.runs[0]),
  });
  const compositePin = sampleGeneratedValue(arbitraryProbeCompositePin({ commitSha: commit }));
  return new Map(
    fixture.nodeIds.map((nodeId): [string, NodeStatusClaim] => [nodeId, {
      [NODE_STATUS_CLAIM_FIELD.STATE]: SPEC_TREE_NODE_STATE.PASSING,
      [NODE_STATUS_CLAIM_FIELD.MALLEABILITY]: NODE_STATUS_DEFAULT_MALLEABILITY,
      [NODE_STATUS_CLAIM_FIELD.VERIFICATION]: {
        [NODE_STATUS_CLAIM_SECTION.TEST]: Object.fromEntries(fixture.testKeys.map((key) => [key, passed()])),
        [NODE_STATUS_CLAIM_SECTION.EVAL]: Object.fromEntries(fixture.testKeys.map((key) => [key, passed()])),
        [NODE_STATUS_CLAIM_SECTION.PROBE]: Object.fromEntries(
          fixture.testKeys.map((
            key,
          ) => [key, { ...attributed(), [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: compositePin }]),
        ),
        [NODE_STATUS_CLAIM_SECTION.AUDIT]: { [fixture.auditSlug]: attributed() },
        [NODE_STATUS_CLAIM_SECTION.EVIDENCE]: { [NODE_STATUS_CLAIM_SECTION.TEST]: attributed() },
      },
    }]),
  );
}

/** Where an entry of a claim set stands. */
export type ClaimEntryLocation = {
  readonly nodeId: string;
  readonly section: NodeStatusClaimSection;
  readonly key: string;
};

/** Every entry of the claim of `nodeId`, section by section. */
export function claimEntryLocations(
  claims: ReadonlyMap<string, NodeStatusClaim>,
  nodeId: string,
): readonly ClaimEntryLocation[] {
  const verification = claims.get(nodeId)?.[NODE_STATUS_CLAIM_FIELD.VERIFICATION] ?? {};
  return Object.values(NODE_STATUS_CLAIM_SECTION).flatMap((section) =>
    Object.keys(verification[section] ?? {}).map((key) => ({ nodeId, section, key }))
  );
}

/** A copy of `claims` in which the claim of `nodeId` records `state`. */
export function withClaimState(
  claims: ReadonlyMap<string, NodeStatusClaim>,
  nodeId: string,
  state: SpecTreeNodeState,
): ReadonlyMap<string, NodeStatusClaim> {
  return replaceClaim(claims, nodeId, (claim) => ({ ...claim, [NODE_STATUS_CLAIM_FIELD.STATE]: state }));
}

/** A copy of `claims` in which the entry of `nodeId` at `section` and `key` is replaced by `change` applied to it. */
export function withClaimEntry(
  claims: ReadonlyMap<string, NodeStatusClaim>,
  location: ClaimEntryLocation,
  change: (entry: NodeStatusClaimEntry) => NodeStatusClaimEntry,
): ReadonlyMap<string, NodeStatusClaim> {
  return replaceClaim(claims, location.nodeId, (claim) => {
    const verification = claim[NODE_STATUS_CLAIM_FIELD.VERIFICATION];
    const entries = verification[location.section] ?? {};
    const entry = entries[location.key];
    if (entry === undefined) throw new Error(`No ${location.section} entry ${location.key} in node ${location.nodeId}`);
    return {
      ...claim,
      [NODE_STATUS_CLAIM_FIELD.VERIFICATION]: {
        ...verification,
        [location.section]: { ...entries, [location.key]: change(entry) },
      },
    };
  });
}

/** A copy of `claims` in which the entry of `nodeId` at `section` and `key` is absent. */
export function withoutClaimEntry(
  claims: ReadonlyMap<string, NodeStatusClaim>,
  location: ClaimEntryLocation,
): ReadonlyMap<string, NodeStatusClaim> {
  return replaceClaim(claims, location.nodeId, (claim) => {
    const verification = claim[NODE_STATUS_CLAIM_FIELD.VERIFICATION];
    const entries = Object.entries(verification[location.section] ?? {}).filter(([key]) => key !== location.key);
    return {
      ...claim,
      [NODE_STATUS_CLAIM_FIELD.VERIFICATION]: { ...verification, [location.section]: Object.fromEntries(entries) },
    };
  });
}

/** A copy of `claims` without the claim of `nodeId`. */
export function withoutClaim(
  claims: ReadonlyMap<string, NodeStatusClaim>,
  nodeId: string,
): ReadonlyMap<string, NodeStatusClaim> {
  return new Map([...claims].filter(([id]) => id !== nodeId));
}

function replaceClaim(
  claims: ReadonlyMap<string, NodeStatusClaim>,
  nodeId: string,
  change: (claim: NodeStatusClaim) => NodeStatusClaim,
): ReadonlyMap<string, NodeStatusClaim> {
  const claim = claims.get(nodeId);
  if (claim === undefined) throw new Error(`No claim for node ${nodeId}`);
  return new Map([...claims, [nodeId, change(claim)]]);
}
