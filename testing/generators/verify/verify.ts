import * as fc from "fast-check";
import { posix, win32 } from "node:path";

import { VERIFIER_OPERAND_SEPARATOR } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  VERIFICATION_CONTEXT_FILE_SUBJECT_PATH,
  VERIFICATION_CONTEXT_SUBJECT_KIND,
  type VerificationContextSubject,
} from "@/domains/verification-context/context";
import { REVIEW_CHANGESET_FINDING_SUBJECT } from "@/domains/verify/review-run-set";
import { MERGE_PERIOD_BACKEND, type RunSetRunEvidence, type RunSetSelector } from "@/domains/verify/run-set";
import {
  type AnchoredReviewFinding,
  AUDIT_CLASS,
  AUDIT_COVERAGE_REQUIREMENT,
  AUDIT_COVERAGE_STATUS,
  AUDIT_KIND,
  type AuditProducerIdentity,
  type AuditProducerProvenance,
  type AuditScopeUnit,
  type FindingCarrierReference,
  type FindingDispositionEvidence,
  PROBE_PAYLOAD_FIELD,
  PROBE_UNIT_KIND,
  REVIEW_ANCHOR_SIDE,
  REVIEW_FINDING_DISPOSITION,
  REVIEW_PAYLOAD_FIELD,
  REVIEW_SCOPE_COVERAGE_STATE,
  REVIEW_TERMINAL_STATE,
  REVIEW_TERMINAL_STATUSES,
  type ReviewAnchorSide,
  type ReviewFinding,
  type ReviewScopeUnit,
  type ReviewTerminalMetadata,
  type ReviewTerminalState,
  TEST_PAYLOAD_FIELD,
  type UnanchoredReviewFinding,
  VERIFY_CHANGE_KIND,
  VERIFY_EXPECTATIONS_FIELD,
  VERIFY_EXPECTATIONS_SCHEMA_VERSION,
  VERIFY_FINDING_DISPOSITION,
  VERIFY_SCOPE_PAYLOAD_FIELD,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
  VERIFY_VERIFIER_KIND,
  type VerifyFindingDisposition,
  type VerifyScopeType,
  type VerifyVerificationType,
} from "@/domains/verify/verify";
import { VERIFICATION_RUN_CLI_SURFACE } from "@/interfaces/cli/verify";
import type { JsonValue } from "@/lib/agent-run-journal";
import { GIT_MODIFY_STATUS_EXAMPLE, GIT_NULL_RECORD_SEPARATOR } from "@/lib/git/name-status";
import { GIT_ROOT_COMMAND } from "@/lib/git/root";
import { SPEC_TREE_GRAMMAR } from "@/lib/spec-tree";
import { arbitrarySourceFilePath, arbitraryTestFilePath } from "@testing/generators/literal/literal";
import { STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { PROBE_TEST_GENERATOR } from "@testing/generators/verify/probe";

const VERIFY_VERIFICATION_TYPES: readonly string[] = Object.values(VERIFY_VERIFICATION_TYPE);
const VERIFY_SCOPE_TYPES = Object.values(VERIFY_SCOPE_TYPE);
const SUPPORTED_SCOPE_TYPES: ReadonlySet<string> = new Set(VERIFY_SCOPE_TYPES);
const REVIEW_RUN_SET_RUN_INTERVAL_MS = 60_000;
const REVIEW_FINDING_DISPOSITIONS = Object.values(REVIEW_FINDING_DISPOSITION);
/** The dispositions the review payload decision names as defects of the changeset, enumerated from the vocabulary members. */
const DEFECT_REVIEW_FINDING_DISPOSITIONS: readonly ReviewFinding["finding"]["disposition"][] = [
  REVIEW_FINDING_DISPOSITION.BLOCKING,
  REVIEW_FINDING_DISPOSITION.DEBT,
];
/** The one disposition the review payload decision places outside the changeset. */
const FILED_REVIEW_FINDING_DISPOSITIONS: readonly ReviewFinding["finding"]["disposition"][] = [
  REVIEW_FINDING_DISPOSITION.FILED,
];
const REVIEW_ANCHOR_SIDES = Object.values(REVIEW_ANCHOR_SIDE);
const REVIEW_SCOPE_COVERAGE_STATES = Object.values(REVIEW_SCOPE_COVERAGE_STATE);
const AUDIT_COVERAGE_REQUIREMENTS = Object.values(AUDIT_COVERAGE_REQUIREMENT);
const AUDIT_COVERAGE_STATUSES = Object.values(AUDIT_COVERAGE_STATUS);
const AUDIT_UNCOVERED_COVERAGE_STATUSES = AUDIT_COVERAGE_STATUSES.filter((status) =>
  status !== AUDIT_COVERAGE_STATUS.AUDITED && status !== AUDIT_COVERAGE_STATUS.NOT_APPLICABLE
);
const TERMINAL_STATUSES: readonly string[] = Object.values(JOURNAL_RUN_STATE_STATUS);
const EMPTY_SUMMARY = "";
const EMPTY_REVIEW_BODY = "";

/** A string outside the valid review-finding disposition set — an invalid `disposition` value. */
function arbitraryNonDisposition(): fc.Arbitrary<string> {
  return fc.string().filter((value) => !(REVIEW_FINDING_DISPOSITIONS as readonly string[]).includes(value));
}

/** A carrier reference: the open Change that covers a defect, or the list put to the Operator, never both. */
export function arbitraryFindingCarrierReference(): fc.Arbitrary<FindingCarrierReference> {
  return fc.oneof(
    fc
      .tuple(STATE_STORE_TEST_GENERATOR.scopeToken(), STATE_STORE_TEST_GENERATOR.scopeToken(), fc.integer({ min: 1 }))
      .map(([owner, repository, number]) => ({ change: `${owner}/${repository}#${String(number)}` })),
    fc.webUrl({ validSchemes: ["https"], withFragments: true, withQueryParameters: true }).map((list) => ({ list })),
  );
}

/** The label the payload decisions retired, as each finding schema spelled it. */
export const RETIRED_FINDING_LABEL = { AUDIT: "stale", REVIEW: "STALE" } as const;

/**
 * The finding fields a refusal names, written out as the payload decisions spell them, so a renamed
 * field in the source fails the tests that expect it.
 */
export const WRITTEN_FINDING_FIELD = {
  BASE_REF_EVIDENCE: "baseRefEvidence",
  CARRIER: "carrier",
  DISPOSITION: "disposition",
  SEVERITY: "severity",
} as const;

/** The payload path of one field of a review finding's metadata, as a refusal names it. */
export function writtenReviewFindingPath(field: string): string {
  return `finding.${field}`;
}

/** One carrier a `filed` finding is refused with, and the field path below the carrier the refusal names. */
export interface RefusedCarrierCase {
  readonly label: string;
  /** The carrier as written; absent when the finding names none. */
  readonly carrier?: JsonValue;
  readonly failingPath: string;
}

/** Carriers in neither form, in both forms, or in a malformed one, written out beside the path each one fails at. */
export const REFUSED_CARRIER_CASES: readonly RefusedCarrierCase[] = [
  { label: "no carrier", failingPath: "carrier" },
  { label: "a carrier that is no object", carrier: "owner/repo#12", failingPath: "carrier" },
  { label: "a carrier in neither form", carrier: {}, failingPath: "carrier" },
  {
    label: "a carrier in the form of an entry",
    carrier: { path: "spx/ISSUES.md", heading: "Entry" },
    failingPath: "carrier",
  },
  {
    label: "a carrier in both forms",
    carrier: { change: "owner/repo#12", list: "https://example.com/list" },
    failingPath: "carrier",
  },
  { label: "a Change without its repository", carrier: { change: "#12" }, failingPath: "carrier.change" },
  { label: "a Change without its number", carrier: { change: "acme/widgets" }, failingPath: "carrier.change" },
  { label: "a Change numbered zero", carrier: { change: "owner/repo#0" }, failingPath: "carrier.change" },
  {
    label: "a Change named by its URL",
    carrier: { change: "https://github.com/owner/repo/issues/12" },
    failingPath: "carrier.change",
  },
  { label: "a Change that is a number", carrier: { change: 12 }, failingPath: "carrier.change" },
  { label: "a list without encryption", carrier: { list: "http://example.com/list" }, failingPath: "carrier.list" },
  { label: "a list without a scheme", carrier: { list: "example.com/list" }, failingPath: "carrier.list" },
  { label: "a list without a host", carrier: { list: "https://" }, failingPath: "carrier.list" },
  { label: "a list that is no valid URL", carrier: { list: "https://[" }, failingPath: "carrier.list" },
  {
    label: "a list with text before its scheme",
    carrier: { list: "ftp:https://example.com/list" },
    failingPath: "carrier.list",
  },
  {
    label: "a list that is an array",
    carrier: { list: ["https://example.com/list"] },
    failingPath: "carrier.list",
  },
  { label: "a Change that is an array", carrier: { change: ["owner/repo#12"] }, failingPath: "carrier.change" },
  { label: "a list with a space", carrier: { list: "https://example.com/a list" }, failingPath: "carrier.list" },
  { label: "a list named as a Change", carrier: { list: "owner/repo#12" }, failingPath: "carrier.list" },
];

/** The refused carriers a finding names, which a finding that needs no carrier is refused with as well. */
export const MALFORMED_CARRIER_CASES = REFUSED_CARRIER_CASES.filter((refused) => refused.carrier !== undefined);

/** The reference a `filed` finding named before it named a carrier, as runs sealed then hold it. */
export function arbitrarySealedEntryEvidence(): fc.Arbitrary<JsonValue> {
  return fc
    .tuple(STATE_STORE_TEST_GENERATOR.scopeToken(), STATE_STORE_TEST_GENERATOR.scopeToken(), arbitraryBaseRefEvidence())
    .map(([node, heading, baseRefEvidence]) => ({
      issuesEntry: { path: posix.join(node, SPEC_TREE_GRAMMAR.COORDINATION_NOTE.ISSUES), heading },
      baseRefEvidence,
    }));
}

/** A `FILED` review finding as a run sealed before the carrier reference holds it. */
export function arbitrarySealedEntryReviewFinding(): fc.Arbitrary<JsonValue> {
  return fc
    .tuple(arbitraryFiledReviewFinding(), arbitrarySealedEntryEvidence())
    .map(([finding, evidence]) => {
      const payload = JSON.parse(JSON.stringify(finding)) as { readonly [key: string]: JsonValue };
      const { disposition, summary } = finding.finding;
      return { ...payload, finding: { disposition, summary, ...(evidence as { readonly [key: string]: JsonValue }) } };
    });
}

/** Base-ref evidence: a location observable at the scope's base ref. */
export function arbitraryBaseRefEvidence(): fc.Arbitrary<string> {
  return arbitrarySourceFilePath();
}

/**
 * The evidence a disposition class demands, by the declared relationship: a `filed` finding names
 * its carrier and base-ref evidence, and a defect finding names neither.
 */
export function findingDispositionEvidenceFor(
  disposition: VerifyFindingDisposition,
  carrier: FindingCarrierReference,
  baseRefEvidence: string,
): FindingDispositionEvidence {
  return disposition === VERIFY_FINDING_DISPOSITION.FILED ? { carrier, baseRefEvidence } : {};
}

/**
 * The evidence a review disposition demands, by the declared relationship on the review axis: a
 * `FILED` finding names its carrier and base-ref evidence, and a defect finding names neither.
 */
export function reviewFindingDispositionEvidenceFor(
  disposition: ReviewFinding["finding"]["disposition"],
  carrier: FindingCarrierReference,
  baseRefEvidence: string,
): FindingDispositionEvidence {
  return disposition === REVIEW_FINDING_DISPOSITION.FILED ? { carrier, baseRefEvidence } : {};
}

function arbitraryReviewFindingMetadataWith(
  dispositions: readonly ReviewFinding["finding"]["disposition"][],
): fc.Arbitrary<ReviewFinding["finding"]> {
  return fc
    .tuple(
      fc.constantFrom(...dispositions),
      STATE_STORE_TEST_GENERATOR.scopeToken(),
      arbitraryFindingCarrierReference(),
      arbitraryBaseRefEvidence(),
    )
    .map(([disposition, summary, carrier, baseRefEvidence]) => ({
      disposition,
      summary,
      ...reviewFindingDispositionEvidenceFor(disposition, carrier, baseRefEvidence),
    }));
}

function arbitraryReviewFindingMetadata(): fc.Arbitrary<ReviewFinding["finding"]> {
  return arbitraryReviewFindingMetadataWith(REVIEW_FINDING_DISPOSITIONS);
}

/** A valid anchored review finding: a path, side, diff hunk, and a line or position, with SPX finding metadata. */
function arbitraryAnchoredReviewFindingWith(
  finding: fc.Arbitrary<ReviewFinding["finding"]>,
): fc.Arbitrary<AnchoredReviewFinding> {
  const base = {
    path: arbitrarySourceFilePath(),
    side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
    originalCommit: STATE_STORE_TEST_GENERATOR.headSha(),
    diffHunk: STATE_STORE_TEST_GENERATOR.scopeToken(),
    body: STATE_STORE_TEST_GENERATOR.scopeToken(),
    finding,
  };
  return fc.oneof(
    fc.record({
      ...base,
      line: fc.integer({ min: 1 }),
    }),
    fc.record({
      ...base,
      position: fc.integer({ min: 1 }),
      providerIdentity: STATE_STORE_TEST_GENERATOR.scopeToken(),
      url: STATE_STORE_TEST_GENERATOR.scopeToken(),
    }),
    fc.record({
      ...base,
      line: fc.integer({ min: 1 }),
      position: fc.integer({ min: 1 }),
      providerIdentity: STATE_STORE_TEST_GENERATOR.scopeToken(),
      url: STATE_STORE_TEST_GENERATOR.scopeToken(),
    }),
  );
}

/** A valid unanchored review finding: no line, position, side, or diff hunk; a path only when it concerns one path. */
function arbitraryUnanchoredReviewFindingWith(
  finding: fc.Arbitrary<ReviewFinding["finding"]>,
): fc.Arbitrary<UnanchoredReviewFinding> {
  const base = {
    originalCommit: STATE_STORE_TEST_GENERATOR.headSha(),
    body: STATE_STORE_TEST_GENERATOR.scopeToken(),
    finding,
  };
  return fc.oneof(
    fc.record({ ...base, path: arbitrarySourceFilePath() }),
    fc.record(base),
    fc.record({
      ...base,
      path: arbitrarySourceFilePath(),
      providerIdentity: STATE_STORE_TEST_GENERATOR.scopeToken(),
      url: STATE_STORE_TEST_GENERATOR.scopeToken(),
    }),
  );
}

/** A valid review finding, anchored or unanchored, with SPX finding metadata. */
function arbitraryReviewFindingWith(finding: fc.Arbitrary<ReviewFinding["finding"]>): fc.Arbitrary<ReviewFinding> {
  return fc.oneof(arbitraryAnchoredReviewFindingWith(finding), arbitraryUnanchoredReviewFindingWith(finding));
}

function arbitraryAnchoredReviewFinding(): fc.Arbitrary<AnchoredReviewFinding> {
  return arbitraryAnchoredReviewFindingWith(arbitraryReviewFindingMetadata());
}

function arbitraryUnanchoredReviewFinding(): fc.Arbitrary<UnanchoredReviewFinding> {
  return arbitraryUnanchoredReviewFindingWith(arbitraryReviewFindingMetadata());
}

/**
 * A review finding that shares the identity subject of `identity` — its anchor side and path, or
 * its path, or the changeset — and its summary, while every other field comes from `shell`.
 */
export function reviewFindingSharingIdentity(identity: ReviewFinding, shell: ReviewFinding): ReviewFinding {
  const common = {
    originalCommit: shell.originalCommit,
    body: shell.body,
    finding: { ...shell.finding, summary: identity.finding.summary },
    ...(shell.providerIdentity === undefined ? {} : { providerIdentity: shell.providerIdentity }),
    ...(shell.url === undefined ? {} : { url: shell.url }),
  };
  if (identity.side === undefined) {
    return { ...common, ...(identity.path === undefined ? {} : { path: identity.path }) };
  }
  const line = shell.line ?? identity.line;
  const position = shell.position ?? identity.position;
  return {
    ...common,
    path: identity.path,
    side: identity.side,
    diffHunk: shell.diffHunk ?? identity.diffHunk,
    ...(line === undefined ? {} : { line }),
    ...(position === undefined ? {} : { position }),
  };
}

function arbitraryReviewFinding(): fc.Arbitrary<ReviewFinding> {
  return arbitraryReviewFindingWith(arbitraryReviewFindingMetadata());
}

/** A review finding whose disposition records a defect the changeset introduces, so the run it enters rejects. */
function arbitraryDefectReviewFinding(): fc.Arbitrary<ReviewFinding> {
  return arbitraryReviewFindingWith(arbitraryReviewFindingMetadataWith(DEFECT_REVIEW_FINDING_DISPOSITIONS));
}

/** A review finding whose disposition is `FILED`, so it determines no terminal status. */
function arbitraryFiledReviewFinding(): fc.Arbitrary<ReviewFinding> {
  return arbitraryReviewFindingWith(arbitraryReviewFindingMetadataWith(FILED_REVIEW_FINDING_DISPOSITIONS));
}

function arbitraryLineReviewFinding(): fc.Arbitrary<ReviewFinding> {
  return arbitraryReviewFinding().filter((finding) =>
    finding.line !== undefined && finding.position === undefined && finding.providerIdentity === undefined
  );
}

function arbitraryProviderPositionReviewFinding(): fc.Arbitrary<ReviewFinding> {
  return arbitraryReviewFinding().filter((finding) =>
    finding.line === undefined && finding.position !== undefined && finding.providerIdentity !== undefined
  );
}

function arbitraryProviderLineAndPositionReviewFinding(): fc.Arbitrary<ReviewFinding> {
  return arbitraryReviewFinding().filter((finding) =>
    finding.line !== undefined && finding.position !== undefined && finding.providerIdentity !== undefined
  );
}

function arbitraryReviewScopeUnit(): fc.Arbitrary<ReviewScopeUnit> {
  const base = {
    path: arbitrarySourceFilePath(),
    side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
    commit: STATE_STORE_TEST_GENERATOR.headSha(),
    coverageState: fc.constantFrom(...REVIEW_SCOPE_COVERAGE_STATES),
  };
  return fc.oneof(
    fc.record({
      ...base,
      line: fc.integer({ min: 1 }),
    }),
    fc.record({
      ...base,
      position: fc.integer({ min: 1 }),
      providerIdentity: STATE_STORE_TEST_GENERATOR.scopeToken(),
      url: STATE_STORE_TEST_GENERATOR.scopeToken(),
    }),
    fc.record(base),
  );
}

function arbitraryReviewTerminalMetadata(state: string): fc.Arbitrary<ReviewTerminalMetadata> {
  return fc.record({
    actor: STATE_STORE_TEST_GENERATOR.scopeToken(),
    state: fc.constant(state),
    body: fc.oneof(STATE_STORE_TEST_GENERATOR.scopeToken(), fc.constant(EMPTY_REVIEW_BODY)),
    submittedAt: VERIFY_TEST_GENERATOR.launchedAt().map((date) => date.toISOString()),
    commit: STATE_STORE_TEST_GENERATOR.headSha(),
  }) as fc.Arbitrary<ReviewTerminalMetadata>;
}

function arbitraryReviewTerminalMetadataWithProvider(state: string): fc.Arbitrary<ReviewTerminalMetadata> {
  return fc.record({
    actor: STATE_STORE_TEST_GENERATOR.scopeToken(),
    state: fc.constant(state),
    body: fc.oneof(STATE_STORE_TEST_GENERATOR.scopeToken(), fc.constant(EMPTY_REVIEW_BODY)),
    submittedAt: VERIFY_TEST_GENERATOR.launchedAt().map((date) => date.toISOString()),
    commit: STATE_STORE_TEST_GENERATOR.headSha(),
    providerIdentity: STATE_STORE_TEST_GENERATOR.scopeToken(),
    url: STATE_STORE_TEST_GENERATOR.scopeToken(),
  }) as fc.Arbitrary<ReviewTerminalMetadata>;
}

/** One review finding beside a display variant sharing its anchor side, path, and SPX summary. */
function arbitraryReviewFindingDisplayVariantPair(): fc.Arbitrary<{
  readonly base: ReviewFinding;
  readonly variant: ReviewFinding;
}> {
  return fc.tuple(arbitraryReviewFinding(), arbitraryReviewFinding()).map(([base, shell]) => ({
    base,
    variant: reviewFindingSharingIdentity(base, shell),
  }));
}

/** A review finding beside a copy of itself differing in exactly one identity axis. */
export interface ReviewFindingAxisPair {
  readonly base: ReviewFinding;
  readonly divergent: ReviewFinding;
}

function otherAnchorSide(side: ReviewAnchorSide): ReviewAnchorSide {
  return side === REVIEW_ANCHOR_SIDE.LEFT ? REVIEW_ANCHOR_SIDE.RIGHT : REVIEW_ANCHOR_SIDE.LEFT;
}

/** An anchored review finding beside a copy differing only in anchor side. */
function arbitraryReviewFindingSideDivergentPair(): fc.Arbitrary<ReviewFindingAxisPair> {
  return arbitraryAnchoredReviewFinding().map((base) => ({
    base,
    divergent: { ...base, side: otherAnchorSide(base.side) },
  }));
}

/** A review finding that concerns a path beside a copy differing only in that path. */
function arbitraryReviewFindingPathDivergentPair(): fc.Arbitrary<ReviewFindingAxisPair> {
  return fc
    .tuple(arbitraryReviewFinding(), arbitrarySourceFilePath())
    .filter(([base, path]) => base.path !== undefined && base.path !== path)
    .map(([base, path]) => ({ base, divergent: { ...base, path } }));
}

/** A review finding beside a copy differing only in its SPX summary. */
function arbitraryReviewFindingSummaryDivergentPair(): fc.Arbitrary<ReviewFindingAxisPair> {
  return fc
    .tuple(arbitraryReviewFinding(), STATE_STORE_TEST_GENERATOR.scopeToken())
    .filter(([base, summary]) => base.finding.summary !== summary)
    .map(([base, summary]) => ({
      base,
      divergent: { ...base, finding: { ...base.finding, summary } },
    }));
}

/**
 * Two review findings of different subject shapes — anchored, unanchored with a path, and
 * unanchored without a path — sharing the SPX summary and, where both carry one, the path.
 */
function arbitraryReviewFindingShapeDivergentPair(): fc.Arbitrary<ReviewFindingAxisPair> {
  return fc
    .tuple(
      arbitraryAnchoredReviewFinding(),
      arbitraryUnanchoredReviewFinding().filter((finding) => finding.path !== undefined),
      arbitraryUnanchoredReviewFinding().filter((finding) => finding.path === undefined),
    )
    .chain(([anchored, pathed, pathless]) => {
      const sharedSummary = { ...anchored.finding };
      const asPathed = { ...pathed, path: anchored.path, finding: sharedSummary };
      const asPathless = { ...pathless, finding: sharedSummary };
      return fc.constantFrom<ReviewFindingAxisPair>(
        { base: anchored, divergent: asPathed },
        { base: anchored, divergent: asPathless },
        { base: asPathed, divergent: asPathless },
      );
    });
}

/**
 * A changeset-wide unanchored review finding beside a path-only unanchored copy whose path is the
 * text the changeset-wide subject encodes, sharing the SPX summary.
 */
function arbitraryChangesetNamedPathDivergentPair(): fc.Arbitrary<ReviewFindingAxisPair> {
  const [changesetSubjectText] = JSON.parse(REVIEW_CHANGESET_FINDING_SUBJECT) as readonly string[];
  return arbitraryUnanchoredReviewFinding()
    .filter((finding) => finding.path === undefined)
    .map((base) => ({ base, divergent: { ...base, path: changesetSubjectText } }));
}

/** An unanchored changeset-wide review finding beside a display variant of itself. */
function arbitraryChangesetFindingDisplayVariantPair(): fc.Arbitrary<{
  readonly base: ReviewFinding;
  readonly variant: ReviewFinding;
}> {
  return fc
    .tuple(
      arbitraryUnanchoredReviewFinding().filter((finding) => finding.path === undefined),
      arbitraryReviewFinding(),
    )
    .map(([base, shell]) => ({ base, variant: reviewFindingSharingIdentity(base, shell) }));
}

/** One reviewed unit beside a display variant sharing its anchor side and path. */
function arbitraryReviewScopeUnitDisplayVariantPair(): fc.Arbitrary<{
  readonly base: ReviewScopeUnit;
  readonly variant: ReviewScopeUnit;
}> {
  return fc.tuple(arbitraryReviewScopeUnit(), arbitraryReviewScopeUnit()).map(([base, shell]) => ({
    base,
    variant: { ...shell, side: base.side, path: base.path },
  }));
}

/** A reviewed unit beside a copy differing only in anchor side. */
function arbitraryReviewScopeUnitSideDivergentPair(): fc.Arbitrary<{
  readonly base: ReviewScopeUnit;
  readonly divergent: ReviewScopeUnit;
}> {
  return arbitraryReviewScopeUnit().map((base) => ({
    base,
    divergent: { ...base, side: otherAnchorSide(base.side) },
  }));
}

/** A reviewed unit beside a copy differing only in path. */
function arbitraryReviewScopeUnitPathDivergentPair(): fc.Arbitrary<{
  readonly base: ReviewScopeUnit;
  readonly divergent: ReviewScopeUnit;
}> {
  return fc
    .tuple(arbitraryReviewScopeUnit(), arbitrarySourceFilePath())
    .filter(([base, path]) => base.path !== path)
    .map(([base, path]) => ({ base, divergent: { ...base, path } }));
}

/** A review run set with prior and current runs plus the construction-derived expected groups. */
export interface ReviewRunSetScenario {
  readonly runs: readonly RunSetRunEvidence<JsonValue, JsonValue>[];
  readonly selector: RunSetSelector;
  readonly expectedActive: readonly JsonValue[];
  readonly expectedResolved: readonly JsonValue[];
  readonly expectedReopened: readonly JsonValue[];
  readonly expectedCoverageGaps: readonly JsonValue[];
}

function reviewRunSetRun(args: {
  readonly selector: RunSetSelector;
  readonly runToken: string;
  readonly scopeIdentity: string;
  readonly recordedAt: string;
  readonly scopeUnits: readonly ReviewScopeUnit[];
  readonly findings: readonly ReviewFinding[];
}): RunSetRunEvidence<JsonValue, JsonValue> {
  return {
    mergePeriod: args.selector.mergePeriod,
    verificationType: args.selector.verificationType,
    scopeType: args.selector.scopeType,
    runSetScopeKey: args.selector.runSetScopeKey,
    runToken: args.runToken,
    scopeIdentity: args.scopeIdentity,
    recordedAt: args.recordedAt,
    scopeUnits: args.scopeUnits as unknown as readonly JsonValue[],
    findings: args.findings as unknown as readonly JsonValue[],
  };
}

/**
 * One coherent review run set: two prior runs and a current run whose findings cover every
 * placement class — fresh, carried from the latest prior run, resolved before the current run,
 * and reopened after skipping the latest prior run — plus a reviewed unit prior runs cover that
 * the current run does not. Expected groups derive from that construction, independent of the
 * projection under test.
 */
function arbitraryReviewRunSetScenario(): fc.Arbitrary<ReviewRunSetScenario> {
  return fc
    .record({
      identities: fc.tuple(
        arbitraryReviewFinding(),
        arbitraryReviewFinding(),
        arbitraryReviewFinding(),
        arbitraryReviewFinding(),
      ),
      shells: fc.tuple(arbitraryReviewFinding(), arbitraryReviewFinding()),
      units: fc.tuple(arbitraryReviewScopeUnit(), arbitraryReviewScopeUnit()),
      branch: STATE_STORE_TEST_GENERATOR.scopeToken(),
      runSetScopeKey: STATE_STORE_TEST_GENERATOR.scopeToken(),
      runToken: STATE_STORE_TEST_GENERATOR.scopeToken(),
      scopeIdentities: fc.tuple(
        STATE_STORE_TEST_GENERATOR.scopeToken(),
        STATE_STORE_TEST_GENERATOR.scopeToken(),
        STATE_STORE_TEST_GENERATOR.scopeToken(),
      ),
      scopeType: fc.constantFrom(...VERIFY_SCOPE_TYPES),
      launchedAt: VERIFY_TEST_GENERATOR.launchedAt(),
    })
    .map(({ identities, shells, units, branch, runSetScopeKey, runToken, scopeIdentities, scopeType, launchedAt }) => {
      const distinct = (finding: ReviewFinding, index: number): ReviewFinding => ({
        ...finding,
        finding: { ...finding.finding, summary: `${finding.finding.summary}-f${index}` },
      });
      const variantOf = reviewFindingSharingIdentity;
      const [active0, carried0, resolved0, reopened0] = identities;
      const findingActive = distinct(active0, 0);
      const findingCarriedPrior = distinct(carried0, 1);
      const findingResolved = distinct(resolved0, 2);
      const findingReopenedPrior = distinct(reopened0, 3);
      const [carriedShell, reopenedShell] = shells;
      const findingCarriedCurrent = variantOf(findingCarriedPrior, carriedShell);
      const findingReopenedCurrent = variantOf(findingReopenedPrior, reopenedShell);
      const [shared0, gap0] = units;
      const unitShared = { ...shared0, path: `${shared0.path}-shared` };
      const unitGap = { ...gap0, path: `${gap0.path}-gap` };
      const selector: RunSetSelector = {
        mergePeriod: { backend: MERGE_PERIOD_BACKEND.LOCAL, branch },
        verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
        scopeType,
        runSetScopeKey,
      };
      const recordedAt = (index: number): string =>
        new Date(launchedAt.getTime() + index * REVIEW_RUN_SET_RUN_INTERVAL_MS).toISOString();
      const [scopeIdentityA, scopeIdentityB, scopeIdentityC] = scopeIdentities;
      return {
        runs: [
          reviewRunSetRun({
            selector,
            runToken: `${runToken}-r0`,
            scopeIdentity: scopeIdentityA,
            recordedAt: recordedAt(0),
            scopeUnits: [unitShared, unitGap],
            findings: [findingResolved, findingReopenedPrior],
          }),
          reviewRunSetRun({
            selector,
            runToken: `${runToken}-r1`,
            scopeIdentity: scopeIdentityB,
            recordedAt: recordedAt(1),
            scopeUnits: [unitShared, unitGap],
            findings: [findingCarriedPrior, findingResolved],
          }),
          reviewRunSetRun({
            selector,
            runToken: `${runToken}-r2`,
            scopeIdentity: scopeIdentityC,
            recordedAt: recordedAt(2),
            scopeUnits: [unitShared],
            findings: [findingActive, findingCarriedCurrent, findingReopenedCurrent],
          }),
        ],
        selector,
        expectedActive: [findingActive, findingCarriedCurrent] as unknown as readonly JsonValue[],
        expectedResolved: [findingResolved] as unknown as readonly JsonValue[],
        expectedReopened: [findingReopenedCurrent] as unknown as readonly JsonValue[],
        expectedCoverageGaps: [unitGap],
      };
    });
}

function arbitraryAuditProducerIdentity(): fc.Arbitrary<AuditProducerIdentity> {
  return fc.record({
    producerKind: STATE_STORE_TEST_GENERATOR.scopeToken(),
    agentName: STATE_STORE_TEST_GENERATOR.scopeToken(),
    agentOwningPluginName: STATE_STORE_TEST_GENERATOR.scopeToken(),
    skillName: STATE_STORE_TEST_GENERATOR.scopeToken(),
    skillOwningPluginName: STATE_STORE_TEST_GENERATOR.scopeToken(),
    invocationRole: STATE_STORE_TEST_GENERATOR.scopeToken(),
  });
}

function arbitraryAuditProducerProvenance(): fc.Arbitrary<AuditProducerProvenance> {
  return fc.oneof(
    fc.record({
      agentOwningPluginVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
      skillOwningPluginVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
    }),
    fc.record({
      agentOwningPluginVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
      skillOwningPluginVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
      toolVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
    }),
  );
}

interface AuditClassKind {
  readonly auditClass: AuditScopeUnit["auditClass"];
  readonly auditKind: AuditScopeUnit["auditKind"];
}

function arbitraryExecutedAuditClassKind(): fc.Arbitrary<AuditClassKind> {
  return fc.oneof(
    fc.record({
      auditClass: fc.constant(AUDIT_CLASS.INSTRUCTIONS),
      auditKind: fc.constantFrom(
        AUDIT_KIND.SKILL,
        AUDIT_KIND.SUBAGENT,
        AUDIT_KIND.PROMPT,
        AUDIT_KIND.GUIDE_TEMPLATE,
      ),
    }),
    fc.record({
      auditClass: fc.constant(AUDIT_CLASS.SPEC),
      auditKind: fc.constantFrom(AUDIT_KIND.SPEC, AUDIT_KIND.ADR, AUDIT_KIND.PDR),
    }),
    fc.record({
      auditClass: fc.constant(AUDIT_CLASS.IMPLEMENTATION),
      auditKind: fc.constantFrom(
        AUDIT_KIND.CODE,
        AUDIT_KIND.TESTS,
        AUDIT_KIND.ARCHITECTURE,
        AUDIT_KIND.EVAL_EVIDENCE,
      ),
    }),
  );
}

function arbitraryCoverageGapAuditClassKind(): fc.Arbitrary<AuditClassKind> {
  return fc.record({
    auditClass: fc.constantFrom(...Object.values(AUDIT_CLASS)),
    auditKind: fc.constant(AUDIT_KIND.COVERAGE_GAP),
  });
}

function arbitraryAuditScopeUnit(): fc.Arbitrary<AuditScopeUnit> {
  return arbitraryExecutedAuditClassKind().chain((kind) =>
    STATE_STORE_TEST_GENERATOR.scopeToken().chain((unitId) =>
      fc.record({
        unitId: fc.constant(unitId),
        parentUnitId: STATE_STORE_TEST_GENERATOR.scopeToken().filter((parentUnitId) => parentUnitId !== unitId),
        subject: arbitrarySourceFilePath(),
        coverageRequirement: fc.constantFrom(...AUDIT_COVERAGE_REQUIREMENTS),
        coverageStatus: fc.constantFrom(...AUDIT_COVERAGE_STATUSES),
        priorContext: fc.record({
          changedFilePartition: STATE_STORE_TEST_GENERATOR.scopeToken(),
          concernPartition: STATE_STORE_TEST_GENERATOR.scopeToken(),
          languagePartition: STATE_STORE_TEST_GENERATOR.scopeToken(),
        }),
        expectedProducer: arbitraryAuditProducerIdentity(),
        recordedByRunDriver: arbitraryAuditProducerIdentity(),
        producerProvenance: arbitraryAuditProducerProvenance(),
      })
    )
      .map((unit) => ({
        ...unit,
        auditClass: kind.auditClass,
        auditKind: kind.auditKind,
      }))
  );
}

function arbitraryCoverageGapAuditScopeUnit(): fc.Arbitrary<AuditScopeUnit> {
  return arbitraryCoverageGapAuditClassKind().chain((kind) =>
    arbitraryAuditScopeUnit().chain(({ parentUnitId: _parentUnitId, producerProvenance: _provenance, ...unit }) =>
      fc.constantFrom(...AUDIT_UNCOVERED_COVERAGE_STATUSES).map((coverageStatus) => ({
        ...unit,
        auditClass: kind.auditClass,
        auditKind: kind.auditKind,
        coverageStatus,
        priorContext: {
          changedFilePartition: unit.priorContext.changedFilePartition,
          concernPartition: unit.priorContext.concernPartition,
        },
      }))
    )
  );
}

function arbitraryAuditScopeUnitWithoutOptionalFields(): fc.Arbitrary<AuditScopeUnit> {
  return fc.oneof(
    arbitraryAuditScopeUnit().map(({ parentUnitId: _parentUnitId, ...unit }) => unit),
    arbitraryAuditScopeUnit().map(({ producerProvenance: _producerProvenance, ...unit }) => unit),
    arbitraryAuditScopeUnit().map((unit) => ({
      ...unit,
      priorContext: {
        changedFilePartition: unit.priorContext.changedFilePartition,
        concernPartition: unit.priorContext.concernPartition,
      },
    })),
    arbitraryCoverageGapAuditScopeUnit(),
  );
}

/** The prefix a command-line parser reads as an option when it opens a separate argv element. */
const ARGV_OPTION_PREFIX = "-";

/**
 * A scope token that never opens with the option prefix, for every generated value a caller passes
 * as its own argv element, where a leading option prefix is an argument-parsing case and not a member
 * of the value's domain.
 */
export function arbitraryArgvSafeToken(): fc.Arbitrary<string> {
  return STATE_STORE_TEST_GENERATOR.scopeToken().filter((value) => !value.startsWith(ARGV_OPTION_PREFIX));
}

/**
 * An option by which a caller might try to select the drive mode of a run it starts. The caller
 * command surface declares no drive-mode option, so `start` must reject each as an unknown option.
 */
export function arbitraryDriveModeOverrideOption(): fc.Arbitrary<string> {
  return fc.constantFrom("--drive-mode", "--driveMode", "--drive");
}

/** Code-unit order, independent of the host's locale collation. */
function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function idempotencyKeyPair(
  key: fc.Arbitrary<string>,
): fc.Arbitrary<{ readonly first: string; readonly second: string }> {
  return fc
    .tuple(key, key)
    .filter(([first, second]) => first !== second)
    .map(([first, second]) => ({ first, second }));
}

const SAMPLE_SEED = 0x5645524659;
const CHANGED_PATH_MIN = 1;
const CHANGED_PATH_MAX = 5;
const FINDING_BATCH_MIN = 1;
const FINDING_BATCH_MAX = 4;
const BLANK_CHARACTERS = [" ", "\t", "\n", "\r"] as const;
const BLANK_ARGUMENT_MAX = 4;

/** A review finding paired with the caller idempotency key that appends it. */
export interface FindingWithKey {
  readonly finding: ReviewFinding;
  readonly idempotencyKey: string;
}

/** Two review finding batches for one run — defect findings and filed findings — with idempotency keys unique across both. */
export interface MixedDispositionReviewFindingBatches {
  readonly defects: readonly FindingWithKey[];
  readonly filed: readonly FindingWithKey[];
}

export interface FileScopeIdentityScenario {
  readonly input: string;
  readonly normalized: string;
}

export interface FileScopeCanonicalizationScenario {
  readonly canonicalScope: string;
  readonly equivalentScope: string;
  readonly mismatchedScope: string;
}

export type VerifyScopeMappingCase =
  | {
    readonly scopeType: typeof VERIFY_SCOPE_TYPE.CHANGESET;
    readonly scope: string;
    readonly range: { readonly base: string; readonly head: string };
    readonly changedPaths: readonly string[];
    readonly expectedResolvedScope: readonly string[];
    readonly expectedSubject: VerificationContextSubject;
  }
  | {
    readonly scopeType: typeof VERIFY_SCOPE_TYPE.FILE;
    readonly scope: string;
    readonly path: string;
    readonly expectedResolvedScope: readonly string[];
    readonly expectedSubject: VerificationContextSubject;
  };

export interface VerifyNonNounLocalEvidenceCase {
  readonly rejectedCommandName: (typeof VERIFICATION_RUN_CLI_SURFACE.forbiddenRunCommandNames)[number];
}

export function arbitrarySafeFileScopeIdentity(): fc.Arbitrary<string> {
  return arbitrarySourceFilePath();
}

function fileScopeIdentityScenario(segments: fc.Arbitrary<string>): fc.Arbitrary<FileScopeIdentityScenario> {
  return fc.oneof(
    arbitrarySourceFilePath().map((path) => ({ input: path, normalized: path })),
    fc.tuple(segments, arbitrarySourceFilePath()).map(([segment, path]) => ({
      input: `${segment}/${path}`,
      normalized: `${segment}/${path}`,
    })),
    arbitrarySourceFilePath().map((path) => ({
      input: path.replaceAll(
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL,
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.WINDOWS,
      ),
      normalized: path,
    })),
  );
}

/** File-scope identities for a caller that hands the identity straight to the normalizer, with no argv parsing. */
export function arbitraryFileScopeIdentityScenario(): fc.Arbitrary<FileScopeIdentityScenario> {
  return fileScopeIdentityScenario(STATE_STORE_TEST_GENERATOR.scopeToken());
}

/** File-scope identities for a caller that passes the identity as its own argv element. */
export function arbitraryArgvSafeFileScopeIdentityScenario(): fc.Arbitrary<FileScopeIdentityScenario> {
  return fileScopeIdentityScenario(arbitraryArgvSafeToken());
}

export function arbitraryFileScopeCanonicalizationScenario(): fc.Arbitrary<FileScopeCanonicalizationScenario> {
  return arbitrarySafeFileScopeIdentity().map((path) => {
    const canonicalScope = [path, path].join(VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL);
    return {
      canonicalScope,
      equivalentScope: canonicalScope.replaceAll(
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL,
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.WINDOWS,
      ),
      mismatchedScope: [canonicalScope, path].join(
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL,
      ),
    };
  });
}

/**
 * One mapping case per scope type, keyed by the source-owned scope-type registry: a scope type the
 * registry gains without an entry here fails the type check, and `verifyScopeMappingCases`
 * enumerates the registry rather than naming its members.
 */
const SCOPE_MAPPING_CASE_BY_SCOPE_TYPE: Readonly<
  Record<VerifyScopeType, (fileIdentity: fc.Arbitrary<FileScopeIdentityScenario>) => VerifyScopeMappingCase>
> = {
  [VERIFY_SCOPE_TYPE.CHANGESET]: () => {
    const changeset = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.changesetScopeScenario());
    return {
      scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
      scope: `${changeset.range.base}${VERIFY_SCOPE_SEPARATOR}${changeset.range.head}`,
      range: changeset.range,
      changedPaths: changeset.changedPaths,
      expectedResolvedScope: changeset.resolvedPaths,
      expectedSubject: {
        kind: VERIFICATION_CONTEXT_SUBJECT_KIND.CHANGESET,
        base: changeset.range.base,
        head: changeset.range.head,
      },
    };
  },
  [VERIFY_SCOPE_TYPE.FILE]: (fileIdentity) => {
    const file = sampleVerifyTestValue(fileIdentity);
    return {
      scopeType: VERIFY_SCOPE_TYPE.FILE,
      scope: file.input,
      path: file.input,
      expectedResolvedScope: [file.normalized],
      expectedSubject: {
        kind: VERIFICATION_CONTEXT_SUBJECT_KIND.FILE,
        path: file.normalized,
      },
    };
  },
};

/**
 * The mapping case of every supported scope type. `fileIdentity` draws the file-scope identity; a
 * caller that hands the identity to a command parser as its own argv element passes
 * `arbitraryArgvSafeFileScopeIdentityScenario()`, and a direct caller takes the unrestricted default.
 */
export function verifyScopeMappingCases(
  fileIdentity: fc.Arbitrary<FileScopeIdentityScenario> = arbitraryFileScopeIdentityScenario(),
): readonly VerifyScopeMappingCase[] {
  return VERIFY_SCOPE_TYPES.map((scopeType) => SCOPE_MAPPING_CASE_BY_SCOPE_TYPE[scopeType](fileIdentity));
}

export function verifyNonNounLocalEvidenceCases(): readonly VerifyNonNounLocalEvidenceCase[] {
  return VERIFICATION_RUN_CLI_SURFACE.forbiddenRunCommandNames.map((rejectedCommandName) => ({
    rejectedCommandName,
  }));
}

export function arbitraryUnsafeFileScopeIdentity(): fc.Arbitrary<string> {
  return fc.oneof(
    arbitraryBlankArgument(),
    fc.constant(VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.CURRENT_DIRECTORY),
    arbitrarySourceFilePath().map((path) => posix.resolve(posix.sep, path)),
    fc.tuple(fc.constantFrom("C", "D"), arbitrarySourceFilePath()).map(([drive, path]) =>
      win32.join(`${drive}:\\`, path)
    ),
    arbitrarySourceFilePath().map(
      (path) => `${VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.PARENT_DIRECTORY.PREFIX}${path}`,
    ),
    fc.tuple(STATE_STORE_TEST_GENERATOR.scopeToken(), arbitrarySourceFilePath()).map(([segment, path]) =>
      [
        segment,
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.PARENT_DIRECTORY.SEGMENT,
        path,
      ].join(VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL)
    ),
  );
}

/**
 * The blank-argument domain: whitespace-only and empty strings a caller supplies when no real
 * `--input` source or `--run` token was given. The verify command trims and rejects these, so
 * the boundary tests explore the blank domain rather than asserting one hand-picked empty value.
 */
function arbitraryBlankArgument(): fc.Arbitrary<string> {
  return fc
    .array(fc.constantFrom(...BLANK_CHARACTERS), { minLength: 0, maxLength: BLANK_ARGUMENT_MAX })
    .map((characters) => characters.join(""));
}

/**
 * Build the `git diff --name-status -z <base>..<head>` stdout a changeset diff produces
 * for a set of modified paths, so a test can inject a realistic git response through the
 * git dependency and assert the changed-file scope the command derives from it. The status
 * marker and record separator are the source-owned git protocol constants of
 * `@/lib/git/name-status`; the paths are the generated domain the test explores.
 */
export function formatNameStatusZ(paths: readonly string[]): string {
  return paths.flatMap((path) => [GIT_MODIFY_STATUS_EXAMPLE, path]).join(GIT_NULL_RECORD_SEPARATOR);
}

/** One base-side path and the two head-side paths a rename and a copy of it produce. */
export interface VerifyNameStatusPaths {
  readonly sourcePath: string;
  readonly renamedPath: string;
  readonly copiedPath: string;
}

/** The four paths of a changeset that adds one, renames one to another, and deletes one. */
export interface VerifyMixedChangesetPaths {
  readonly added: string;
  readonly renamedFrom: string;
  readonly renamedTo: string;
  readonly deleted: string;
}

/** A name-status record of a rename or a copy: its status, then its base-side and head-side paths. */
export interface VerifyNameStatusTwoPathRecord {
  readonly status: string;
  readonly sourcePath: string;
  readonly targetPath: string;
}

/**
 * The null-delimited `--name-status` output of two-path records, as `git diff -z` with rename and copy
 * detection prints it. The rename and copy statuses come from `@/lib/git/name-status`; the paths are
 * the generated domain the test explores.
 */
export function formatTwoPathNameStatusZ(records: readonly VerifyNameStatusTwoPathRecord[]): string {
  return records
    .flatMap((record) => [record.status, record.sourcePath, record.targetPath])
    .map((field) => `${field}${GIT_NULL_RECORD_SEPARATOR}`)
    .join("");
}

/**
 * The verification types whose evidence a changeset-scoped run records: every type but `probe`, whose
 * protocol-root rule admits a first scope unit only in a file-scoped run on a `probe.md`.
 */
export type ChangesetEvidenceType = Exclude<VerifyVerificationType, typeof VERIFY_VERIFICATION_TYPE.PROBE>;

export const VERIFY_CHANGESET_EVIDENCE_TYPES: readonly ChangesetEvidenceType[] = Object.values(
  VERIFY_VERIFICATION_TYPE,
).filter((verificationType): verificationType is ChangesetEvidenceType =>
  verificationType !== VERIFY_VERIFICATION_TYPE.PROBE
);

/**
 * The verification types whose run `finish` seals with no scope or finding evidence: every type but
 * `probe`, which `finish` seals only once the run recorded an artifact and an assertion unit.
 */
export const VERIFY_EVIDENCE_FREE_SEALING_TYPES: readonly ChangesetEvidenceType[] = VERIFY_CHANGESET_EVIDENCE_TYPES;

/**
 * A valid scope unit of each verification type that a run may record as its first unit, given the
 * run's scope identity: a parentless, required audit unit whose subject is the run's scope identity
 * (the anchoring a file-scoped audit run demands of its root), a review unit, and a test module.
 */
const RUN_FIRST_SCOPE_UNIT: {
  readonly [Type in VerifyVerificationType]: (scopeIdentity: string) => fc.Arbitrary<object>;
} = {
  [VERIFY_VERIFICATION_TYPE.AUDIT]: (scopeIdentity) =>
    arbitraryAuditScopeUnit().map(({ parentUnitId: _parentUnitId, ...unit }) => ({
      ...unit,
      subject: scopeIdentity,
      coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
    })),
  [VERIFY_VERIFICATION_TYPE.REVIEW]: () => arbitraryReviewScopeUnit(),
  [VERIFY_VERIFICATION_TYPE.TEST]: () => fc.record({ [TEST_PAYLOAD_FIELD.MODULE_ID]: arbitraryTestFilePath() }),
  [VERIFY_VERIFICATION_TYPE.PROBE]: (scopeIdentity) =>
    fc.constant({
      [PROBE_PAYLOAD_FIELD.UNIT_KIND]: PROBE_UNIT_KIND.PROTOCOL,
      [PROBE_PAYLOAD_FIELD.SUBJECT]: scopeIdentity,
    }),
};

/**
 * A spelling of a product-relative path that names the same file: the path itself with one
 * current-directory segment inserted before one of its segments, so `src/a.ts` may be spelled
 * `./src/a.ts` or `src/./a.ts`. A current-directory segment names the directory that holds it, so
 * every spelling denotes the drawn path.
 */
function arbitraryEquivalentPathSpelling(path: string): fc.Arbitrary<string> {
  const separator = VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL;
  const segments = path.split(separator);
  return fc.integer({ min: 0, max: segments.length - 1 }).map((index) =>
    [
      ...segments.slice(0, index),
      VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.CURRENT_DIRECTORY,
      ...segments.slice(index),
    ].join(separator)
  );
}

/** The scope payloads and construction facts of one judged-paths case over a run's head commit. */
export interface JudgedPathsCase {
  /** A first scope unit whose judged paths name only the held file, spelled `heldSpelling`. */
  readonly heldPayload: JsonValue;
  /** A first scope unit whose judged paths name the held file and the absent file, in drawn order. */
  readonly absentPayload: JsonValue;
  /** The spelling the payloads use for the file the head commit holds. */
  readonly heldSpelling: string;
  /** A product-relative file distinct from the held file, which the head commit does not hold. */
  readonly absentPath: string;
  /** The entry index of the held file in `heldPayload`'s judged paths. */
  readonly heldOnlyIndex: number;
  /** The entry index of the held file in `absentPayload`'s judged paths. */
  readonly heldIndex: number;
  /** The entry index of the absent file in `absentPayload`'s judged paths. */
  readonly absentIndex: number;
}

/** A scope unit as a JSON payload carrying `judgedPaths` as its type-neutral judged-paths field. */
function scopeUnitWithJudgedPaths(unit: object, judgedPaths: readonly string[]): JsonValue {
  return JSON.parse(JSON.stringify({ ...unit, [VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS]: judgedPaths })) as JsonValue;
}

/**
 * A valid first scope unit of a run of `verificationType` whose scope identity is `scopeIdentity`,
 * carrying `judgedPaths` — files the run's head commit holds — as its judged-paths field.
 */
function arbitraryJudgedScopeUnit(
  verificationType: VerifyVerificationType,
  scopeIdentity: string,
  judgedPaths: readonly string[],
): fc.Arbitrary<JsonValue> {
  return RUN_FIRST_SCOPE_UNIT[verificationType](scopeIdentity).map((unit) =>
    scopeUnitWithJudgedPaths(unit, judgedPaths)
  );
}

/**
 * One judged-paths case for a run of `verificationType` whose scope identity is `scopeIdentity` and
 * whose head commit holds exactly the product-relative file `heldPath` among the paths drawn here.
 * Each payload is a valid first scope unit of the type carrying the type-neutral judged-paths field.
 */
function arbitraryJudgedPathsCase(
  verificationType: VerifyVerificationType,
  scopeIdentity: string,
  heldPath: string,
): fc.Arbitrary<JudgedPathsCase> {
  return fc
    .record({
      unit: RUN_FIRST_SCOPE_UNIT[verificationType](scopeIdentity),
      heldSpelling: arbitraryEquivalentPathSpelling(heldPath),
      absentPath: arbitrarySourceFilePath().filter((path) => path !== heldPath),
      absentFirst: fc.boolean(),
    })
    .map(({ unit, heldSpelling, absentPath, absentFirst }) => {
      const heldOnly = [heldSpelling];
      const judgedPaths = absentFirst ? [absentPath, heldSpelling] : [heldSpelling, absentPath];
      return {
        heldPayload: scopeUnitWithJudgedPaths(unit, heldOnly),
        absentPayload: scopeUnitWithJudgedPaths(unit, judgedPaths),
        heldSpelling,
        absentPath,
        heldOnlyIndex: heldOnly.indexOf(heldSpelling),
        heldIndex: judgedPaths.indexOf(heldSpelling),
        absentIndex: judgedPaths.indexOf(absentPath),
      };
    });
}

/**
 * One judged-deletions case for a run of `verificationType` whose scope identity is `scopeIdentity`
 * and whose change inventory lists exactly the product-relative file `deletedPath` as deleted
 * among the paths drawn here. Each payload is a valid first scope unit of the type carrying the
 * type-neutral judged-deletions field.
 */
export interface JudgedDeletionsCase {
  /** A payload whose judged deletions name only the deleted file. */
  readonly listedPayload: JsonValue;
  /** A payload whose judged deletions name the deleted file and a path the inventory does not list. */
  readonly unlistedPayload: JsonValue;
  /** The deleted file's spelling in `listedPayload`. */
  readonly deletedSpelling: string;
  /** The path in `unlistedPayload` that the inventory does not list. */
  readonly unlistedPath: string;
  /** The entry index of the deleted file in `listedPayload`'s judged deletions. */
  readonly listedIndex: number;
  /** The entry index of the deleted file in `unlistedPayload`'s judged deletions. */
  readonly deletedIndex: number;
  /** The entry index of the unlisted path in `unlistedPayload`'s judged deletions. */
  readonly unlistedIndex: number;
}

/** A scope unit as a JSON payload carrying `judgedDeletions` as its type-neutral judged-deletions field. */
function scopeUnitWithJudgedDeletions(unit: object, judgedDeletions: readonly string[]): JsonValue {
  return JSON.parse(
    JSON.stringify({ ...unit, [VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_DELETIONS]: judgedDeletions }),
  ) as JsonValue;
}

/**
 * A valid first scope unit of a run of `verificationType` whose scope identity is `scopeIdentity`,
 * carrying `judgedDeletions` as its judged-deletions field.
 */
function arbitraryJudgedDeletionsScopeUnit(
  verificationType: VerifyVerificationType,
  scopeIdentity: string,
  judgedDeletions: readonly string[],
): fc.Arbitrary<JsonValue> {
  return RUN_FIRST_SCOPE_UNIT[verificationType](scopeIdentity).map((unit) =>
    scopeUnitWithJudgedDeletions(unit, judgedDeletions)
  );
}

function arbitraryJudgedDeletionsCase(
  verificationType: VerifyVerificationType,
  scopeIdentity: string,
  deletedPath: string,
): fc.Arbitrary<JudgedDeletionsCase> {
  return fc
    .record({
      unit: RUN_FIRST_SCOPE_UNIT[verificationType](scopeIdentity),
      deletedSpelling: arbitraryEquivalentPathSpelling(deletedPath),
      unlistedPath: arbitrarySourceFilePath().filter((path) => path !== deletedPath),
      unlistedFirst: fc.boolean(),
    })
    .map(({ unit, deletedSpelling, unlistedPath, unlistedFirst }) => {
      const listed = [deletedSpelling];
      const judgedDeletions = unlistedFirst ? [unlistedPath, deletedSpelling] : [deletedSpelling, unlistedPath];
      return {
        listedPayload: scopeUnitWithJudgedDeletions(unit, listed),
        unlistedPayload: scopeUnitWithJudgedDeletions(unit, judgedDeletions),
        deletedSpelling,
        unlistedPath,
        listedIndex: listed.indexOf(deletedSpelling),
        deletedIndex: judgedDeletions.indexOf(deletedSpelling),
        unlistedIndex: judgedDeletions.indexOf(unlistedPath),
      };
    });
}

/**
 * The git change operations a changeset can contain, one per way a path's state differs between a
 * changeset's base and head: a path appears, a path's content changes, a path's file type changes, a
 * path disappears, a path moves, a path is duplicated while its source stays.
 */
export const VERIFY_CHANGE_OPERATION = {
  ADD: "add",
  MODIFY: "modify",
  TYPE_CHANGE: "type-change",
  DELETE: "delete",
  RENAME: "rename",
  COPY: "copy",
} as const;

export type VerifyChangeOperation = (typeof VERIFY_CHANGE_OPERATION)[keyof typeof VERIFY_CHANGE_OPERATION];

/** The two distinct product-relative paths a change operation acts on: the path it starts from and the path a move or copy produces. */
export interface VerifyChangeOperationPaths {
  readonly headBranch: string;
  readonly sourcePath: string;
  readonly targetPath: string;
}

/** A judged scope unit payload beside a terminal status the unit's verification type accepts for a run recording it. */
export interface JudgedEvidenceTerminalCase {
  readonly payload: JsonValue;
  readonly terminalStatus: string;
}

/**
 * A judged scope unit of a run of `verificationType` naming `judgedPaths`, with a terminal status
 * that type accepts for the run it opens: `rejected` for an audit run whose only unit is an
 * uncovered required coverage gap and for a review run, whose `rejected` status no recorded unit
 * conflicts with, and `failed` for a test run, whose runner vocabulary has no agentic disposition.
 */
function arbitraryJudgedEvidenceTerminalCase(
  verificationType: VerifyVerificationType,
  scopeIdentity: string,
  judgedPaths: readonly string[],
): fc.Arbitrary<JudgedEvidenceTerminalCase> {
  const unit: Readonly<Record<VerifyVerificationType, fc.Arbitrary<object>>> = {
    [VERIFY_VERIFICATION_TYPE.AUDIT]: arbitraryCoverageGapAuditScopeUnit().map(
      ({ parentUnitId: _parentUnitId, ...rest }) => ({
        ...rest,
        subject: scopeIdentity,
        coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
      }),
    ),
    [VERIFY_VERIFICATION_TYPE.REVIEW]: RUN_FIRST_SCOPE_UNIT[VERIFY_VERIFICATION_TYPE.REVIEW](scopeIdentity),
    [VERIFY_VERIFICATION_TYPE.TEST]: RUN_FIRST_SCOPE_UNIT[VERIFY_VERIFICATION_TYPE.TEST](scopeIdentity),
    [VERIFY_VERIFICATION_TYPE.PROBE]: RUN_FIRST_SCOPE_UNIT[VERIFY_VERIFICATION_TYPE.PROBE](scopeIdentity),
  };
  const terminalStatus: Readonly<Record<VerifyVerificationType, string>> = {
    [VERIFY_VERIFICATION_TYPE.AUDIT]: JOURNAL_RUN_STATE_STATUS.REJECTED,
    [VERIFY_VERIFICATION_TYPE.REVIEW]: JOURNAL_RUN_STATE_STATUS.REJECTED,
    [VERIFY_VERIFICATION_TYPE.TEST]: JOURNAL_RUN_STATE_STATUS.FAILED,
    [VERIFY_VERIFICATION_TYPE.PROBE]: JOURNAL_RUN_STATE_STATUS.FAILED,
  };
  return unit[verificationType].map((drawn) => ({
    payload: scopeUnitWithJudgedPaths(drawn, judgedPaths),
    terminalStatus: terminalStatus[verificationType],
  }));
}

/** A field of the expectations document. */
export type VerifyExpectationsField = (typeof VERIFY_EXPECTATIONS_FIELD)[keyof typeof VERIFY_EXPECTATIONS_FIELD];

/** The head branch and the three distinct product-relative paths a finish-reconciliation repository holds. */
export interface VerifyFinishRepositoryPaths {
  readonly headBranch: string;
  readonly sourcePath: string;
  readonly unchangedPath: string;
  readonly advancedPath: string;
}

/** The ways a declared additional path fails to be a product-relative path: it is absolute, or it climbs out of the product. */
const NON_PRODUCT_RELATIVE_PATH_PREFIXES = ["/", "../"] as const;

/**
 * The distinct ways a recorded change-inventory entry is malformed: an entry that is not a record
 * (one case per JSON value kind that is not an object), a record whose path is not a string, a
 * record whose change kind is not a string, and a record whose change kind is a string no declared
 * change kind names.
 */
export const VERIFY_INVENTORY_ENTRY_MALFORMATION = {
  NULL: "null",
  NUMBER: "number",
  STRING: "string",
  BOOLEAN: "boolean",
  ARRAY: "array",
  NON_STRING_PATH: "non-string-path",
  NON_STRING_KIND: "non-string-kind",
  UNKNOWN_KIND: "unknown-kind",
} as const;

export type VerifyInventoryEntryMalformation =
  (typeof VERIFY_INVENTORY_ENTRY_MALFORMATION)[keyof typeof VERIFY_INVENTORY_ENTRY_MALFORMATION];

const UNKNOWN_CHANGE_KIND_CHARACTERS = "abcdefghijklmnopqrstuvwxyz-";
const UNKNOWN_CHANGE_KIND_MAX_LENGTH = 12;

/** A `test` first scope unit whose read paths hold only product-relative files, and the paths it records. */
export interface TestReadPathsAcceptedCase {
  /** A valid `test` scope unit whose read paths spell each recorded file with a current-directory segment. */
  readonly payload: JsonValue;
  /** The product-relative files the payload names, in payload order, each in canonical spelling. */
  readonly recordedPaths: readonly string[];
}

/** A `test` first scope unit whose read paths violate the product-relative rule, and the field path a rejection names. */
export interface TestReadPathsRejectedCase {
  /** A `test` scope unit whose read paths are not all product-relative paths. */
  readonly payload: JsonValue;
  /** The field path segments of the failing read-path field or entry, as the producer reads them in `payload`. */
  readonly failingFieldPath: readonly string[];
  /** The field path of an entry that is product-relative and so is not named by the rejection, when one exists. */
  readonly conformingFieldPath: readonly string[] | undefined;
}

const MAX_READ_PATHS = 3;

function testScopeUnitWithReadPaths(moduleId: string, readPaths: JsonValue): JsonValue {
  return { [TEST_PAYLOAD_FIELD.MODULE_ID]: moduleId, [TEST_PAYLOAD_FIELD.READ_PATHS]: readPaths };
}

function arbitraryTestReadPathsAcceptedCase(): fc.Arbitrary<TestReadPathsAcceptedCase> {
  return fc
    .record({
      moduleId: arbitraryTestFilePath(),
      paths: fc.array(arbitrarySourceFilePath(), { maxLength: MAX_READ_PATHS }),
    })
    .chain(({ moduleId, paths }) =>
      fc.tuple(...paths.map((path) => arbitraryEquivalentPathSpelling(path))).map((spellings) => ({
        payload: testScopeUnitWithReadPaths(moduleId, spellings),
        recordedPaths: paths,
      }))
    );
}

/**
 * Read paths a `test` scope payload must refuse: a value that is not an array, or an array holding at
 * least one entry that is not a product-relative path — a non-string, an absolute path, or a path
 * escaping the product directory — beside a product-relative entry at a drawn position.
 */
function arbitraryTestReadPathsRejectedCase(): fc.Arbitrary<TestReadPathsRejectedCase> {
  const readPathsField = TEST_PAYLOAD_FIELD.READ_PATHS;
  const notAnArray = fc
    .tuple(arbitraryTestFilePath(), fc.oneof(arbitraryTestFilePath(), fc.integer(), fc.constant(null)))
    .map(([moduleId, value]) => ({
      payload: testScopeUnitWithReadPaths(moduleId, value),
      failingFieldPath: [readPathsField],
      conformingFieldPath: undefined,
    }));
  const badEntry = fc.oneof(arbitraryUnsafeFileScopeIdentity(), fc.integer());
  const badEntryAmongConforming = fc
    .record({
      moduleId: arbitraryTestFilePath(),
      conforming: arbitrarySourceFilePath(),
      bad: badEntry,
      badFirst: fc.boolean(),
    })
    .map(({ moduleId, conforming, bad, badFirst }) => {
      const entries = badFirst ? [bad, conforming] : [conforming, bad];
      return {
        payload: testScopeUnitWithReadPaths(moduleId, entries),
        failingFieldPath: [readPathsField, String(entries.indexOf(bad))],
        conformingFieldPath: [readPathsField, String(entries.indexOf(conforming))],
      };
    });
  return fc.oneof(notAnArray, badEntryAmongConforming);
}

export const VERIFY_TEST_GENERATOR = {
  testReadPathsAcceptedCase: arbitraryTestReadPathsAcceptedCase,
  testReadPathsRejectedCase: arbitraryTestReadPathsRejectedCase,
  verificationType: (): fc.Arbitrary<string> => fc.constantFrom(...VERIFY_VERIFICATION_TYPES),
  judgedPathsCase: (
    verificationType: VerifyVerificationType,
    scopeIdentity: string,
    heldPath: string,
  ): fc.Arbitrary<JudgedPathsCase> => arbitraryJudgedPathsCase(verificationType, scopeIdentity, heldPath),
  judgedDeletionsCase: (
    verificationType: VerifyVerificationType,
    scopeIdentity: string,
    deletedPath: string,
  ): fc.Arbitrary<JudgedDeletionsCase> => arbitraryJudgedDeletionsCase(verificationType, scopeIdentity, deletedPath),
  judgedDeletionsScopeUnit: (
    verificationType: VerifyVerificationType,
    scopeIdentity: string,
    judgedDeletions: readonly string[],
  ): fc.Arbitrary<JsonValue> => arbitraryJudgedDeletionsScopeUnit(verificationType, scopeIdentity, judgedDeletions),
  judgedEvidenceTerminalCase: (
    verificationType: VerifyVerificationType,
    scopeIdentity: string,
    judgedPaths: readonly string[],
  ): fc.Arbitrary<JudgedEvidenceTerminalCase> =>
    arbitraryJudgedEvidenceTerminalCase(verificationType, scopeIdentity, judgedPaths),
  judgedScopeUnit: (
    verificationType: VerifyVerificationType,
    scopeIdentity: string,
    judgedPaths: readonly string[],
  ): fc.Arbitrary<JsonValue> => arbitraryJudgedScopeUnit(verificationType, scopeIdentity, judgedPaths),
  /** A valid first scope unit of a run of `verificationType` whose payload names no judged file. */
  unjudgedScopeUnit: (verificationType: VerifyVerificationType, scopeIdentity: string): fc.Arbitrary<JsonValue> =>
    RUN_FIRST_SCOPE_UNIT[verificationType](scopeIdentity).map((unit) => JSON.parse(JSON.stringify(unit)) as JsonValue),
  // Draws the open complement of the supported scope types. The inherited-property branch keeps
  // prototype-chain names in the domain: a registry lookup written with `in` rather than
  // `Object.hasOwn` resolves them to inherited members, which arbitrary strings would not expose.
  unsupportedScopeType: (): fc.Arbitrary<string> =>
    fc
      .oneof(fc.constantFrom(...Object.getOwnPropertyNames(Object.prototype)), fc.string())
      .filter((value) => !SUPPORTED_SCOPE_TYPES.has(value)),
  changesetRef: (): fc.Arbitrary<string> => arbitraryArgvSafeToken(),
  changesetRange: (): fc.Arbitrary<{ readonly base: string; readonly head: string }> =>
    fc
      .tuple(VERIFY_TEST_GENERATOR.changesetRef(), VERIFY_TEST_GENERATOR.changesetRef())
      .filter(([base, head]) => base !== head)
      .map(([base, head]) => ({ base, head })),
  /**
   * The layout of a real repository whose changeset head is named by a branch rather than a commit:
   * the branch name, drawn from the changeset revision domain minus the `HEAD` name Git reserves,
   * and the product-relative file the head commit adds: a probe protocol path, so a file-scoped run of
   * every verification type, `probe` included, takes that file as its scope.
   */
  headCommitRepository: (): fc.Arbitrary<{ readonly headBranch: string; readonly filePath: string }> =>
    fc.record({
      headBranch: VERIFY_TEST_GENERATOR.changesetRef().filter((ref) => ref !== GIT_ROOT_COMMAND.HEAD),
      filePath: PROBE_TEST_GENERATOR.protocolPath(),
    }),
  /** The layout of a real repository for one change operation: the head branch and two distinct product-relative paths. */
  changeOperationPaths: (): fc.Arbitrary<VerifyChangeOperationPaths> =>
    fc.record({
      headBranch: VERIFY_TEST_GENERATOR.changesetRef().filter((ref) => ref !== GIT_ROOT_COMMAND.HEAD),
      sourcePath: arbitrarySourceFilePath(),
      targetPath: arbitrarySourceFilePath(),
    }).filter(({ sourcePath, targetPath }) => sourcePath !== targetPath),
  /** Three distinct product-relative paths: one base-side path and the two head-side paths a rename and a copy of it produce. */
  nameStatusPaths: (): fc.Arbitrary<VerifyNameStatusPaths> =>
    fc.uniqueArray(arbitrarySourceFilePath(), { minLength: 3, maxLength: 3 }).map((
      [sourcePath, renamedPath, copiedPath],
    ) => ({ sourcePath, renamedPath, copiedPath })),
  /** Four distinct product-relative paths of a changeset that adds one, renames one to another, and deletes one. */
  mixedChangesetPaths: (): fc.Arbitrary<VerifyMixedChangesetPaths> =>
    fc.uniqueArray(arbitrarySourceFilePath(), { minLength: 4, maxLength: 4 }).map((
      [added, renamedFrom, renamedTo, deleted],
    ) => ({ added, renamedFrom, renamedTo, deleted })),
  /**
   * The layout of a real repository for finish reconciliation: the head branch and three distinct
   * product-relative paths — the one the changeset changes, one both commits hold unchanged, and one
   * a later commit on the head adds.
   */
  finishRepository: (): fc.Arbitrary<VerifyFinishRepositoryPaths> =>
    fc.record({
      headBranch: VERIFY_TEST_GENERATOR.changesetRef().filter((ref) => ref !== GIT_ROOT_COMMAND.HEAD),
      paths: fc.uniqueArray(arbitrarySourceFilePath(), { minLength: 3, maxLength: 3 }),
    }).map(({ headBranch, paths }) => ({
      headBranch,
      sourcePath: paths[0] ?? "",
      unchangedPath: paths[1] ?? "",
      advancedPath: paths[2] ?? "",
    })),
  /**
   * A recorded expectations value that violates the expectations-document rule on `field` alone: an
   * unsupported schema version for the schema-version field, a non-array value for the additional
   * paths field, with every other field well formed.
   */
  malformedExpectationsOn: (field: VerifyExpectationsField): fc.Arbitrary<JsonValue> => {
    const unsupportedSchemaVersion = fc.oneof(
      fc.integer().filter((version) => version !== VERIFY_EXPECTATIONS_SCHEMA_VERSION),
      fc.string(),
    );
    const nonArrayPaths = fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.dictionary(fc.string(), fc.string()));
    return field === VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION
      ? unsupportedSchemaVersion.map((version) => ({
        [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: version,
        [VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS]: [],
      }))
      : nonArrayPaths.map((paths) => ({
        [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION,
        [VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS]: paths,
      }));
  },
  /** A recorded expectations value that is not an object: an array, a string, a number, a boolean, or null. */
  nonObjectExpectations: (): fc.Arbitrary<JsonValue> =>
    VERIFY_TEST_GENERATOR.nonObjectJsonDocument().map((document) => JSON.parse(document) as JsonValue),
  /** A recorded change-inventory entry carrying a path and a change kind the declared change kinds do not name. */
  unknownChangeKindEntry: (): fc.Arbitrary<{ readonly path: string; readonly changeKind: string }> => {
    const declaredKinds: readonly string[] = Object.values(VERIFY_CHANGE_KIND);
    return fc.record({
      path: arbitrarySourceFilePath(),
      changeKind: fc
        .array(fc.constantFrom(...UNKNOWN_CHANGE_KIND_CHARACTERS), {
          minLength: 1,
          maxLength: UNKNOWN_CHANGE_KIND_MAX_LENGTH,
        })
        .map((characters) => characters.join(""))
        .filter((kind) => !declaredKinds.includes(kind)),
    });
  },
  /** A recorded change-inventory entry malformed in exactly the way `malformation` names; every other part of the entry is well-formed. */
  malformedChangeInventoryEntry: (malformation: VerifyInventoryEntryMalformation): fc.Arbitrary<JsonValue> => {
    const declaredKinds = fc.constantFrom(...Object.values(VERIFY_CHANGE_KIND));
    const nonString = fc.oneof(fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }));
    switch (malformation) {
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.NULL:
        return fc.constant(null);
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.NUMBER:
        return fc.integer();
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.STRING:
        return arbitrarySourceFilePath();
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.BOOLEAN:
        return fc.boolean();
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.ARRAY:
        return fc.array(arbitrarySourceFilePath(), { minLength: 1, maxLength: 2 });
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.NON_STRING_PATH:
        return fc.record({ path: nonString, changeKind: declaredKinds });
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.NON_STRING_KIND:
        return fc.record({ path: arbitrarySourceFilePath(), changeKind: nonString });
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.UNKNOWN_KIND:
        return VERIFY_TEST_GENERATOR.unknownChangeKindEntry();
    }
  },
  /** A product-relative path distinct from `heldPath`, the path the head commit holds. */
  absentProductPath: (heldPath: string): fc.Arbitrary<string> =>
    arbitrarySourceFilePath().filter((path) => path !== heldPath),
  /** A path that is not product-relative: absolute, or climbing out of the product. */
  nonProductRelativePath: (): fc.Arbitrary<string> =>
    fc.tuple(fc.constantFrom(...NON_PRODUCT_RELATIVE_PATH_PREFIXES), arbitrarySourceFilePath()).map((
      [prefix, path],
    ) => `${prefix}${path}`),
  /** A JSON document that is not an object: an array, a string, a number, a boolean, or null. */
  nonObjectJsonDocument: (): fc.Arbitrary<string> =>
    fc.oneof(fc.array(fc.string()), fc.string(), fc.integer(), fc.boolean(), fc.constant(null)).map((value) =>
      JSON.stringify(value)
    ),
  /** A schema version other than the supported one: any integer except it, or a non-integer value. */
  unsupportedExpectationsSchemaVersion: (supportedVersion: number): fc.Arbitrary<JsonValue> =>
    fc.oneof(
      fc.integer().filter((version) => version !== supportedVersion),
      fc.string(),
      fc.boolean(),
      fc.constant(null),
    ),
  /** An `additionalPaths` value that is not an array: a string, a number, a boolean, or an object. */
  nonArrayAdditionalPaths: (): fc.Arbitrary<JsonValue> =>
    fc.oneof(
      fc.string(),
      fc.integer(),
      fc.boolean(),
      fc.dictionary(fc.string(), fc.string()),
    ),
  /** An `additionalPaths` array that carries at least one entry that is not a string. */
  additionalPathsWithNonStringEntry: (): fc.Arbitrary<JsonValue> =>
    fc.tuple(
      fc.array(arbitrarySourceFilePath(), { maxLength: 2 }),
      fc.oneof(fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 })),
      fc.array(arbitrarySourceFilePath(), { maxLength: 2 }),
    ).map(([before, entry, after]) => [...before, entry, ...after]),
  changesetScopeScenario: (): fc.Arbitrary<{
    readonly range: { readonly base: string; readonly head: string };
    readonly changedPaths: readonly string[];
    readonly resolvedPaths: readonly string[];
  }> =>
    fc.record({
      range: VERIFY_TEST_GENERATOR.changesetRange(),
      changedPaths: fc.uniqueArray(arbitrarySourceFilePath(), {
        minLength: CHANGED_PATH_MIN,
        maxLength: CHANGED_PATH_MAX,
      }),
    }).map(({ range, changedPaths }) => ({
      range,
      changedPaths,
      resolvedPaths: [...changedPaths].sort(compareCodeUnits),
    })),
  distinctChangesetRanges: (): fc.Arbitrary<{
    readonly first: { readonly base: string; readonly head: string };
    readonly second: { readonly base: string; readonly head: string };
  }> =>
    fc
      .tuple(VERIFY_TEST_GENERATOR.changesetRange(), VERIFY_TEST_GENERATOR.changesetRange())
      .filter(([first, second]) => first.base !== second.base || first.head !== second.head)
      .map(([first, second]) => ({ first, second })),
  runLocatorScenario: (): fc.Arbitrary<{
    readonly verificationType: string;
    readonly range: { readonly base: string; readonly head: string };
    readonly scopeIdentity: string;
  }> =>
    fc.record({
      verificationType: VERIFY_TEST_GENERATOR.verificationType(),
      range: VERIFY_TEST_GENERATOR.changesetRange(),
    }).map(({ verificationType, range }) => ({
      verificationType,
      range,
      scopeIdentity: `${range.base}${VERIFY_SCOPE_SEPARATOR}${range.head}`,
    })),
  malformedChangesetScope: (): fc.Arbitrary<string> => STATE_STORE_TEST_GENERATOR.scopeToken(),
  overlappingChangesetScope: (): fc.Arbitrary<string> =>
    fc
      .tuple(STATE_STORE_TEST_GENERATOR.scopeToken(), STATE_STORE_TEST_GENERATOR.scopeToken())
      .map(([base, head]) => `${base}${VERIFY_SCOPE_SEPARATOR}${VERIFY_SCOPE_SEPARATOR.slice(0, 1)}${head}`),
  runToken: (): fc.Arbitrary<string> => STATE_STORE_TEST_GENERATOR.runToken(),
  blankInputSource: (): fc.Arbitrary<string> => arbitraryBlankArgument(),
  blankRunToken: (): fc.Arbitrary<string> => arbitraryBlankArgument(),
  launchedAt: (): fc.Arbitrary<Date> =>
    fc.date({
      min: new Date("2026-01-01T00:00:00.000Z"),
      max: new Date("2026-12-31T23:59:59.999Z"),
      noInvalidDate: true,
    }),
  inputPayload: (): fc.Arbitrary<Record<string, string>> =>
    fc.dictionary(STATE_STORE_TEST_GENERATOR.scopeToken(), STATE_STORE_TEST_GENERATOR.scopeToken(), {
      minKeys: 1,
      maxKeys: 4,
    }),
  changedPaths: (): fc.Arbitrary<readonly string[]> =>
    fc.uniqueArray(arbitrarySourceFilePath(), { minLength: CHANGED_PATH_MIN, maxLength: CHANGED_PATH_MAX }),
  changedPathsPair: (): fc.Arbitrary<{ readonly first: readonly string[]; readonly second: readonly string[] }> =>
    fc
      .tuple(
        fc.uniqueArray(arbitrarySourceFilePath(), { minLength: CHANGED_PATH_MIN, maxLength: CHANGED_PATH_MAX }),
        fc.uniqueArray(arbitrarySourceFilePath(), { minLength: CHANGED_PATH_MIN, maxLength: CHANGED_PATH_MAX }),
      )
      .filter(([first, second]) =>
        [...first].sort(compareCodeUnits).join() !== [...second].sort(compareCodeUnits).join()
      )
      .map(([first, second]) => ({ first, second })),
  changesetChangedPathsPair: (): fc.Arbitrary<{
    readonly range: { readonly base: string; readonly head: string };
    readonly paths: { readonly first: readonly string[]; readonly second: readonly string[] };
  }> =>
    fc.record({
      range: VERIFY_TEST_GENERATOR.changesetRange(),
      paths: VERIFY_TEST_GENERATOR.changedPathsPair(),
    }),
  idempotencyKey: (): fc.Arbitrary<string> => STATE_STORE_TEST_GENERATOR.scopeToken(),
  idempotencyKeyPair: (): fc.Arbitrary<{ readonly first: string; readonly second: string }> =>
    idempotencyKeyPair(STATE_STORE_TEST_GENERATOR.scopeToken()),
  /** An idempotency key for a caller that passes it as its own argv element to a command parser. */
  argvIdempotencyKey: (): fc.Arbitrary<string> => arbitraryArgvSafeToken(),
  /** Two idempotency keys for a caller that passes each as its own argv element to a command parser. */
  argvIdempotencyKeyPair: (): fc.Arbitrary<{ readonly first: string; readonly second: string }> =>
    idempotencyKeyPair(arbitraryArgvSafeToken()),
  blankIdempotencyKey: (): fc.Arbitrary<string> => arbitraryBlankArgument(),
  blankPayloadSource: (): fc.Arbitrary<string> => arbitraryBlankArgument(),
  reviewFinding: (): fc.Arbitrary<ReviewFinding> => arbitraryReviewFinding(),
  reviewTerminalStatus: (): fc.Arbitrary<string> => fc.constantFrom(...REVIEW_TERMINAL_STATUSES),
  distinctReviewTerminalStatuses: (): fc.Arbitrary<{ readonly first: string; readonly second: string }> =>
    fc
      .tuple(fc.constantFrom(...REVIEW_TERMINAL_STATUSES), fc.constantFrom(...REVIEW_TERMINAL_STATUSES))
      .filter(([first, second]) => first !== second)
      .map(([first, second]) => ({ first, second })),
  invalidTerminalStatus: (): fc.Arbitrary<string> =>
    STATE_STORE_TEST_GENERATOR.scopeToken().filter((value) => !TERMINAL_STATUSES.includes(value)),
  blankTerminalStatus: (): fc.Arbitrary<string> => arbitraryBlankArgument(),
  reviewFindingBatch: (): fc.Arbitrary<readonly FindingWithKey[]> =>
    fc.uniqueArray(
      fc.record({ finding: arbitraryDefectReviewFinding(), idempotencyKey: STATE_STORE_TEST_GENERATOR.scopeToken() }),
      { selector: (entry) => entry.idempotencyKey, minLength: FINDING_BATCH_MIN, maxLength: FINDING_BATCH_MAX },
    ),
  mixedDispositionReviewFindingBatches: (): fc.Arbitrary<MixedDispositionReviewFindingBatches> =>
    fc
      .uniqueArray(
        fc.record({
          finding: fc.oneof(arbitraryDefectReviewFinding(), arbitraryFiledReviewFinding()),
          idempotencyKey: STATE_STORE_TEST_GENERATOR.scopeToken(),
        }),
        {
          selector: (entry) => entry.idempotencyKey,
          minLength: FINDING_BATCH_MIN + FINDING_BATCH_MIN,
          maxLength: FINDING_BATCH_MAX + FINDING_BATCH_MAX,
        },
      )
      .filter((entries) =>
        entries.some((entry) => DEFECT_REVIEW_FINDING_DISPOSITIONS.includes(entry.finding.finding.disposition))
        && entries.some((entry) => !DEFECT_REVIEW_FINDING_DISPOSITIONS.includes(entry.finding.finding.disposition))
      )
      .map((entries) => ({
        defects: entries.filter((entry) =>
          DEFECT_REVIEW_FINDING_DISPOSITIONS.includes(entry.finding.finding.disposition)
        ),
        filed: entries.filter((entry) =>
          !DEFECT_REVIEW_FINDING_DISPOSITIONS.includes(entry.finding.finding.disposition)
        ),
      })),
  filedReviewFindingBatch: (): fc.Arbitrary<readonly FindingWithKey[]> =>
    fc.uniqueArray(
      fc.record({
        finding: arbitraryFiledReviewFinding(),
        idempotencyKey: STATE_STORE_TEST_GENERATOR.scopeToken(),
      }),
      { selector: (entry) => entry.idempotencyKey, minLength: FINDING_BATCH_MIN, maxLength: FINDING_BATCH_MAX },
    ),
  unanchoredReviewFindingBatch: (): fc.Arbitrary<readonly FindingWithKey[]> =>
    fc
      .tuple(
        arbitraryUnanchoredReviewFinding().filter((finding) => finding.path !== undefined),
        arbitraryUnanchoredReviewFinding().filter((finding) => finding.path === undefined),
        fc.uniqueArray(STATE_STORE_TEST_GENERATOR.scopeToken(), { minLength: 2, maxLength: 2 }),
      )
      .map(([pathed, pathless, keys]) => [
        { finding: pathed, idempotencyKey: keys[0] },
        { finding: pathless, idempotencyKey: keys[1] },
      ]),
  anchoredReviewFinding: (): fc.Arbitrary<ReviewFinding> => arbitraryAnchoredReviewFinding(),
  unanchoredReviewFinding: (): fc.Arbitrary<ReviewFinding> => arbitraryUnanchoredReviewFinding(),
  defectReviewFinding: (): fc.Arbitrary<ReviewFinding> => arbitraryDefectReviewFinding(),
  filedReviewFinding: (): fc.Arbitrary<ReviewFinding> => arbitraryFiledReviewFinding(),
  reviewFindingAnchorVariants: (): fc.Arbitrary<readonly ReviewFinding[]> =>
    fc.tuple(
      arbitraryLineReviewFinding(),
      arbitraryProviderPositionReviewFinding(),
      arbitraryProviderLineAndPositionReviewFinding(),
    ),
  reviewFindingDisplayVariantPair: (): fc.Arbitrary<{
    readonly base: ReviewFinding;
    readonly variant: ReviewFinding;
  }> => arbitraryReviewFindingDisplayVariantPair(),
  reviewFindingSideDivergentPair: (): fc.Arbitrary<ReviewFindingAxisPair> => arbitraryReviewFindingSideDivergentPair(),
  reviewFindingPathDivergentPair: (): fc.Arbitrary<ReviewFindingAxisPair> => arbitraryReviewFindingPathDivergentPair(),
  reviewFindingSummaryDivergentPair: (): fc.Arbitrary<ReviewFindingAxisPair> =>
    arbitraryReviewFindingSummaryDivergentPair(),
  reviewFindingShapeDivergentPair: (): fc.Arbitrary<ReviewFindingAxisPair> =>
    arbitraryReviewFindingShapeDivergentPair(),
  reviewFindingChangesetNamedPathDivergentPair: (): fc.Arbitrary<ReviewFindingAxisPair> =>
    arbitraryChangesetNamedPathDivergentPair(),
  changesetFindingDisplayVariantPair: (): fc.Arbitrary<{
    readonly base: ReviewFinding;
    readonly variant: ReviewFinding;
  }> => arbitraryChangesetFindingDisplayVariantPair(),
  reviewScopeUnitDisplayVariantPair: (): fc.Arbitrary<{
    readonly base: ReviewScopeUnit;
    readonly variant: ReviewScopeUnit;
  }> => arbitraryReviewScopeUnitDisplayVariantPair(),
  reviewScopeUnitSideDivergentPair: (): fc.Arbitrary<{
    readonly base: ReviewScopeUnit;
    readonly divergent: ReviewScopeUnit;
  }> => arbitraryReviewScopeUnitSideDivergentPair(),
  reviewScopeUnitPathDivergentPair: (): fc.Arbitrary<{
    readonly base: ReviewScopeUnit;
    readonly divergent: ReviewScopeUnit;
  }> => arbitraryReviewScopeUnitPathDivergentPair(),
  reviewRunSetScenario: (): fc.Arbitrary<ReviewRunSetScenario> => arbitraryReviewRunSetScenario(),
  invalidReviewFinding: (): fc.Arbitrary<unknown> =>
    fc.oneof(
      fc.constant(null),
      fc.integer(),
      fc.array(STATE_STORE_TEST_GENERATOR.scopeToken()),
      fc.record({ path: arbitrarySourceFilePath(), body: STATE_STORE_TEST_GENERATOR.scopeToken() }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        originalCommit: STATE_STORE_TEST_GENERATOR.headSha(),
        diffHunk: STATE_STORE_TEST_GENERATOR.scopeToken(),
        body: STATE_STORE_TEST_GENERATOR.scopeToken(),
        line: fc.integer({ min: 1 }),
      }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        originalCommit: STATE_STORE_TEST_GENERATOR.headSha(),
        diffHunk: STATE_STORE_TEST_GENERATOR.scopeToken(),
        body: STATE_STORE_TEST_GENERATOR.scopeToken(),
        finding: fc.record({
          disposition: arbitraryNonDisposition(),
          summary: STATE_STORE_TEST_GENERATOR.scopeToken(),
        }),
        line: fc.integer({ min: 1 }),
      }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        originalCommit: STATE_STORE_TEST_GENERATOR.headSha(),
        diffHunk: STATE_STORE_TEST_GENERATOR.scopeToken(),
        body: STATE_STORE_TEST_GENERATOR.scopeToken(),
        finding: fc.record({
          disposition: fc.constantFrom(...REVIEW_FINDING_DISPOSITIONS),
          summary: fc.constant(EMPTY_SUMMARY),
        }),
        line: fc.integer({ min: 1 }),
      }),
      fc.constantFrom(...REFUSED_CARRIER_CASES).chain(arbitraryReviewFindingWithRefusedCarrier),
      arbitraryReviewFindingWithoutBaseRefEvidence(),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        originalCommit: STATE_STORE_TEST_GENERATOR.headSha(),
        diffHunk: STATE_STORE_TEST_GENERATOR.scopeToken(),
        body: STATE_STORE_TEST_GENERATOR.scopeToken(),
        finding: arbitraryReviewFindingMetadata(),
      }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        originalCommit: STATE_STORE_TEST_GENERATOR.headSha(),
        diffHunk: STATE_STORE_TEST_GENERATOR.scopeToken(),
        body: STATE_STORE_TEST_GENERATOR.scopeToken(),
        finding: arbitraryReviewFindingMetadata(),
        line: fc.constant(0),
      }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        originalCommit: STATE_STORE_TEST_GENERATOR.headSha(),
        diffHunk: STATE_STORE_TEST_GENERATOR.scopeToken(),
        body: STATE_STORE_TEST_GENERATOR.scopeToken(),
        finding: arbitraryReviewFindingMetadata(),
        line: fc.integer({ min: 1 }),
        providerIdentity: fc.integer(),
      }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        originalCommit: STATE_STORE_TEST_GENERATOR.headSha(),
        diffHunk: STATE_STORE_TEST_GENERATOR.scopeToken(),
        body: STATE_STORE_TEST_GENERATOR.scopeToken(),
        finding: arbitraryReviewFindingMetadata(),
        line: fc.integer({ min: 1 }),
        providerIdentity: fc.constant(EMPTY_REVIEW_BODY),
      }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        originalCommit: STATE_STORE_TEST_GENERATOR.headSha(),
        diffHunk: STATE_STORE_TEST_GENERATOR.scopeToken(),
        body: STATE_STORE_TEST_GENERATOR.scopeToken(),
        finding: arbitraryReviewFindingMetadata(),
        line: fc.integer({ min: 1 }),
        url: fc.constant(EMPTY_REVIEW_BODY),
      }),
    ),
  reviewScopeUnit: (): fc.Arbitrary<ReviewScopeUnit> => arbitraryReviewScopeUnit(),
  auditScopeUnit: (): fc.Arbitrary<AuditScopeUnit> => arbitraryAuditScopeUnit(),
  auditScopeUnitWithoutOptionalFields: (): fc.Arbitrary<AuditScopeUnit> =>
    arbitraryAuditScopeUnitWithoutOptionalFields(),
  invalidAuditScopeUnit: (): fc.Arbitrary<unknown> =>
    fc.oneof(
      fc.constant(null),
      fc.integer(),
      fc.array(STATE_STORE_TEST_GENERATOR.scopeToken()),
      arbitraryAuditScopeUnit().map(({ unitId: _unitId, ...unit }) => unit),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        auditClass: AUDIT_CLASS.IMPLEMENTATION,
        auditKind: AUDIT_KIND.SKILL,
      })),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        auditClass: AUDIT_CLASS.INSTRUCTIONS,
        auditKind: AUDIT_KIND.CODE,
      })),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        auditClass: AUDIT_CLASS.SPEC,
        auditKind: AUDIT_KIND.SKILL,
      })),
      arbitraryAuditScopeUnit().chain((unit) =>
        STATE_STORE_TEST_GENERATOR.scopeToken().filter(
          (value) => !(AUDIT_COVERAGE_STATUSES as readonly string[]).includes(value),
        ).map((coverageStatus) => ({
          ...unit,
          coverageStatus,
        }))
      ),
      arbitraryAuditScopeUnit().chain((unit) =>
        fc.integer().map((parentUnitId) => ({
          ...unit,
          parentUnitId,
        }))
      ),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        parentUnitId: unit.unitId,
      })),
      arbitraryAuditScopeUnit().chain((unit) =>
        arbitraryAuditProducerProvenance().map((producerProvenance) => ({
          ...unit,
          auditKind: AUDIT_KIND.COVERAGE_GAP,
          producerProvenance,
        }))
      ),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        auditKind: AUDIT_KIND.COVERAGE_GAP,
        coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED,
        producerProvenance: undefined,
      })),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        auditKind: AUDIT_KIND.COVERAGE_GAP,
        coverageStatus: AUDIT_COVERAGE_STATUS.NOT_APPLICABLE,
        producerProvenance: undefined,
      })),
    ),
  invalidReviewScopeUnit: (): fc.Arbitrary<unknown> =>
    fc.oneof(
      fc.constant(null),
      fc.integer(),
      fc.array(STATE_STORE_TEST_GENERATOR.scopeToken()),
      fc.record({ path: arbitrarySourceFilePath(), commit: STATE_STORE_TEST_GENERATOR.headSha() }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        commit: STATE_STORE_TEST_GENERATOR.headSha(),
        coverageState: STATE_STORE_TEST_GENERATOR.scopeToken().filter(
          (value) => !(REVIEW_SCOPE_COVERAGE_STATES as readonly string[]).includes(value),
        ),
      }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        commit: STATE_STORE_TEST_GENERATOR.headSha(),
        coverageState: fc.constantFrom(...REVIEW_SCOPE_COVERAGE_STATES),
        position: fc.constant(0),
      }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        commit: STATE_STORE_TEST_GENERATOR.headSha(),
        coverageState: fc.constantFrom(...REVIEW_SCOPE_COVERAGE_STATES),
        providerIdentity: fc.integer(),
      }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        commit: STATE_STORE_TEST_GENERATOR.headSha(),
        coverageState: fc.constantFrom(...REVIEW_SCOPE_COVERAGE_STATES),
        providerIdentity: fc.constant(EMPTY_REVIEW_BODY),
      }),
      fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...REVIEW_ANCHOR_SIDES),
        commit: STATE_STORE_TEST_GENERATOR.headSha(),
        coverageState: fc.constantFrom(...REVIEW_SCOPE_COVERAGE_STATES),
        url: fc.constant(EMPTY_REVIEW_BODY),
      }),
    ),
  reviewTerminalMetadataVariants: (): fc.Arbitrary<readonly ReviewTerminalMetadata[]> =>
    fc.tuple(
      arbitraryReviewTerminalMetadata(REVIEW_TERMINAL_STATE.APPROVED),
      arbitraryReviewTerminalMetadataWithProvider(REVIEW_TERMINAL_STATE.APPROVED),
      arbitraryReviewTerminalMetadata(REVIEW_TERMINAL_STATE.CHANGES_REQUESTED),
      arbitraryReviewTerminalMetadata(REVIEW_TERMINAL_STATE.COMMENTED),
    ),
  reviewTerminalMetadataForState: (state: ReviewTerminalState): fc.Arbitrary<ReviewTerminalMetadata> =>
    arbitraryReviewTerminalMetadata(state),
  findingReviewScopeUnit: (): fc.Arbitrary<ReviewScopeUnit> =>
    arbitraryReviewScopeUnit().map((unit) => ({ ...unit, coverageState: REVIEW_SCOPE_COVERAGE_STATE.FINDING })),
  reviewApprovedTerminalMetadata: (): fc.Arbitrary<ReviewTerminalMetadata> =>
    arbitraryReviewTerminalMetadata(REVIEW_TERMINAL_STATE.APPROVED),
  reviewApprovedTerminalMetadataWithProvider: (): fc.Arbitrary<ReviewTerminalMetadata> =>
    arbitraryReviewTerminalMetadataWithProvider(REVIEW_TERMINAL_STATE.APPROVED),
  reviewChangesRequestedTerminalMetadata: (): fc.Arbitrary<ReviewTerminalMetadata> =>
    arbitraryReviewTerminalMetadata(REVIEW_TERMINAL_STATE.CHANGES_REQUESTED),
  reviewCommentedTerminalMetadata: (): fc.Arbitrary<ReviewTerminalMetadata> =>
    arbitraryReviewTerminalMetadata(REVIEW_TERMINAL_STATE.COMMENTED),
  invalidReviewTerminalMetadata: (): fc.Arbitrary<unknown> =>
    fc.oneof(
      fc.constant(null),
      fc.integer(),
      fc.array(STATE_STORE_TEST_GENERATOR.scopeToken()),
      fc.record({ actor: STATE_STORE_TEST_GENERATOR.scopeToken(), body: STATE_STORE_TEST_GENERATOR.scopeToken() }),
      fc.record({
        actor: STATE_STORE_TEST_GENERATOR.scopeToken(),
        state: STATE_STORE_TEST_GENERATOR.scopeToken().filter(
          (value) => !(Object.values(REVIEW_TERMINAL_STATE) as readonly string[]).includes(value),
        ),
        body: STATE_STORE_TEST_GENERATOR.scopeToken(),
        submittedAt: VERIFY_TEST_GENERATOR.launchedAt().map((date) => date.toISOString()),
        commit: STATE_STORE_TEST_GENERATOR.headSha(),
      }),
      fc.record({
        actor: STATE_STORE_TEST_GENERATOR.scopeToken(),
        state: fc.constantFrom(...Object.values(REVIEW_TERMINAL_STATE)),
        body: fc.constant(EMPTY_REVIEW_BODY),
        submittedAt: VERIFY_TEST_GENERATOR.launchedAt().map((date) => date.toISOString()),
        commit: STATE_STORE_TEST_GENERATOR.headSha(),
        url: fc.integer(),
      }),
      fc.record({
        actor: STATE_STORE_TEST_GENERATOR.scopeToken(),
        state: fc.constantFrom(...Object.values(REVIEW_TERMINAL_STATE)),
        body: fc.constant(EMPTY_REVIEW_BODY),
        submittedAt: VERIFY_TEST_GENERATOR.launchedAt().map((date) => date.toISOString()),
        commit: STATE_STORE_TEST_GENERATOR.headSha(),
        providerIdentity: fc.constant(EMPTY_REVIEW_BODY),
      }),
      fc.record({
        actor: STATE_STORE_TEST_GENERATOR.scopeToken(),
        state: fc.constantFrom(...Object.values(REVIEW_TERMINAL_STATE)),
        body: fc.constant(EMPTY_REVIEW_BODY),
        submittedAt: VERIFY_TEST_GENERATOR.launchedAt().map((date) => date.toISOString()),
        commit: STATE_STORE_TEST_GENERATOR.headSha(),
        url: fc.constant(EMPTY_REVIEW_BODY),
      }),
    ),
  scopePayload: (): fc.Arbitrary<ReviewScopeUnit> => arbitraryReviewScopeUnit(),
  unsupportedVerificationType: (): fc.Arbitrary<string> =>
    STATE_STORE_TEST_GENERATOR.scopeToken().filter((value) => !VERIFY_VERIFICATION_TYPES.includes(value)),
  changeIdentity: (): fc.Arbitrary<string> =>
    arbitraryChangeIdentityParts().map(({ owner, repository, number }) =>
      composeChangeIdentity(owner, repository, String(number))
    ),
  nonCanonicalChangeIdentity: (): fc.Arbitrary<string> => arbitraryNonCanonicalChangeIdentity(),
  verifier: (): fc.Arbitrary<VerifierIdentity> => arbitraryVerifier(),
  invalidVerifier: (): fc.Arbitrary<VerifierIdentity> =>
    arbitraryInvalidVerifier(STATE_STORE_TEST_GENERATOR.scopeToken()),
  /** A Verifier whose kind lies outside the supported kinds, for a caller that passes `kind:id` as its own argv element to a command parser. */
  argvInvalidVerifier: (): fc.Arbitrary<VerifierIdentity> => arbitraryInvalidVerifier(arbitraryArgvSafeToken()),
  /** A supported-kind Verifier whose id is the empty string. */
  emptyIdVerifier: (): fc.Arbitrary<VerifierIdentity> => arbitraryEmptyIdVerifier(),
  /** A supported-kind Verifier whose id is one or more whitespace characters and nothing else. */
  whitespaceOnlyIdVerifier: (): fc.Arbitrary<VerifierIdentity> => arbitraryWhitespaceOnlyIdVerifier(),
} as const;

/** The Verifier a run is started with: its kind and its id. */
export interface VerifierIdentity {
  readonly kind: string;
  readonly id: string;
}

const EMPTY_VERIFIER_ID = "";

/** The `<kind>:<id>` operand that supplies the given Verifier to `spx verification run start --verifier`. */
export function composeVerifierOperand(verifier: VerifierIdentity): string {
  return `${verifier.kind}${VERIFIER_OPERAND_SEPARATOR}${verifier.id}`;
}

function arbitraryVerifier(): fc.Arbitrary<VerifierIdentity> {
  return fc.record({
    kind: fc.constantFrom(...Object.values(VERIFY_VERIFIER_KIND)),
    id: STATE_STORE_TEST_GENERATOR.scopeToken(),
  });
}

const VERIFIER_ID_WHITESPACE_CHARACTERS = [" ", "\t", "\n", "\r", "\u00a0", "\u2003"] as const;
const VERIFIER_ID_WHITESPACE_MAX_LENGTH = 12;

function arbitraryEmptyIdVerifier(): fc.Arbitrary<VerifierIdentity> {
  return fc.record({
    kind: fc.constantFrom(...Object.values(VERIFY_VERIFIER_KIND)),
    id: fc.constant(EMPTY_VERIFIER_ID),
  });
}

function arbitraryWhitespaceOnlyIdVerifier(): fc.Arbitrary<VerifierIdentity> {
  return fc.record({
    kind: fc.constantFrom(...Object.values(VERIFY_VERIFIER_KIND)),
    id: fc
      .array(fc.constantFrom(...VERIFIER_ID_WHITESPACE_CHARACTERS), {
        minLength: 1,
        maxLength: VERIFIER_ID_WHITESPACE_MAX_LENGTH,
      })
      .map((characters) => characters.join("")),
  });
}

/** A Verifier whose kind lies outside the supported kinds, or whose id is empty. */
function arbitraryInvalidVerifier(kindToken: fc.Arbitrary<string>): fc.Arbitrary<VerifierIdentity> {
  const supportedKinds: readonly string[] = Object.values(VERIFY_VERIFIER_KIND);
  return fc.oneof(
    fc.record({
      kind: kindToken.filter((kind) => !supportedKinds.includes(kind)),
      id: STATE_STORE_TEST_GENERATOR.scopeToken(),
    }),
    fc.record({
      kind: fc.constantFrom(...Object.values(VERIFY_VERIFIER_KIND)),
      id: fc.constant(EMPTY_VERIFIER_ID),
    }),
  );
}

/** The separator between a Change identity's owner and repository name, per the `owner/repo#N` form. */
const CHANGE_IDENTITY_OWNER_SEPARATOR = "/";
/** The separator between a Change identity's repository name and issue number, per the `owner/repo#N` form. */
const CHANGE_IDENTITY_NUMBER_SEPARATOR = "#";
const CHANGE_IDENTITY_SEGMENT_MAX_LENGTH = 24;
const CHANGE_IDENTITY_NUMBER_MAX = 999_999;
const CHANGE_IDENTITY_SEGMENT_FIRST_CHARACTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const CHANGE_IDENTITY_SEGMENT_CHARACTERS = `${CHANGE_IDENTITY_SEGMENT_FIRST_CHARACTERS}-_.`;
const NON_POSITIVE_ISSUE_NUMBER_MIN = -CHANGE_IDENTITY_NUMBER_MAX;

interface ChangeIdentityParts {
  readonly owner: string;
  readonly repository: string;
  readonly number: number;
}

function composeChangeIdentity(owner: string, repository: string, number: string): string {
  return `${owner}${CHANGE_IDENTITY_OWNER_SEPARATOR}${repository}${CHANGE_IDENTITY_NUMBER_SEPARATOR}${number}`;
}

/** A GitHub-style owner or repository name: a leading alphanumeric followed by alphanumerics, `-`, `_`, or `.`. */
function arbitraryChangeIdentitySegment(): fc.Arbitrary<string> {
  return fc
    .tuple(
      fc.constantFrom(...CHANGE_IDENTITY_SEGMENT_FIRST_CHARACTERS),
      fc.array(fc.constantFrom(...CHANGE_IDENTITY_SEGMENT_CHARACTERS), {
        maxLength: CHANGE_IDENTITY_SEGMENT_MAX_LENGTH,
      }),
    )
    .map(([first, rest]) => `${first}${rest.join("")}`);
}

function arbitraryChangeIdentityParts(): fc.Arbitrary<ChangeIdentityParts> {
  return fc.record({
    owner: arbitraryChangeIdentitySegment(),
    repository: arbitraryChangeIdentitySegment(),
    number: fc.integer({ min: 1, max: CHANGE_IDENTITY_NUMBER_MAX }),
  });
}

/**
 * Change identities outside the canonical `owner/repo#N` form, each branch removing or corrupting
 * exactly one of the three parts the form requires: the owner, the repository name, or the
 * positive issue number, or the separators that delimit them.
 */
function arbitraryNonCanonicalChangeIdentity(): fc.Arbitrary<string> {
  return arbitraryChangeIdentityParts().chain(({ owner, repository, number }) =>
    fc.oneof(
      fc.constant(composeChangeIdentity("", repository, String(number))),
      fc.constant(composeChangeIdentity(owner, "", String(number))),
      fc.constant(composeChangeIdentity(owner, repository, "")),
      fc.constant(`${owner}${CHANGE_IDENTITY_OWNER_SEPARATOR}${repository}${String(number)}`),
      fc.constant(`${owner}${repository}${CHANGE_IDENTITY_NUMBER_SEPARATOR}${String(number)}`),
      fc
        .integer({ min: NON_POSITIVE_ISSUE_NUMBER_MIN, max: 0 })
        .map((nonPositive) => composeChangeIdentity(owner, repository, String(nonPositive))),
      fc.constant(composeChangeIdentity(owner, repository, `0${String(number)}`)),
      arbitraryChangeIdentitySegment().map((suffix) => composeChangeIdentity(owner, repository, `${number}${suffix}`))
        .filter((value) => !/#[0-9]+$/.test(value)),
      arbitraryChangeIdentitySegment().map((middle) =>
        composeChangeIdentity(`${owner}${CHANGE_IDENTITY_OWNER_SEPARATOR}${middle}`, repository, String(number))
      ),
      fc.constant(` ${composeChangeIdentity(owner, repository, String(number))}`),
      fc.constant(`${composeChangeIdentity(owner, repository, String(number))}\n`),
    )
  );
}

export function sampleVerifyTestValue<T>(arbitrary: fc.Arbitrary<T>): T {
  const [value] = fc.sample(arbitrary, { seed: SAMPLE_SEED, numRuns: 1 });
  if (value === undefined) throw new Error("Verify test generator returned no sample");
  return value;
}

/** The required top-level fields of the review scope schema, drawn from the production vocabulary. */
const REQUIRED_REVIEW_SCOPE_FIELDS = [
  REVIEW_PAYLOAD_FIELD.PATH,
  REVIEW_PAYLOAD_FIELD.COMMIT,
  REVIEW_PAYLOAD_FIELD.SIDE,
  REVIEW_PAYLOAD_FIELD.COVERAGE_STATE,
] as const;

/** The required top-level fields of the review finding schema. */
const REQUIRED_REVIEW_FINDING_FIELDS = [
  REVIEW_PAYLOAD_FIELD.PATH,
  REVIEW_PAYLOAD_FIELD.ORIGINAL_COMMIT,
  REVIEW_PAYLOAD_FIELD.DIFF_HUNK,
  REVIEW_PAYLOAD_FIELD.BODY,
  REVIEW_PAYLOAD_FIELD.SIDE,
  REVIEW_PAYLOAD_FIELD.FINDING,
] as const;

/** One otherwise-valid review payload with a single named required field removed. */
export interface ReviewMissingFieldScenario {
  readonly payload: JsonValue;
  readonly missingField: string;
}

function reviewPayloadWithoutField(payload: unknown, field: string): JsonValue {
  const { [field]: _removed, ...rest } = JSON.parse(JSON.stringify(payload)) as { readonly [key: string]: JsonValue };
  return rest;
}

/** Review scope payloads each missing exactly one required field the schema declares. */
export function arbitraryReviewScopeMissingRequiredField(): fc.Arbitrary<ReviewMissingFieldScenario> {
  return fc
    .tuple(arbitraryReviewScopeUnit(), fc.constantFrom(...REQUIRED_REVIEW_SCOPE_FIELDS))
    .map(([unit, missingField]) => ({ payload: reviewPayloadWithoutField(unit, missingField), missingField }));
}

/** Review finding payloads each missing exactly one required field the schema declares. */
export function arbitraryReviewFindingMissingRequiredField(): fc.Arbitrary<ReviewMissingFieldScenario> {
  return fc
    .tuple(arbitraryAnchoredReviewFinding(), fc.constantFrom(...REQUIRED_REVIEW_FINDING_FIELDS))
    .map(([finding, missingField]) => ({ payload: reviewPayloadWithoutField(finding, missingField), missingField }));
}

/** Remove one nested field named by its path segments from a JSON record. */
export function withoutNestedField(payload: JsonValue, path: readonly string[]): JsonValue {
  if (path.length === 0) return payload;
  const record = payload as { readonly [key: string]: JsonValue };
  const [head, ...rest] = path;
  if (rest.length === 0) {
    const { [head]: _removed, ...remaining } = record;
    return remaining;
  }
  return { ...record, [head]: withoutNestedField(record[head] ?? {}, rest) };
}

/** A `FILED` review finding whose carrier is the refused one of the case. */
export function arbitraryReviewFindingWithRefusedCarrier(refused: RefusedCarrierCase): fc.Arbitrary<JsonValue> {
  return arbitraryFiledReviewFinding().map((finding) => {
    const payload = JSON.parse(JSON.stringify(finding)) as { readonly [key: string]: JsonValue };
    const bare = withoutNestedField(payload.finding, ["carrier"]) as { readonly [key: string]: JsonValue };
    return { ...payload, finding: refused.carrier === undefined ? bare : { ...bare, carrier: refused.carrier } };
  });
}

/** A `BLOCKING` or `DEBT` review finding, which needs no carrier, with the refused one of the case. */
export function arbitraryDefectReviewFindingWithRefusedCarrier(refused: RefusedCarrierCase): fc.Arbitrary<JsonValue> {
  return arbitraryDefectReviewFinding().map((finding) =>
    JSON.parse(JSON.stringify({ ...finding, finding: { ...finding.finding, carrier: refused.carrier } })) as JsonValue
  );
}

/** A `FILED` review finding of an older run whose issues entry lacks its heading. */
export function arbitraryMalformedEntryReviewFinding(): fc.Arbitrary<JsonValue> {
  return arbitrarySealedEntryReviewFinding().map((finding) =>
    withoutNestedField(finding, ["finding", "issuesEntry", "heading"])
  );
}

/** A `FILED` review finding that names its carrier and no base-ref evidence. */
export function arbitraryReviewFindingWithoutBaseRefEvidence(): fc.Arbitrary<JsonValue> {
  return arbitraryFiledReviewFinding().map((finding) =>
    withoutNestedField(JSON.parse(JSON.stringify(finding)) as JsonValue, [
      "finding",
      WRITTEN_FINDING_FIELD.BASE_REF_EVIDENCE,
    ])
  );
}

/**
 * A review finding payload anchored to neither a line nor a position. Every other required field
 * is present, so the payload reaches the anchor requirement rather than failing a field check.
 */
export function arbitraryReviewFindingWithoutAnchor(): fc.Arbitrary<JsonValue> {
  return arbitraryAnchoredReviewFinding().map((finding) => {
    const {
      [REVIEW_PAYLOAD_FIELD.LINE]: _line,
      [REVIEW_PAYLOAD_FIELD.POSITION]: _position,
      ...anchorless
    } = JSON.parse(JSON.stringify(finding)) as { readonly [key: string]: JsonValue };
    return anchorless;
  });
}

/** One review finding payload carrying part, but not all, of its anchor, and the anchor fields it lacks. */
export interface ReviewPartialAnchorScenario {
  readonly payload: JsonValue;
  readonly missingFields: readonly string[];
}

const REVIEW_ANCHOR_FIELD_GROUPS = [
  [REVIEW_PAYLOAD_FIELD.SIDE],
  [REVIEW_PAYLOAD_FIELD.DIFF_HUNK],
  [REVIEW_PAYLOAD_FIELD.LINE, REVIEW_PAYLOAD_FIELD.POSITION],
] as const;

/** A reviewed unit and an anchored finding beside values that name no line or position of either. */
export interface ReviewInvalidLocationScenario {
  readonly unit: ReviewScopeUnit;
  readonly finding: ReviewFinding;
  /** One value of each kind that is no positive integer: zero, a negative number, a fraction, and a string. */
  readonly invalidLocations: readonly JsonValue[];
}

/** Each draw holds every kind of invalid location, so no kind depends on being drawn. */
export function arbitraryReviewInvalidLocationScenario(): fc.Arbitrary<ReviewInvalidLocationScenario> {
  return fc.record({
    unit: arbitraryReviewScopeUnit(),
    finding: arbitraryAnchoredReviewFinding(),
    invalidLocations: fc.tuple(
      fc.constant(0),
      fc.integer({ max: -1 }),
      fc.integer({ min: 1 }).map((whole) => whole + 0.5),
      fc.string(),
    ),
  });
}

/**
 * Review finding payloads carrying some but not all of line-or-position, side, and diff hunk: an
 * anchored finding with a non-empty proper subset of its anchor groups removed.
 */
export function arbitraryReviewFindingWithPartialAnchor(): fc.Arbitrary<ReviewPartialAnchorScenario> {
  return fc
    .tuple(
      arbitraryAnchoredReviewFinding(),
      fc.subarray([0, 1, 2], { minLength: 1, maxLength: 2 }),
    )
    .map(([finding, removedGroups]) => {
      const removed = removedGroups.flatMap((group) => REVIEW_ANCHOR_FIELD_GROUPS[group]);
      const kept = structuredClone(finding) as unknown as { [key: string]: JsonValue };
      for (const field of removed) delete kept[field];
      return { payload: kept, missingFields: removed };
    });
}
