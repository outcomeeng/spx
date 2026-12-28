import { posix } from "node:path";

import {
  PROBE_DRIVE_MODE,
  type ProbeCompositePin,
  type ProbeDriveMode,
  sameOptionalProbeCompositePin,
} from "@/domains/verify/probe-manifest";
import { GIT_ROOT_COMMAND, type GitDependencies } from "@/lib/git/root";
import { SPEC_TREE_CONFIG, SPEC_TREE_GRAMMAR, SPEC_TREE_NODE_STATE } from "@/lib/spec-tree";
import { compareAsciiStrings } from "@/lib/state-store";

import {
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  NODE_STATUS_MALLEABILITY,
  type NodeStatusActor,
  type NodeStatusClaim,
  type NodeStatusClaimEntry,
  type NodeStatusClaimSection,
  type NodeStatusClaimVerification,
} from "./claim";
import { type ClaimHistoryReader, classifyNodeClaim, governingDeclarationPaths } from "./claim-state";
import { NODE_STATUS_EVIDENCE_OUTCOME, type NodeStatusEvidenceOutcome } from "./classify";
import { NODE_STATUS_CURRENCY, type PinChangeReader, resultCurrency } from "./currency";
import { withoutLockfile } from "./lockfile";
import { NODE_STATUS_FILENAME } from "./read";
import type { NodeSpecDeclaration } from "./spec-declaration";

const PATH_SEPARATOR = SPEC_TREE_GRAMMAR.PATH_SEPARATOR;
const ROOT_PREFIX = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}${PATH_SEPARATOR}`;
const GIT_REV_PARSE = "rev-parse";
const GIT_HEAD = "HEAD";
const GIT_SUCCESS = 0;
const NO_LOCKFILE_NAMES: readonly string[] = [];

/** Who produced a result and in which run. */
export interface NodeAttribution {
  readonly actor: NodeStatusActor;
  readonly run: string;
}

/** A result an Agentic or Attested run produced, with the paths it read. */
export interface NodeAttributedResult extends NodeAttribution {
  readonly verdict: NodeStatusEvidenceOutcome;
  readonly read: readonly string[];
}

/** A recorded Probe run result evaluated for folding into a 4.0 `probe` claim entry. */
export interface NodeProbeResult extends NodeAttribution {
  readonly verdict: NodeStatusEvidenceOutcome;
  readonly driveMode: ProbeDriveMode;
  readonly manifestVerified: boolean;
  readonly compositePin?: ProbeCompositePin;
  readonly read: readonly string[];
}

/** Resolves recorded Probe run results keyed by product-relative probe evidence path. */
export type NodeProbeResultResolver = (
  nodeId: string,
  probeEvidencePaths: readonly string[],
) => Promise<Readonly<Partial<Record<string, NodeProbeResult>>>>;

/** What the audit and evidence results a node's claim requires are asked for, and what recorded runs answer. */
export interface NodeAttributedRequest {
  readonly auditRuleSlugs: readonly string[];
  readonly evidenceKinds: readonly string[];
}

export type NodeAttributedResults = Readonly<{
  audit?: Readonly<Record<string, NodeAttributedResult>>;
  evidence?: Readonly<Record<string, NodeAttributedResult>>;
}>;

/** Resolves the paths a linked reference's recorded result read; `undefined` when its adapter reports none. */
export type NodeReadPathResolver = (
  nodeId: string,
  evidencePath: string,
  outcome: NodeStatusEvidenceOutcome,
) => Promise<readonly string[] | undefined>;

/** Resolves the audit and evidence results sealed audit runs recorded for a node. */
export type NodeAttributedResultResolver = (
  nodeId: string,
  request: NodeAttributedRequest,
) => Promise<NodeAttributedResults>;

export interface NodeClaimFoldInput {
  readonly productDir: string;
  readonly nodeId: string;
  readonly declaration: NodeSpecDeclaration;
  /** Product-relative paths of the node's linked evidence. */
  readonly evidencePaths: readonly string[];
  /** The per-reference outcomes recorded runs produced; an omitted reference is covered but stale. */
  readonly outcomes: Readonly<Partial<Record<string, NodeStatusEvidenceOutcome>>>;
  readonly committed: NodeStatusClaimVerification;
  readonly git: GitDependencies;
  readonly trackedPaths: ReadonlySet<string>;
  readonly pinChanges: PinChangeReader;
  readonly history: ClaimHistoryReader;
  readonly resolveReadPaths?: NodeReadPathResolver;
  readonly resolveAttributedResults?: NodeAttributedResultResolver;
  readonly resolveProbeResults?: NodeProbeResultResolver;
  /** The dependency lockfile names an Agentic result's pin strips from its read set; none strips nothing. */
  readonly lockfileNames?: readonly string[];
}

/**
 * Fold the results recorded runs produced over the node's committed entries into the 4.0 claim the node
 * writes: a committed entry whose pin is current and whose verdict and read set equal the run's stays as
 * committed; a covered reference whose evidence is stale keeps its committed entry, or reads `not-run` with
 * no pin when none is committed; a test reference no run covers reads `not-run` with no pin, and an eval,
 * probe, audit or evidence reference no run covers keeps its committed entry while its pin is current.
 */
export async function foldNodeClaim(input: NodeClaimFoldInput): Promise<NodeStatusClaim> {
  const head = await headCommit(input.git, input.productDir);
  const nodePath = `${ROOT_PREFIX}${input.nodeId}`;
  const sections: Partial<Record<NodeStatusClaimSection, Record<string, NodeStatusClaimEntry>>> = {};
  const place = (section: NodeStatusClaimSection, key: string, entry: NodeStatusClaimEntry): void => {
    (sections[section] ??= {})[key] = entry;
  };
  const fold = (
    section: NodeStatusClaimSection,
    key: string,
    candidate: PinCandidate | undefined,
    coverage: ReferenceCoverage,
  ) => foldEntry({ section, key, committed: input.committed[section]?.[key], candidate, coverage, head, input });

  const sortedEvidencePaths = [...input.evidencePaths].sort(compareAsciiStrings);
  const probeEvidencePaths = sortedEvidencePaths.filter(
    (evidencePath) => sectionOfEvidence(evidencePath) === NODE_STATUS_CLAIM_SECTION.PROBE,
  );
  const probeResults = input.resolveProbeResults === undefined || probeEvidencePaths.length === 0
    ? undefined
    : await input.resolveProbeResults(input.nodeId, probeEvidencePaths);

  for (const evidencePath of sortedEvidencePaths) {
    const section = sectionOfEvidence(evidencePath);
    const key = posix.relative(nodePath, evidencePath);
    if (section === NODE_STATUS_CLAIM_SECTION.PROBE) {
      const { candidate, coverage } = probeCoverage(
        probeResults?.[evidencePath],
        input.declaration.specPath,
        evidencePath,
        input.trackedPaths,
        head,
      );
      place(section, key, await fold(section, key, candidate, coverage));
      continue;
    }
    const outcome = input.outcomes[evidencePath];
    const read = outcome === undefined || outcome === NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN
      ? undefined
      : await input.resolveReadPaths?.(input.nodeId, evidencePath, outcome);
    place(
      section,
      key,
      await fold(
        section,
        key,
        candidateOf(outcome, read, [input.declaration.specPath, evidencePath]),
        coverageOfOutcome(outcome),
      ),
    );
  }

  const evidenceKinds = input.declaration.malleability === NODE_STATUS_MALLEABILITY.IMPLEMENTATION
    ? linkedEvidenceKinds(input.evidencePaths)
    : [];
  // Every Audit Assertion takes an entry, a 3.x audit tag and a 4.0 Audit row alike; one no run yields reads not-run.
  const auditKeys = [...new Set([...input.declaration.auditRuleSlugs, ...input.declaration.auditRowSlugs])];
  const attributed = input.resolveAttributedResults === undefined
      || (auditKeys.length === 0 && evidenceKinds.length === 0)
    ? {}
    : await input.resolveAttributedResults(input.nodeId, {
      auditRuleSlugs: auditKeys,
      evidenceKinds,
    });
  const attributedRequirements: readonly [NodeStatusClaimSection, readonly string[]][] = [
    [NODE_STATUS_CLAIM_SECTION.AUDIT, auditKeys],
    [NODE_STATUS_CLAIM_SECTION.EVIDENCE, evidenceKinds],
  ];
  for (const [section, keys] of attributedRequirements) {
    const recorded = section === NODE_STATUS_CLAIM_SECTION.AUDIT ? attributed.audit : attributed.evidence;
    for (const key of keys) {
      const result = recorded?.[key];
      const { candidate, coverage } = attributedCoverage(
        result,
        input.declaration.specPath,
        input.lockfileNames ?? NO_LOCKFILE_NAMES,
      );
      place(section, key, await fold(section, key, candidate, coverage));
    }
  }

  const verification = sortedVerification(sections);
  const results = await Promise.all(
    Object.entries(verification).flatMap(([section, entries]) =>
      Object.entries(entries).map(async ([key, entry]) => ({
        verdict: entry[NODE_STATUS_CLAIM_FIELD.VERDICT],
        currency: await resultCurrency(section as NodeStatusClaimSection, entry, input.pinChanges, key),
      }))
    ),
  );
  const facts = {
    requiredArtifactsMissing: lacksRequiredArtifacts(input),
    results,
  };
  let state = classifyNodeClaim({ ...facts, recordedPassingAtOrAfterDeclaration: false });
  if (state !== SPEC_TREE_NODE_STATE.PASSING) {
    state = classifyNodeClaim({
      ...facts,
      recordedPassingAtOrAfterDeclaration: await input.history.recordedPassingAtOrAfterDeclaration(
        `${nodePath}${PATH_SEPARATOR}${NODE_STATUS_FILENAME}`,
        governingDeclarationPaths(nodePath, input.declaration.specPath, input.trackedPaths),
      ),
    });
  }
  return {
    [NODE_STATUS_CLAIM_FIELD.STATE]: state,
    [NODE_STATUS_CLAIM_FIELD.MALLEABILITY]: input.declaration.malleability,
    [NODE_STATUS_CLAIM_FIELD.VERIFICATION]: verification,
  };
}

/** Whether the node links no artifact although its spec requires one; only keyed Audit Assertions require none. */
function lacksRequiredArtifacts({ evidencePaths, declaration }: NodeClaimFoldInput): boolean {
  return evidencePaths.length === 0 && !declaration.declaresOnlyKeyedAuditAssertions;
}

type PinCandidate = {
  readonly verdict: NodeStatusEvidenceOutcome;
  readonly read: readonly string[];
  readonly attribution?: NodeAttribution;
  readonly compositePin?: ProbeCompositePin;
};

/** A passed or failed result with the paths it read, plus the declaration and artifact the fold always adds. */
function candidateOf(
  verdict: NodeStatusEvidenceOutcome | undefined,
  reported: readonly string[] | undefined,
  declared: readonly string[],
  attribution?: NodeAttribution,
  compositePin?: ProbeCompositePin,
): PinCandidate | undefined {
  if (verdict === undefined || verdict === NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN) return undefined;
  const subject = (reported ?? []).filter((path) => !declared.includes(path));
  if (subject.length === 0) return undefined;
  return {
    verdict,
    read: [...new Set([...declared, ...subject])].sort(compareAsciiStrings),
    ...(attribution === undefined ? {} : { attribution }),
    ...(compositePin === undefined ? {} : { compositePin }),
  };
}

const PROBE_PROTOCOL_SUFFIX = `${PATH_SEPARATOR}probe.md`;

/** Every tracked file in a probe's directory, plus the evidence path itself. */
function probeArtifactPaths(evidencePath: string, trackedPaths: ReadonlySet<string>): readonly string[] {
  const probeDirectory = evidencePath.endsWith(PROBE_PROTOCOL_SUFFIX)
    ? posix.dirname(evidencePath)
    : evidencePath;
  const prefix = `${probeDirectory}${PATH_SEPARATOR}`;
  const directoryFiles = [...trackedPaths].filter((path) => path.startsWith(prefix));
  return [...new Set([evidencePath, ...directoryFiles])].sort(compareAsciiStrings);
}

/**
 * Fold a probe result: only a `driveMode: spx` run carrying a verified signed `manifest` whose
 * `commitSha` matches the checkout HEAD yields a pinned candidate; any `driveMode: caller` or
 * unverified probe run folds to `not-run` with no pin.
 */
function probeCoverage(
  result: NodeProbeResult | undefined,
  specPath: string,
  evidencePath: string,
  trackedPaths: ReadonlySet<string>,
  head: string | undefined,
): { readonly candidate: PinCandidate | undefined; readonly coverage: ReferenceCoverage } {
  if (result === undefined || result.driveMode !== PROBE_DRIVE_MODE.SPX) {
    return { candidate: undefined, coverage: REFERENCE_COVERAGE.UNCOVERED };
  }
  if (!result.manifestVerified || result.compositePin === undefined) {
    return { candidate: undefined, coverage: REFERENCE_COVERAGE.RECORDED };
  }
  if (head === undefined || result.compositePin.commitSha !== head) {
    return { candidate: undefined, coverage: REFERENCE_COVERAGE.UNCOVERED };
  }
  const declared = [specPath, ...probeArtifactPaths(evidencePath, trackedPaths)];
  return {
    candidate: candidateOf(result.verdict, result.read, declared, result, result.compositePin),
    coverage: REFERENCE_COVERAGE.RECORDED,
  };
}

/** How recorded runs answer a reference: a result, a covered reference with stale evidence, or no run at all. */
const REFERENCE_COVERAGE = {
  RECORDED: "recorded",
  STALE: "stale",
  UNCOVERED: "uncovered",
} as const;

type ReferenceCoverage = (typeof REFERENCE_COVERAGE)[keyof typeof REFERENCE_COVERAGE];

function attributedCoverage(
  result: NodeAttributedResult | undefined,
  specPath: string,
  lockfileNames: readonly string[],
): { readonly candidate: PinCandidate | undefined; readonly coverage: ReferenceCoverage } {
  if (result === undefined) return { candidate: undefined, coverage: REFERENCE_COVERAGE.UNCOVERED };
  return {
    candidate: candidateOf(result.verdict, withoutLockfile(result.read, lockfileNames), [specPath], result),
    coverage: REFERENCE_COVERAGE.RECORDED,
  };
}

function coverageOfOutcome(outcome: NodeStatusEvidenceOutcome | undefined): ReferenceCoverage {
  if (outcome === undefined) return REFERENCE_COVERAGE.STALE;
  return outcome === NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN
    ? REFERENCE_COVERAGE.UNCOVERED
    : REFERENCE_COVERAGE.RECORDED;
}

type FoldEntryInput = {
  readonly section: NodeStatusClaimSection;
  readonly key: string;
  readonly committed: NodeStatusClaimEntry | undefined;
  readonly candidate: PinCandidate | undefined;
  readonly coverage: ReferenceCoverage;
  readonly head: string | undefined;
  readonly input: NodeClaimFoldInput;
};

async function foldEntry(
  { section, key, committed, candidate, coverage, head, input }: FoldEntryInput,
): Promise<NodeStatusClaimEntry> {
  const notRun: NodeStatusClaimEntry = { [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN };
  if (coverage === REFERENCE_COVERAGE.STALE) return committed ?? notRun;
  if (
    coverage === REFERENCE_COVERAGE.UNCOVERED
    && section !== NODE_STATUS_CLAIM_SECTION.TEST
    && committed !== undefined
    && await resultCurrency(section, committed, input.pinChanges, key) === NODE_STATUS_CURRENCY.CURRENT
  ) {
    return committed;
  }
  if (candidate === undefined || head === undefined) return notRun;
  const changed = await input.pinChanges.changedPaths(head);
  if (changed === undefined || candidate.read.some((path) => changed.has(path))) return notRun;
  if (
    committed !== undefined
    && committed[NODE_STATUS_CLAIM_FIELD.VERDICT] === candidate.verdict
    && sameSet(committed[NODE_STATUS_CLAIM_FIELD.READ], candidate.read)
    && sameOptionalProbeCompositePin(committed[NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN], candidate.compositePin)
    && await resultCurrency(section, committed, input.pinChanges, key) === NODE_STATUS_CURRENCY.CURRENT
  ) {
    return committed;
  }
  return {
    [NODE_STATUS_CLAIM_FIELD.VERDICT]: candidate.verdict,
    [NODE_STATUS_CLAIM_FIELD.COMMIT]: head,
    [NODE_STATUS_CLAIM_FIELD.READ]: candidate.read,
    ...(candidate.compositePin === undefined
      ? {}
      : { [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: candidate.compositePin }),
    ...(candidate.attribution === undefined
      ? {}
      : {
        [NODE_STATUS_CLAIM_FIELD.ACTOR]: candidate.attribution.actor,
        [NODE_STATUS_CLAIM_FIELD.RUN]: candidate.attribution.run,
      }),
  };
}

function sameSet(left: readonly string[] | undefined, right: readonly string[]): boolean {
  return left !== undefined && left.length === right.length && right.every((path) => left.includes(path));
}

async function headCommit(git: GitDependencies, productDir: string): Promise<string | undefined> {
  try {
    const result = await git.execa(GIT_ROOT_COMMAND.EXECUTABLE, [GIT_REV_PARSE, GIT_HEAD], {
      cwd: productDir,
      reject: false,
    });
    return result.exitCode === GIT_SUCCESS && result.stdout.length > 0 ? result.stdout : undefined;
  } catch {
    return undefined;
  }
}

function sectionOfEvidence(evidencePath: string): NodeStatusClaimSection {
  const segments = evidencePath.split(PATH_SEPARATOR);
  if (segments.includes(SPEC_TREE_GRAMMAR.EVAL.DIRECTORY_NAME)) return NODE_STATUS_CLAIM_SECTION.EVAL;
  if (segments.includes(SPEC_TREE_GRAMMAR.PROBE.DIRECTORY_NAME)) return NODE_STATUS_CLAIM_SECTION.PROBE;
  return NODE_STATUS_CLAIM_SECTION.TEST;
}

/** The kinds of linked evidence a node's `evidence` results are keyed by. */
function linkedEvidenceKinds(evidencePaths: readonly string[]): readonly string[] {
  const kinds = new Set<string>();
  for (const path of evidencePaths) {
    const section = sectionOfEvidence(path);
    if (section === NODE_STATUS_CLAIM_SECTION.TEST || section === NODE_STATUS_CLAIM_SECTION.EVAL) kinds.add(section);
  }
  return [...kinds].sort(compareAsciiStrings);
}

function sortedVerification(
  sections: Partial<Record<NodeStatusClaimSection, Record<string, NodeStatusClaimEntry>>>,
): NodeStatusClaimVerification {
  const sorted: Partial<Record<NodeStatusClaimSection, Record<string, NodeStatusClaimEntry>>> = {};
  for (const section of Object.values(NODE_STATUS_CLAIM_SECTION)) {
    const entries = sections[section];
    if (entries === undefined) continue;
    sorted[section] = Object.fromEntries(
      Object.entries(entries).sort(([left], [right]) => compareAsciiStrings(left, right)),
    );
  }
  return sorted;
}
