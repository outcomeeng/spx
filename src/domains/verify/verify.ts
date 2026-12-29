import { isAbsolute, join, normalize, relative, sep } from "node:path";

import { digestDescriptorSection } from "@/config/descriptor-digest";
import type { Result } from "@/config/types";
import { isJournalRunStateStatus, JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { normalizeVerificationContextFileSubjectPath } from "@/domains/verification-context/context";
import type { EvidenceRequirement, EvidenceValidationResult } from "@/domains/verify/evidence-rejection";
import {
  acceptEvidence,
  EVIDENCE_REQUIREMENT,
  forwardEvidenceRejection,
  rejectEvidenceField,
  rejectEvidenceRequirement,
  rejectEvidenceRequirementAt,
} from "@/domains/verify/evidence-rejection";
import {
  probeArtifactDigestsMatch,
  type ProbeCompositePin,
  validateProbeManifest,
  verifyProbeManifestSignature,
} from "@/domains/verify/probe-manifest";
import {
  EARLIER_REVIEW_FINDING_MARK_FIELDS,
  earlierReviewFindingMarkPath,
  isReviewJudgmentPayload,
  judgedFindingOf,
  type JudgedReviewFinding,
  type JudgedReviewFindingMetadata,
  type JudgedReviewTerminalMetadata,
  NEW_REVIEW_FINDING_MARK_FIELDS,
  newReviewFindingMarkPath,
  recordPiecePath,
  REVIEW_FINDING_GROUND,
  REVIEW_FINDING_OUTCOME,
  REVIEW_PAYLOAD_FIELD,
  REVIEW_PIECE_FORM,
  REVIEW_PIECE_FORM_FIELDS,
  REVIEW_REMOVED_SIDE,
  type ReviewFindingCarrier,
  type ReviewFindingGround,
  type ReviewFindingOutcome,
  type ReviewFindingSide,
  type ReviewJudgedChange,
  type ReviewJudgedFinding,
  reviewJudgedFindingKey,
  type ReviewJudgment,
  type ReviewPiece,
  type ReviewPieceForm,
  reviewPieceForm,
  type ReviewSecondLook,
  type ReviewWithdrawal,
  validateJudgedReviewFinding,
  validateJudgedReviewTerminalMetadata,
  validateReviewJudgment,
} from "@/domains/verify/review-payload";
import type { JournalEvent, JournalEventInput, JsonValue } from "@/lib/agent-run-journal";
import { RUNTIME_EVENT_NAMESPACE_DEFAULT } from "@/lib/agent-run-journal/config";
import { GIT_ADD_STATUS_EXAMPLE } from "@/lib/git/name-status";
import { parseSpecTreeNodeDirectoryName, SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { branchScopeDir, compareAsciiStrings, composeScopeDir, runsDir, validateScopeToken } from "@/lib/state-store";
import {
  type AvailableContentDigests,
  CONTENT_NORMALIZATION,
  type ContentNormalization,
  digestUnderNormalization,
  UNIVERSAL_NEWLINE_DIGEST_VERSION,
} from "@/lib/verification-input";

export const VERIFY_SCOPE_TYPE = {
  CHANGESET: "changeset",
  FILE: "file",
} as const;

export type VerifyScopeType = (typeof VERIFY_SCOPE_TYPE)[keyof typeof VERIFY_SCOPE_TYPE];

export interface VerifyRunSelector {
  readonly scopeType: VerifyScopeType;
  readonly scopeIdentity: string;
}

export const VERIFY_VERB = {
  PATHS: "paths",
  START: "start",
  INPUT: "input",
  APPEND_SCOPE: "append-scope",
  APPEND_FINDING: "append-finding",
  RECONCILE: "reconcile",
  FINISH: "finish",
  STATUS: "status",
  RENDER: "render",
  LIST: "list",
  COMPARE: "compare",
  BATCH: "batch",
} as const;

export type VerifyVerb = (typeof VERIFY_VERB)[keyof typeof VERIFY_VERB];

/** The public lifecycle actions a run still admits; a run's projection reports which remain legal. */
export const VERIFY_LIFECYCLE_ACTION = {
  SCOPE_ADD: "scope add",
  FINDING_ADD: "finding add",
  FINISH: VERIFY_VERB.FINISH,
} as const;

const UNSEALED_NEXT_ACTIONS: readonly string[] = [
  VERIFY_LIFECYCLE_ACTION.SCOPE_ADD,
  VERIFY_LIFECYCLE_ACTION.FINDING_ADD,
  VERIFY_LIFECYCLE_ACTION.FINISH,
];

/** The lifecycle actions a caller drives by appending its own evidence; an spx-driven run advertises none of them. */
const CALLER_EVIDENCE_APPEND_ACTIONS: readonly string[] = [
  VERIFY_LIFECYCLE_ACTION.SCOPE_ADD,
  VERIFY_LIFECYCLE_ACTION.FINDING_ADD,
];

/**
 * The party that drives a verification run to completion, recorded once at `start`. A caller drives
 * its own evidence appends; spx opens, streams, and seals the run within one invocation, so no
 * caller appends to an spx-driven run.
 */
export const VERIFY_DRIVE_MODE = {
  CALLER: "caller",
  SPX: "spx",
} as const;

export type VerifyDriveMode = (typeof VERIFY_DRIVE_MODE)[keyof typeof VERIFY_DRIVE_MODE];

const VERIFY_DRIVE_MODES: ReadonlySet<string> = new Set(Object.values(VERIFY_DRIVE_MODE));

/** Whether a value is a drive mode the run lifecycle records. */
export function isVerifyDriveMode(value: string): value is VerifyDriveMode {
  return VERIFY_DRIVE_MODES.has(value);
}

/** The unsealed next actions a run advertises for its drive mode: an spx-driven run drops the caller evidence-append actions. */
function unsealedNextActionsForDriveMode(driveMode: VerifyDriveMode): readonly string[] {
  if (driveMode === VERIFY_DRIVE_MODE.CALLER) return UNSEALED_NEXT_ACTIONS;
  return UNSEALED_NEXT_ACTIONS.filter((action) => !CALLER_EVIDENCE_APPEND_ACTIONS.includes(action));
}

/**
 * The verification types whose evidence payloads the run lifecycle validates, whether a caller
 * appends them through `spx verification run finding add` or spx streams them while it drives the
 * type's runner. Each type registers scope, finding, and terminal validators (see
 * `EVIDENCE_VALIDATORS`); dispatch is a registry lookup keyed by this vocabulary, never
 * verification-type-name branching.
 */
export const VERIFY_VERIFICATION_TYPE = {
  AUDIT: "audit",
  REVIEW: "review",
  TEST: "test",
  PROBE: "probe",
} as const;

export type VerifyVerificationType = (typeof VERIFY_VERIFICATION_TYPE)[keyof typeof VERIFY_VERIFICATION_TYPE];

const VERIFY_VERIFICATION_TYPES: ReadonlySet<string> = new Set(Object.values(VERIFY_VERIFICATION_TYPE));

/** Whether the caller named a verification type whose run lifecycle SPX can validate. */
export function isVerifyVerificationType(value: string): value is VerifyVerificationType {
  return VERIFY_VERIFICATION_TYPES.has(value);
}

/**
 * The disposition classes every recorded finding rolls up under, per the merge lifecycle's
 * finding-disposition rule. Each verification type spells the class on its own axis — audit
 * `severity`, review `disposition` — and the projection reads one class per finding:
 * `blocking` and `debt` name a defect the changeset introduces; `filed` names a defect the
 * changeset does not introduce, already owed in the owning node's `ISSUES.md`; `stale` names an
 * `ISSUES.md` entry whose defect is no longer observable and carries no defect.
 */
export const VERIFY_FINDING_DISPOSITION = {
  BLOCKING: "blocking",
  DEBT: "debt",
  FILED: "filed",
  STALE: "stale",
} as const;

export type VerifyFindingDisposition = (typeof VERIFY_FINDING_DISPOSITION)[keyof typeof VERIFY_FINDING_DISPOSITION];

/** The dispositions that record a defect the changeset introduces; a terminal rollup reads these alone. */
export const DEFECT_FINDING_DISPOSITIONS: ReadonlySet<VerifyFindingDisposition> = new Set([
  VERIFY_FINDING_DISPOSITION.BLOCKING,
  VERIFY_FINDING_DISPOSITION.DEBT,
]);

/** The dispositions whose finding names an `ISSUES.md` entry rather than a defect of the changeset. */
const ENTRY_REFERENCING_DISPOSITIONS: ReadonlySet<VerifyFindingDisposition> = new Set([
  VERIFY_FINDING_DISPOSITION.FILED,
  VERIFY_FINDING_DISPOSITION.STALE,
]);

/** Whether a disposition records a defect the changeset introduces. */
export function isDefectDisposition(disposition: VerifyFindingDisposition): boolean {
  return DEFECT_FINDING_DISPOSITIONS.has(disposition);
}

/** The `ISSUES.md` entry a `filed` or `stale` finding names: the note's path and the entry's heading. */
export interface IssuesEntryReference {
  readonly path: string;
  readonly heading: string;
}

/** The field names of the `ISSUES.md` entry reference, shared by the audit and review finding schemas. */
export const ISSUES_ENTRY_FIELD = {
  PATH: "path",
  HEADING: "heading",
} as const;

/**
 * The evidence a finding carries beyond its disposition: the entry reference a `filed` or `stale`
 * finding names, and the base-ref evidence — a location observable at the scope's base ref — a
 * `filed` finding names to place its defect outside the changeset.
 */
export interface FindingDispositionEvidence {
  readonly issuesEntry?: IssuesEntryReference;
  readonly baseRefEvidence?: string;
}

/** The receiver-action classes a review finding carries, per the merge lifecycle's finding disposition. */
export const REVIEW_FINDING_DISPOSITION = {
  BLOCKING: "BLOCKING",
  DEBT: "DEBT",
  FILED: "FILED",
  STALE: "STALE",
} as const;

export type ReviewFindingDisposition = (typeof REVIEW_FINDING_DISPOSITION)[keyof typeof REVIEW_FINDING_DISPOSITION];

/** The disposition class each review disposition rolls up under. */
export const REVIEW_FINDING_DISPOSITION_CLASS: Readonly<Record<ReviewFindingDisposition, VerifyFindingDisposition>> = {
  [REVIEW_FINDING_DISPOSITION.BLOCKING]: VERIFY_FINDING_DISPOSITION.BLOCKING,
  [REVIEW_FINDING_DISPOSITION.DEBT]: VERIFY_FINDING_DISPOSITION.DEBT,
  [REVIEW_FINDING_DISPOSITION.FILED]: VERIFY_FINDING_DISPOSITION.FILED,
  [REVIEW_FINDING_DISPOSITION.STALE]: VERIFY_FINDING_DISPOSITION.STALE,
};

export interface ReviewFindingMetadata extends FindingDispositionEvidence {
  readonly disposition: ReviewFindingDisposition;
  readonly summary: string;
}

interface ReviewFindingCommon {
  readonly originalCommit: string;
  readonly body: string;
  readonly finding: ReviewFindingMetadata;
  readonly providerIdentity?: string;
  readonly url?: string;
}

/** A review finding anchored to a diff line: it carries a path, a side, a diff hunk, and a line or position. */
export interface AnchoredReviewFinding extends ReviewFindingCommon {
  readonly path: string;
  readonly side: ReviewAnchorSide;
  readonly diffHunk: string;
  readonly line?: number;
  readonly position?: number;
}

/**
 * A review finding carrying no line, position, side, or diff hunk. It carries a path when it
 * concerns one path and no path when it concerns the changeset as a whole.
 */
export interface UnanchoredReviewFinding extends ReviewFindingCommon {
  readonly path?: string;
  readonly side?: undefined;
  readonly diffHunk?: undefined;
  readonly line?: undefined;
  readonly position?: undefined;
}

/**
 * A validated `review` verification finding: a platform-neutral anchored or unanchored review
 * comment plus the SPX receiver-action metadata that makes the comment a finding.
 */
export type ReviewFinding = AnchoredReviewFinding | UnanchoredReviewFinding;

export const REVIEW_SCOPE_COVERAGE_STATE = {
  CLEAN: "clean",
  FINDING: "finding",
} as const;

export type ReviewScopeCoverageState = (typeof REVIEW_SCOPE_COVERAGE_STATE)[keyof typeof REVIEW_SCOPE_COVERAGE_STATE];

export const REVIEW_ANCHOR_SIDE = {
  LEFT: "LEFT",
  RIGHT: "RIGHT",
} as const;

export type ReviewAnchorSide = (typeof REVIEW_ANCHOR_SIDE)[keyof typeof REVIEW_ANCHOR_SIDE];

export const REVIEW_TERMINAL_STATE = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes_requested",
  COMMENTED: "commented",
} as const;

export type ReviewTerminalState = (typeof REVIEW_TERMINAL_STATE)[keyof typeof REVIEW_TERMINAL_STATE];

/** The journal terminal statuses a review run seals with; a foreign runner status never seals a review. */
export const REVIEW_TERMINAL_STATUSES: ReadonlySet<string> = new Set([
  JOURNAL_RUN_STATE_STATUS.APPROVED,
  JOURNAL_RUN_STATE_STATUS.REJECTED,
]);

export interface ReviewScopeUnit {
  readonly path: string;
  readonly side: ReviewAnchorSide;
  readonly commit: string;
  readonly coverageState: ReviewScopeCoverageState;
  readonly providerIdentity?: string;
  readonly line?: number;
  readonly position?: number;
  readonly url?: string;
}

export interface ReviewTerminalMetadata {
  readonly actor: string;
  readonly state: ReviewTerminalState;
  readonly body: string;
  readonly submittedAt: string;
  readonly commit: string;
  readonly providerIdentity?: string;
  readonly url?: string;
}

export const AUDIT_CLASS = {
  CHANGESET: "changeset",
  COORDINATION: "coordination",
  IMPLEMENTATION: "implementation",
  INSTRUCTIONS: "instructions",
  SPEC: "spec",
} as const;

export type AuditClass = (typeof AUDIT_CLASS)[keyof typeof AUDIT_CLASS];

export const AUDIT_KIND = {
  ADR: "adr",
  ARCHITECTURE: "architecture",
  CHANGE: "change",
  CODE: "code",
  COHERENCE: "coherence",
  COVERAGE_GAP: "coverage-gap",
  EVAL_EVIDENCE: "eval-evidence",
  GUIDE_TEMPLATE: "guide-template",
  PDR: "pdr",
  PROMPT: "prompt",
  REVIEW_UNIT: "review-unit",
  SKILL: "skill",
  SPEC: "spec",
  SUBAGENT: "subagent",
  TESTS: "tests",
} as const;

export type AuditKind = (typeof AUDIT_KIND)[keyof typeof AUDIT_KIND];

export const AUDIT_COVERAGE_REQUIREMENT = {
  OPTIONAL: "optional",
  REQUIRED: "required",
} as const;

export type AuditCoverageRequirement = (typeof AUDIT_COVERAGE_REQUIREMENT)[keyof typeof AUDIT_COVERAGE_REQUIREMENT];

export const AUDIT_COVERAGE_STATUS = {
  AUDITED: "audited",
  INCOMPLETE: "incomplete",
  MISSING_SKILL: "missing-skill",
  NOT_APPLICABLE: "not-applicable",
  SKIPPED: "skipped",
  UNSUPPORTED: "unsupported",
} as const;

export type AuditCoverageStatus = (typeof AUDIT_COVERAGE_STATUS)[keyof typeof AUDIT_COVERAGE_STATUS];

/** An audit finding's severity is its disposition class, spelled on the audit axis. */
export const AUDIT_FINDING_SEVERITY = VERIFY_FINDING_DISPOSITION;

export type AuditFindingSeverity = VerifyFindingDisposition;

export interface AuditProducerIdentity {
  readonly producerKind: string;
  readonly agentName: string;
  readonly agentOwningPluginName: string;
  readonly skillName: string;
  readonly skillOwningPluginName: string;
  readonly invocationRole: string;
}

export interface AuditProducerProvenance {
  readonly agentOwningPluginVersion: string;
  readonly skillOwningPluginVersion: string;
  readonly toolVersion?: string;
}

export interface AuditPriorContextPartitions {
  readonly changedFilePartition: string;
  readonly concernPartition: string;
  readonly languagePartition?: string;
}

export interface AuditScopeUnit {
  readonly unitId: string;
  readonly auditClass: AuditClass;
  readonly auditKind: AuditKind;
  readonly subject: string;
  readonly coverageRequirement: AuditCoverageRequirement;
  readonly coverageStatus: AuditCoverageStatus;
  readonly priorContext: AuditPriorContextPartitions;
  readonly expectedProducer: AuditProducerIdentity;
  readonly recordedByRunDriver: AuditProducerIdentity;
  readonly parentUnitId?: string;
  readonly producerProvenance?: AuditProducerProvenance;
}

export interface AuditPriorContextSelector {
  readonly auditClass: AuditClass;
  readonly auditKind: AuditKind;
  readonly expectedProducer: AuditProducerIdentity;
  readonly subjectPath: string;
  readonly changedFilePartition: string;
  readonly concernPartition: string;
  readonly languagePartition?: string;
  readonly producerIdentity?: AuditProducerIdentity;
}

export interface AuditFinding extends FindingDispositionEvidence {
  readonly unitId: string;
  readonly producerIdentity: AuditProducerIdentity;
  readonly producerProvenance: AuditProducerProvenance;
  readonly rule: string;
  readonly severity: AuditFindingSeverity;
  readonly location: string;
  readonly message: string;
  readonly evidence: { readonly [key: string]: JsonValue };
}

export function auditPriorContextSelectorForScopeUnit(unit: AuditScopeUnit): AuditPriorContextSelector {
  return {
    auditClass: unit.auditClass,
    auditKind: unit.auditKind,
    expectedProducer: unit.expectedProducer,
    subjectPath: unit.subject,
    changedFilePartition: unit.priorContext.changedFilePartition,
    concernPartition: unit.priorContext.concernPartition,
    ...(unit.priorContext.languagePartition === undefined
      ? {}
      : { languagePartition: unit.priorContext.languagePartition }),
    producerIdentity: unit.recordedByRunDriver,
  };
}

export function filterAuditScopeUnitsForPriorContext(
  units: readonly AuditScopeUnit[],
  selector: AuditPriorContextSelector,
): readonly AuditScopeUnit[] {
  return units.filter((unit) => auditScopeUnitMatchesPriorContextSelector(unit, selector));
}

function auditScopeUnitMatchesPriorContextSelector(
  unit: AuditScopeUnit,
  selector: AuditPriorContextSelector,
): boolean {
  return (
    unit.auditClass === selector.auditClass
    && unit.auditKind === selector.auditKind
    && unit.subject === selector.subjectPath
    && unit.priorContext.changedFilePartition === selector.changedFilePartition
    && unit.priorContext.concernPartition === selector.concernPartition
    && unit.priorContext.languagePartition === selector.languagePartition
    && auditProducerIdentityMatches(unit.expectedProducer, selector.expectedProducer)
    && auditProducedByIdentityMatches(unit, selector.producerIdentity)
  );
}

function auditProducedByIdentityMatches(
  unit: AuditScopeUnit,
  producerIdentity: AuditProducerIdentity | undefined,
): boolean {
  if (producerIdentity === undefined) return true;
  return auditProducerIdentityMatches(unit.recordedByRunDriver, producerIdentity);
}

function auditProducerIdentityMatches(left: AuditProducerIdentity, right: AuditProducerIdentity): boolean {
  return (
    left.producerKind === right.producerKind
    && left.agentName === right.agentName
    && left.agentOwningPluginName === right.agentOwningPluginName
    && left.skillName === right.skillName
    && left.skillOwningPluginName === right.skillOwningPluginName
    && left.invocationRole === right.invocationRole
  );
}

/** The verification standing of one required declared Probe inspected by the close-audit gate. */
export const AUDIT_PROBE_STATUS = {
  VERIFIED: "verified",
  MISSING: "missing",
  NOT_RUN: "not-run",
  FAILED: "failed",
  STALE: "stale",
  CALLER_ONLY: "caller-only",
} as const;

export type AuditProbeStatus = (typeof AUDIT_PROBE_STATUS)[keyof typeof AUDIT_PROBE_STATUS];

/** One declared `Probe:` assertion on a Node covered by a close-audit run and its current proof standing. */
export interface AuditRequiredProbeEvidence {
  /** Product-relative path of the probe artifact or declaring spec. */
  readonly path: string;
  /** Leading slug of the declared `Probe:` assertion row. */
  readonly slug: string;
  /** Standing of the Probe's current CI-signed `driveMode: spx` evidence. */
  readonly status: AuditProbeStatus;
}

export interface TerminalValidationInput {
  readonly terminalStatus: string;
  readonly metadata?: JsonValue;
  readonly events: readonly JournalEvent[];
  readonly selector: VerifyRunSelector;
  /** Configured trusted-runner Ed25519 public key (PEM) for verifying signed `driveMode: spx` probe manifests. */
  readonly probeTrustedPublicKey?: string;
  /** Checked-out commit SHA override; defaults to `headCommitOf(events)`. */
  readonly headCommit?: string;
  /** Observed SHA-256 digests of recorded probe artifact files, keyed by product-relative path. */
  readonly artifactDigests?: ReadonlyMap<string, string>;
  /** Required declared `Probe:` assertions evaluated for a close-audit run. */
  readonly requiredProbes?: readonly AuditRequiredProbeEvidence[];
}

export const TERMINAL_METADATA_VALIDATION_ERROR = {
  METADATA_INVALID: "metadata-invalid",
  STATUS_CONFLICT: "status-conflict",
} as const;

export type TerminalMetadataValidationError =
  (typeof TERMINAL_METADATA_VALIDATION_ERROR)[keyof typeof TERMINAL_METADATA_VALIDATION_ERROR];

/**
 * A terminal-completion validation outcome. A rejection names the class of refusal the command
 * layer branches on and carries the reason a reader needs: which metadata field failed, or which
 * status the run's own evidence requires instead.
 */
export type TerminalMetadataValidationResult =
  | { readonly ok: true; readonly value: JsonValue | undefined }
  | {
    readonly ok: false;
    readonly error: TerminalMetadataValidationError;
    readonly reason: string;
  };

/** The structural requirements a terminal status can fail against a run's recorded evidence. */
export const TERMINAL_REQUIREMENT = {
  STATUS_IN_TYPE_VOCABULARY: "the terminal status is one the verification type seals with",
  STATUS_MATCHES_EVIDENCE: "the terminal status matches the status the run's recorded evidence requires",
  METADATA_MATCHES_EVIDENCE: "the terminal metadata agrees with the run's recorded evidence",
  NO_METADATA_ACCEPTED: "the verification type seals with no terminal metadata",
  PASSED_HAS_NO_FINDINGS: "a run sealing as passed recorded no findings",
  PROBE_RETAINS_ARTIFACT: "a probe run recorded an artifact unit",
  PROBE_OBSERVES_ASSERTION: "a probe run recorded an assertion unit",
  PROBE_SPX_MANIFEST_VERIFIED: "a driveMode spx probe run recorded a verified signed manifest unit",
  PROBE_MANIFEST_COMMIT_MATCHES_HEAD: "the recorded manifest.commitSha matches the run's checked-out commit",
  PROBE_MANIFEST_ARTIFACT_DIGEST_MATCHES:
    "every recorded artifact digest matches the manifest.trajectoryDigests binding",
  AUDIT_REQUIRED_PROBES_VERIFIED:
    "every declared Probe on a close-audit run carries a current, passing, CI-signed driveMode spx result",
} as const;

export type TerminalRequirement = (typeof TERMINAL_REQUIREMENT)[keyof typeof TERMINAL_REQUIREMENT];

const TERMINAL_REASON_PREFIX = "terminal completion does not satisfy: ";

function rejectTerminal(
  error: TerminalMetadataValidationError,
  requirement: TerminalRequirement,
): TerminalMetadataValidationResult {
  return { ok: false, error, reason: `${TERMINAL_REASON_PREFIX}${requirement}` };
}

const TERMINAL_STATUS_LIST_PREFIX = ": ";
const TERMINAL_STATUS_LIST_SEPARATOR = ", ";

/**
 * Refuse a terminal completion naming the terminal statuses the requirement admits, in the order
 * given. The statuses are product-authored vocabulary, never the caller's supplied status.
 */
function rejectTerminalNamingStatuses(
  error: TerminalMetadataValidationError,
  requirement: TerminalRequirement,
  statuses: readonly string[],
): TerminalMetadataValidationResult {
  return {
    ok: false,
    error,
    reason: `${TERMINAL_REASON_PREFIX}${requirement}${TERMINAL_STATUS_LIST_PREFIX}${
      statuses.join(TERMINAL_STATUS_LIST_SEPARATOR)
    }`,
  };
}

function rejectTerminalMetadata(reason: string): TerminalMetadataValidationResult {
  return { ok: false, error: TERMINAL_METADATA_VALIDATION_ERROR.METADATA_INVALID, reason };
}

export const VERIFY_EVIDENCE_KIND = {
  SCOPE: "scope",
  FINDING: "finding",
  TERMINAL_METADATA: "terminal-metadata",
} as const;

export type VerifyEvidenceKind = (typeof VERIFY_EVIDENCE_KIND)[keyof typeof VERIFY_EVIDENCE_KIND];

/** The CloudEvents `type` each append verb records, distinguishing inspected scope from findings. */
export const VERIFY_APPEND_EVENT_TYPE = {
  SCOPE: `${RUNTIME_EVENT_NAMESPACE_DEFAULT}.verify.scope`,
  FINDING: `${RUNTIME_EVENT_NAMESPACE_DEFAULT}.verify.finding`,
} as const;

export type VerifyAppendEventType = (typeof VERIFY_APPEND_EVENT_TYPE)[keyof typeof VERIFY_APPEND_EVENT_TYPE];

/** The CloudEvents `source` every verification-run evidence append event carries. */
export const VERIFY_EVENT_SOURCE = "/spx/verify" as const;

/** The `data` fields an append event records: the caller idempotency key and the appended payload. */
export const VERIFY_APPEND_EVENT_FIELD = {
  IDEMPOTENCY_KEY: "idempotencyKey",
  PAYLOAD: "payload",
} as const;

export const VERIFY_INPUT_SOURCE = {
  STDIN: "stdin",
} as const;

export type VerifyInputSource = (typeof VERIFY_INPUT_SOURCE)[keyof typeof VERIFY_INPUT_SOURCE];

export const VERIFY_SCOPE_SEPARATOR = "..";

export const VERIFY_SCOPE_ERROR = {
  MALFORMED_CHANGESET: "verify changeset scope must be <base>..<head>",
  MALFORMED_FILE: "verify file scope must be a safe product-relative path",
  UNSUPPORTED_SCOPE_TYPE: "verify scope type has no verification-context substrate representation",
} as const;

/** The digest-path label the recorded run input is canonicalized under before hashing. */
export const VERIFY_INPUT_DIGEST_PATH = "verify run input";

export interface ChangesetScope {
  readonly base: string;
  readonly head: string;
}

/**
 * Split a `<base>..<head>` changeset scope operand into its two refs. A missing separator,
 * an empty ref, or a second separator is malformed and rejected before the command resolves
 * a subject, so a caller cannot open a run over an unrepresentable scope.
 */
export function parseChangesetScope(scope: string): Result<ChangesetScope> {
  const separatorIndex = scope.indexOf(VERIFY_SCOPE_SEPARATOR);
  if (separatorIndex < 0) {
    return { ok: false, error: VERIFY_SCOPE_ERROR.MALFORMED_CHANGESET };
  }
  const secondSeparatorIndex = scope.indexOf(VERIFY_SCOPE_SEPARATOR, separatorIndex + 1);
  const base = scope.slice(0, separatorIndex);
  const head = scope.slice(separatorIndex + VERIFY_SCOPE_SEPARATOR.length);
  if (
    base.length === 0
    || head.length === 0
    || secondSeparatorIndex >= 0
  ) {
    return { ok: false, error: VERIFY_SCOPE_ERROR.MALFORMED_CHANGESET };
  }
  return { ok: true, value: { base, head } };
}

/**
 * A run locator names every resolved selector a caller persists to address the run later:
 * the run token plus the verification type, scope type, scope identity, backend identity,
 * storage namespace, and the journal run path or backend target the run persists to.
 */
export interface RunLocator {
  readonly runToken: string;
  readonly verificationType: string;
  readonly scopeType: string;
  readonly scopeIdentity: string;
  readonly backendIdentity: string;
  readonly storageNamespace: string;
  readonly runTarget: string;
}

/** Assemble a run locator from the resolved selectors and run target. */
export function buildRunLocator(parts: RunLocator): RunLocator {
  return {
    runToken: parts.runToken,
    verificationType: parts.verificationType,
    scopeType: parts.scopeType,
    scopeIdentity: parts.scopeIdentity,
    backendIdentity: parts.backendIdentity,
    storageNamespace: parts.storageNamespace,
    runTarget: parts.runTarget,
  };
}

/**
 * A recorded verification input's replayable descriptor: the source the input was read from
 * and the canonical digest recorded at start, so the `input` verb replays the exact input.
 */
export interface InputDescriptor {
  readonly source: string;
  readonly digest: string;
  /** The digests of the input's bytes under every normalization that applies to them. */
  readonly contentDigests: AvailableContentDigests;
}

/**
 * Digest a recorded run input canonically over its source and content, so the same input
 * yields the same descriptor digest for replay verification independent of the run token.
 */
export function digestRunInput(
  source: string,
  content: string,
): Result<string> {
  const digest = digestDescriptorSection(
    { source, content },
    VERIFY_INPUT_DIGEST_PATH,
  );
  if (!digest.ok) return digest;
  return { ok: true, value: digest.value.sha256 };
}

/** The filename affixes for a run's persisted input record, a sibling of its run journal. */
export const VERIFY_INPUT_RECORD = {
  PREFIX: "input-",
  SUFFIX: ".json",
} as const;

/** The scope that addresses one run's persisted artifacts under the state store. */
export interface VerifyRunScope {
  readonly productDir: string;
  readonly branchSlug: string;
  readonly type: string;
  readonly runToken: string;
}

/** A recorded run input persisted at start and replayed by the `input` verb. */
export interface RecordedInput {
  readonly scopeIdentity: string;
  readonly scopeType: string;
  readonly source: string;
  readonly digest: string;
  readonly content: string;
  /** Absent from a sidecar recorded before content digests were recorded. */
  readonly contentDigests?: AvailableContentDigests;
}

/** The option spellings the content-identity diagnostics name. */
export const VERIFY_CONTENT_OPTION = {
  EXPECT_SHA256: "--expect-content-sha256",
  CHECK_FILE: "--check-file",
  CONTENT_NORMALIZATION: "--content-normalization",
} as const;

export const VERIFY_CONTENT_ERROR = {
  EXPECTED_DIGEST_MALFORMED: `${VERIFY_CONTENT_OPTION.EXPECT_SHA256} must be 64 lowercase hexadecimal characters`,
  NORMALIZATION_WITHOUT_DIGEST:
    `${VERIFY_CONTENT_OPTION.CONTENT_NORMALIZATION} requires ${VERIFY_CONTENT_OPTION.EXPECT_SHA256}`,
  NORMALIZATION_WITHOUT_FILE:
    `${VERIFY_CONTENT_OPTION.CONTENT_NORMALIZATION} requires ${VERIFY_CONTENT_OPTION.CHECK_FILE}`,
  NORMALIZATION_UNSUPPORTED: `${VERIFY_CONTENT_OPTION.CONTENT_NORMALIZATION} must be one of`,
} as const;

/** The outcomes of comparing a checked file's digest with the digest recorded at start. */
export const VERIFY_INPUT_CHECK_RESULT = {
  EQUAL: "equal",
  DIFFERENT: "different",
} as const;

export type VerifyInputCheckResult = (typeof VERIFY_INPUT_CHECK_RESULT)[keyof typeof VERIFY_INPUT_CHECK_RESULT];

/** The reasons a recorded-input check cannot report a result. */
export const VERIFY_INPUT_CHECK_FAILURE = {
  CONTENT_IDENTITY_UNAVAILABLE: "content-identity-unavailable",
  NORMALIZATION_FAILED: "normalization-failed",
  CHECK_FILE_UNREADABLE: "check-file-unreadable",
} as const;

/** The reason a recorded-input check cannot report a result, with the diagnostic that names it. */
export interface VerifyInputCheckFailureReport {
  readonly result: (typeof VERIFY_INPUT_CHECK_FAILURE)[keyof typeof VERIFY_INPUT_CHECK_FAILURE];
  readonly detail: string;
}

/** A checked file's digest set against the digest recorded at start, under one normalization. */
export interface VerifyInputCheckOutcome {
  readonly result: VerifyInputCheckResult;
  readonly expected: string;
  readonly observed: string;
  readonly normalization: ContentNormalization;
  readonly normalizationVersion?: number;
  readonly source: string;
}

const EXPECTED_DIGEST_PATTERN = /^[0-9a-f]{64}$/;

function isContentNormalization(value: string): value is ContentNormalization {
  return (Object.values(CONTENT_NORMALIZATION) as readonly string[]).includes(value);
}

function normalizationVersionOf(normalization: ContentNormalization): { readonly normalizationVersion?: number } {
  return normalization === CONTENT_NORMALIZATION.UTF8_UNIVERSAL_NEWLINES
    ? { normalizationVersion: UNIVERSAL_NEWLINE_DIGEST_VERSION }
    : {};
}

function normalizationFailure(normalization: ContentNormalization): string {
  return `the bytes are not valid UTF-8 under ${normalization} version ${UNIVERSAL_NEWLINE_DIGEST_VERSION}`;
}

/** The content normalization a request names, `none` when it names none; a name outside the supported normalizations is rejected. */
export function parseContentNormalization(named: string | undefined): Result<ContentNormalization> {
  if (named === undefined) return { ok: true, value: CONTENT_NORMALIZATION.NONE };
  if (isContentNormalization(named)) return { ok: true, value: named };
  return {
    ok: false,
    error: `${VERIFY_CONTENT_ERROR.NORMALIZATION_UNSUPPORTED} ${Object.values(CONTENT_NORMALIZATION).join(", ")}`,
  };
}

/** The content identity a `start` request expects its input to have. */
export interface StartContentExpectation {
  readonly expectedSha256: string;
  readonly normalization: ContentNormalization;
}

/** Validate the content-identity options of a `start` request before the input is read; absent options expect nothing. */
export function parseStartContentExpectation(
  expectedSha256: string | undefined,
  named: string | undefined,
): Result<StartContentExpectation | undefined> {
  if (expectedSha256 === undefined) {
    return named === undefined
      ? { ok: true, value: undefined }
      : { ok: false, error: VERIFY_CONTENT_ERROR.NORMALIZATION_WITHOUT_DIGEST };
  }
  if (!EXPECTED_DIGEST_PATTERN.test(expectedSha256)) {
    return { ok: false, error: VERIFY_CONTENT_ERROR.EXPECTED_DIGEST_MALFORMED };
  }
  const normalization = parseContentNormalization(named);
  if (!normalization.ok) return normalization;
  return { ok: true, value: { expectedSha256, normalization: normalization.value } };
}

/** Compare the bytes `start` captured with the expected digest under the named normalization. */
export function checkStartContentExpectation(
  bytes: Uint8Array,
  expectation: StartContentExpectation,
): Result<void> {
  const observed = digestUnderNormalization(bytes, expectation.normalization);
  if (observed === undefined) {
    return {
      ok: false,
      error: `${VERIFY_INPUT_CHECK_FAILURE.NORMALIZATION_FAILED}: ${normalizationFailure(expectation.normalization)}`,
    };
  }
  if (observed === expectation.expectedSha256) return { ok: true, value: undefined };
  return {
    ok: false,
    error:
      `the captured input digest ${observed} under ${expectation.normalization} does not equal the expected digest ${expectation.expectedSha256}`,
  };
}

/** Set a checked file's bytes against the digest a run recorded at start, under one normalization. */
export function checkRecordedContentIdentity(
  record: RecordedInput,
  normalization: ContentNormalization,
  checkedBytes: Uint8Array,
): Result<VerifyInputCheckOutcome, VerifyInputCheckFailureReport> {
  const expected = record.contentDigests?.[normalization]?.sha256;
  if (expected === undefined) {
    return {
      ok: false,
      error: {
        result: VERIFY_INPUT_CHECK_FAILURE.CONTENT_IDENTITY_UNAVAILABLE,
        detail: `the run recorded no digest of its input under ${normalization}`,
      },
    };
  }
  const observed = digestUnderNormalization(checkedBytes, normalization);
  if (observed === undefined) {
    return {
      ok: false,
      error: { result: VERIFY_INPUT_CHECK_FAILURE.NORMALIZATION_FAILED, detail: normalizationFailure(normalization) },
    };
  }
  return {
    ok: true,
    value: {
      result: observed === expected ? VERIFY_INPUT_CHECK_RESULT.EQUAL : VERIFY_INPUT_CHECK_RESULT.DIFFERENT,
      expected,
      observed,
      normalization,
      ...normalizationVersionOf(normalization),
      source: record.source,
    },
  };
}

/**
 * The run's storage namespace — the state-store runs directory
 * `.spx/branch/<branch-slug>/<type>/runs` its journal and input record persist under.
 */
export function verifyRunsDir(
  scope: Omit<VerifyRunScope, "runToken">,
): Result<string> {
  const branchScope = branchScopeDir(scope.productDir, scope.branchSlug);
  if (!branchScope.ok) return branchScope;
  return runsDir(branchScope.value, scope.type);
}

/**
 * The directories below `ancestor` that lead to `target`, nearest first, ending with `target`: the
 * directories creating `target` under an existing `ancestor` brings into being. Empty when
 * `target` is `ancestor`.
 */
export function missingDirectoriesBelow(ancestor: string, target: string): readonly string[] {
  const segments = relative(ancestor, target).split(sep).filter((segment) => segment.length > 0);
  return segments.map((_, index) => join(ancestor, ...segments.slice(0, index + 1)));
}

/**
 * The run's input-record path, a validated sibling of its run journal in the runs directory.
 * The run token is validated for path safety, so a caller-supplied token cannot escape the
 * runs directory.
 */
export function verifyInputRecordPath(scope: VerifyRunScope): Result<string> {
  const runs = verifyRunsDir(scope);
  if (!runs.ok) return runs;
  const token = validateScopeToken(scope.runToken);
  if (!token.ok) return token;
  return {
    ok: true,
    value: join(
      runs.value,
      `${VERIFY_INPUT_RECORD.PREFIX}${token.value}${VERIFY_INPUT_RECORD.SUFFIX}`,
    ),
  };
}

/** The path tokens of a run's payload directory beneath its verification type's branch scope. */
export const VERIFY_PAYLOAD_PATH = {
  ROOT: "payloads",
  RUN_DIRECTORY_PREFIX: "run-",
} as const;

/** The reasons a run-relative payload name is refused. */
export const VERIFY_PAYLOAD_ERROR = {
  NAME_REQUIRED: "a run-relative payload name must name a file in the run's payload directory",
  OUTSIDE_PAYLOAD_DIRECTORY: "the run-relative payload name resolves outside the run's payload directory",
} as const;

/**
 * The payload root of one verification type under one branch key —
 * `.spx/branch/<branch-slug>/<type>/payloads` — which holds the payload directories of that type's runs.
 */
export function verifyPayloadRootDir(scope: Omit<VerifyRunScope, "runToken">): Result<string> {
  const branchScope = branchScopeDir(scope.productDir, scope.branchSlug);
  if (!branchScope.ok) return branchScope;
  return composeScopeDir(branchScope.value, scope.type, VERIFY_PAYLOAD_PATH.ROOT);
}

/**
 * The payload directory one run owns, `run-<run-token>` inside its type's payload root. The run token is
 * validated for path safety, so a caller-supplied token cannot escape the payload root.
 */
export function verifyPayloadDir(scope: VerifyRunScope): Result<string> {
  const root = verifyPayloadRootDir(scope);
  if (!root.ok) return root;
  const token = validateScopeToken(scope.runToken);
  if (!token.ok) return token;
  return { ok: true, value: join(root.value, `${VERIFY_PAYLOAD_PATH.RUN_DIRECTORY_PREFIX}${token.value}`) };
}

/** The run token a payload directory's name carries, or `undefined` for a name that names no run. */
export function runTokenOfPayloadDirectoryName(name: string): string | undefined {
  if (!name.startsWith(VERIFY_PAYLOAD_PATH.RUN_DIRECTORY_PREFIX)) return undefined;
  const token = name.slice(VERIFY_PAYLOAD_PATH.RUN_DIRECTORY_PREFIX.length);
  return validateScopeToken(token).ok ? token : undefined;
}

/**
 * The path a run-relative payload name addresses inside a payload directory, refused when the name is
 * blank or climbs outside the directory lexically. Symbolic links are resolved by the caller, which
 * applies {@link isInsidePayloadDirectory} to the resolved path.
 */
export function runRelativePayloadPath(payloadDirectory: string, name: string): Result<string> {
  if (name.trim().length === 0) return { ok: false, error: VERIFY_PAYLOAD_ERROR.NAME_REQUIRED };
  const candidate = isAbsolute(name) ? normalize(name) : join(payloadDirectory, name);
  return isInsidePayloadDirectory(payloadDirectory, candidate)
    ? { ok: true, value: candidate }
    : { ok: false, error: VERIFY_PAYLOAD_ERROR.OUTSIDE_PAYLOAD_DIRECTORY };
}

/** Whether `candidate` lies strictly inside `payloadDirectory`, both read as the same kind of path. */
export function isInsidePayloadDirectory(payloadDirectory: string, candidate: string): boolean {
  const path = relative(payloadDirectory, candidate);
  return path.length > 0 && !isAbsolute(path) && path.split(sep)[0] !== "..";
}

/** The CloudEvents `attempt` an append event carries; verify records one attempt per idempotent append. */
export const VERIFY_APPEND_ATTEMPT = 1;

/** Parse an append payload source's content as JSON, returning `undefined` for malformed input. */
export function parseAppendPayload(raw: string): JsonValue | undefined {
  try {
    return JSON.parse(raw) as JsonValue;
  } catch {
    return undefined;
  }
}

function isJsonRecord(
  value: JsonValue | undefined,
): value is { readonly [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRequiredString(
  record: { readonly [key: string]: JsonValue },
  field: string,
): string | undefined {
  const value = record[field];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function readRequiredStringValue(
  record: { readonly [key: string]: JsonValue },
  field: string,
): string | undefined {
  const value = record[field];
  return typeof value === "string" ? value : undefined;
}

const OPTIONAL_FIELD_STATE = {
  ABSENT: "absent",
  INVALID: "invalid",
  PRESENT: "present",
} as const;

type OptionalField<T> =
  | { readonly state: typeof OPTIONAL_FIELD_STATE.ABSENT }
  | { readonly state: typeof OPTIONAL_FIELD_STATE.INVALID }
  | { readonly state: typeof OPTIONAL_FIELD_STATE.PRESENT; readonly value: T };

function readOptionalString(
  record: { readonly [key: string]: JsonValue },
  field: string,
): OptionalField<string> {
  if (!(field in record)) return { state: OPTIONAL_FIELD_STATE.ABSENT };
  const value = record[field];
  return typeof value === "string" && value.length > 0
    ? { state: OPTIONAL_FIELD_STATE.PRESENT, value }
    : { state: OPTIONAL_FIELD_STATE.INVALID };
}

function readOptionalPositiveInteger(
  record: { readonly [key: string]: JsonValue },
  field: string,
): OptionalField<number> {
  if (!(field in record)) return { state: OPTIONAL_FIELD_STATE.ABSENT };
  const value = record[field];
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? { state: OPTIONAL_FIELD_STATE.PRESENT, value }
    : { state: OPTIONAL_FIELD_STATE.INVALID };
}

function optionalFieldValue<T>(field: OptionalField<T>): T | undefined {
  return field.state === OPTIONAL_FIELD_STATE.PRESENT ? field.value : undefined;
}

function readRequiredRecord(
  record: { readonly [key: string]: JsonValue },
  field: string,
): { readonly [key: string]: JsonValue } | undefined {
  const value = record[field];
  return isJsonRecord(value) ? value : undefined;
}

function readOptionalRecord(
  record: { readonly [key: string]: JsonValue },
  field: string,
): OptionalField<{ readonly [key: string]: JsonValue }> {
  if (!(field in record)) return { state: OPTIONAL_FIELD_STATE.ABSENT };
  const value = record[field];
  return isJsonRecord(value)
    ? { state: OPTIONAL_FIELD_STATE.PRESENT, value }
    : { state: OPTIONAL_FIELD_STATE.INVALID };
}

/**
 * Read several required string fields at once, refusing at the first one missing or malformed.
 * Reading them as a set keeps a validator's per-field reasons without one branch per field.
 */
function readRequiredStrings<K extends string>(
  record: { readonly [key: string]: JsonValue },
  fields: readonly K[],
  ...path: readonly string[]
): EvidenceValidationResult<{ readonly [field in K]: string }> {
  const read = {} as { [field in K]: string };
  for (const field of fields) {
    const value = readRequiredString(record, field);
    if (value === undefined) return rejectEvidenceField(...path, field);
    read[field] = value;
  }
  return acceptEvidence(read);
}

/**
 * Check several already-read optional fields at once, refusing at the first malformed one. An
 * absent optional field is valid; only a present-but-malformed value refuses.
 */
function requireValidOptionalFields(
  reads: readonly (readonly [string, OptionalField<unknown>])[],
  ...path: readonly string[]
): EvidenceValidationResult<undefined> {
  const invalid = reads.find(([, field]) => field.state === OPTIONAL_FIELD_STATE.INVALID);
  return invalid === undefined ? acceptEvidence(undefined) : rejectEvidenceField(...path, invalid[0]);
}

function isReviewFindingDisposition(
  value: JsonValue | undefined,
): value is ReviewFindingDisposition {
  return (
    Object.values(REVIEW_FINDING_DISPOSITION) as readonly string[]
  ).includes(value as string);
}

function isReviewScopeCoverageState(
  value: JsonValue | undefined,
): value is ReviewScopeCoverageState {
  return (
    typeof value === "string"
    && (Object.values(REVIEW_SCOPE_COVERAGE_STATE) as readonly string[]).includes(value)
  );
}

function isReviewAnchorSide(value: JsonValue | undefined): value is ReviewAnchorSide {
  return (
    typeof value === "string"
    && (Object.values(REVIEW_ANCHOR_SIDE) as readonly string[]).includes(value)
  );
}

function isReviewTerminalState(value: JsonValue | undefined): value is ReviewTerminalState {
  return (
    typeof value === "string"
    && (Object.values(REVIEW_TERMINAL_STATE) as readonly string[]).includes(value)
  );
}

function isAuditClass(value: JsonValue | undefined): value is AuditClass {
  return typeof value === "string" && (Object.values(AUDIT_CLASS) as readonly string[]).includes(value);
}

function isAuditKind(value: JsonValue | undefined): value is AuditKind {
  return typeof value === "string" && (Object.values(AUDIT_KIND) as readonly string[]).includes(value);
}

function isAuditCoverageRequirement(value: JsonValue | undefined): value is AuditCoverageRequirement {
  return (
    typeof value === "string" && (Object.values(AUDIT_COVERAGE_REQUIREMENT) as readonly string[]).includes(value)
  );
}

function isAuditCoverageStatus(value: JsonValue | undefined): value is AuditCoverageStatus {
  return typeof value === "string" && (Object.values(AUDIT_COVERAGE_STATUS) as readonly string[]).includes(value);
}

function isAuditFindingSeverity(value: JsonValue | undefined): value is AuditFindingSeverity {
  return typeof value === "string" && (Object.values(AUDIT_FINDING_SEVERITY) as readonly string[]).includes(value);
}

function isCompatibleAuditKind(auditClass: AuditClass, auditKind: AuditKind): boolean {
  if (auditKind === AUDIT_KIND.COVERAGE_GAP) return true;
  if (auditClass === AUDIT_CLASS.COORDINATION) return auditKind === AUDIT_KIND.CHANGE;
  if (auditClass === AUDIT_CLASS.INSTRUCTIONS) {
    return (
      auditKind === AUDIT_KIND.SKILL
      || auditKind === AUDIT_KIND.SUBAGENT
      || auditKind === AUDIT_KIND.PROMPT
      || auditKind === AUDIT_KIND.GUIDE_TEMPLATE
    );
  }
  if (auditClass === AUDIT_CLASS.SPEC) {
    return auditKind === AUDIT_KIND.SPEC || auditKind === AUDIT_KIND.ADR || auditKind === AUDIT_KIND.PDR;
  }
  if (auditClass === AUDIT_CLASS.CHANGESET) {
    return auditKind === AUDIT_KIND.COHERENCE || auditKind === AUDIT_KIND.REVIEW_UNIT;
  }
  return (
    auditKind === AUDIT_KIND.CODE
    || auditKind === AUDIT_KIND.TESTS
    || auditKind === AUDIT_KIND.ARCHITECTURE
    || auditKind === AUDIT_KIND.EVAL_EVIDENCE
  );
}

export interface EvidenceValidationInput {
  readonly payload: JsonValue;
  readonly events: readonly JournalEvent[];
  readonly selector: VerifyRunSelector;
  /** Configured trusted-runner Ed25519 public key (PEM) for verifying signed probe `manifest` units. */
  readonly probeTrustedPublicKey?: string;
}

export type EvidenceValidator = (input: EvidenceValidationInput) => EvidenceValidationResult<unknown>;
export type TerminalMetadataValidator = (input: TerminalValidationInput) => TerminalMetadataValidationResult;

function evidencePayloadValidator<T>(
  validator: (payload: JsonValue) => EvidenceValidationResult<T>,
): (input: EvidenceValidationInput) => EvidenceValidationResult<T> {
  return (input) => validator(input.payload);
}

export {
  EARLIER_REVIEW_FINDING_MARK_FIELDS,
  earlierReviewFindingMarkPath,
  isReviewJudgmentPayload,
  judgedFindingOf,
  type JudgedReviewFinding,
  type JudgedReviewFindingMetadata,
  type JudgedReviewTerminalMetadata,
  NEW_REVIEW_FINDING_MARK_FIELDS,
  newReviewFindingMarkPath,
  recordPiecePath,
  REVIEW_FINDING_GROUND,
  REVIEW_FINDING_OUTCOME,
  REVIEW_PAYLOAD_FIELD,
  REVIEW_PIECE_FORM,
  REVIEW_PIECE_FORM_FIELDS,
  REVIEW_REMOVED_SIDE,
  type ReviewFindingCarrier,
  type ReviewFindingGround,
  type ReviewFindingOutcome,
  type ReviewFindingSide,
  type ReviewJudgedChange,
  type ReviewJudgedFinding,
  reviewJudgedFindingKey,
  type ReviewJudgment,
  type ReviewPiece,
  type ReviewPieceForm,
  reviewPieceForm,
  type ReviewSecondLook,
  type ReviewWithdrawal,
  validateJudgedReviewFinding,
  validateJudgedReviewTerminalMetadata,
  validateReviewJudgment,
};

/** The required string-valued fields of the `review` finding schema, read as one set. */
const REQUIRED_REVIEW_FINDING_STRING_FIELDS = [
  REVIEW_PAYLOAD_FIELD.ORIGINAL_COMMIT,
  REVIEW_PAYLOAD_FIELD.BODY,
] as const;

/** The field names the `audit` scope, finding, and nested identity payload schemas declare. */
export const AUDIT_PAYLOAD_FIELD = {
  UNIT_ID: "unitId",
  PARENT_UNIT_ID: "parentUnitId",
  SUBJECT: "subject",
  AUDIT_CLASS: "auditClass",
  AUDIT_KIND: "auditKind",
  COVERAGE_REQUIREMENT: "coverageRequirement",
  COVERAGE_STATUS: "coverageStatus",
  PRIOR_CONTEXT: "priorContext",
  EXPECTED_PRODUCER: "expectedProducer",
  RECORDED_BY_RUN_DRIVER: "recordedByRunDriver",
  PRODUCER_IDENTITY: "producerIdentity",
  PRODUCER_PROVENANCE: "producerProvenance",
  PRODUCER_KIND: "producerKind",
  AGENT_NAME: "agentName",
  AGENT_OWNING_PLUGIN_NAME: "agentOwningPluginName",
  SKILL_NAME: "skillName",
  SKILL_OWNING_PLUGIN_NAME: "skillOwningPluginName",
  INVOCATION_ROLE: "invocationRole",
  AGENT_OWNING_PLUGIN_VERSION: "agentOwningPluginVersion",
  SKILL_OWNING_PLUGIN_VERSION: "skillOwningPluginVersion",
  TOOL_VERSION: "toolVersion",
  CHANGED_FILE_PARTITION: "changedFilePartition",
  CONCERN_PARTITION: "concernPartition",
  LANGUAGE_PARTITION: "languagePartition",
  RULE: "rule",
  SEVERITY: "severity",
  ISSUES_ENTRY: "issuesEntry",
  BASE_REF_EVIDENCE: "baseRefEvidence",
  LOCATION: "location",
  MESSAGE: "message",
  EVIDENCE: "evidence",
  OBSERVED: "observed",
  EXPECTED: "expected",
} as const;

/** The required string-valued fields of the `audit` scope schema, read as one set. */
const REQUIRED_AUDIT_SCOPE_STRING_FIELDS = [
  AUDIT_PAYLOAD_FIELD.UNIT_ID,
  AUDIT_PAYLOAD_FIELD.SUBJECT,
] as const;

/** The required string-valued fields of the `audit` finding schema, read as one set. */
const REQUIRED_AUDIT_FINDING_STRING_FIELDS = [
  AUDIT_PAYLOAD_FIELD.UNIT_ID,
  AUDIT_PAYLOAD_FIELD.RULE,
  AUDIT_PAYLOAD_FIELD.LOCATION,
  AUDIT_PAYLOAD_FIELD.MESSAGE,
] as const;

/** The field names the `test` scope and finding payload schemas declare. */
export const TEST_PAYLOAD_FIELD = {
  MODULE_ID: "moduleId",
  READ_PATHS: "readPaths",
  TEST_NAME: "testName",
  ERRORS: "errors",
} as const;

const REQUIRED_ISSUES_ENTRY_STRING_FIELDS = [ISSUES_ENTRY_FIELD.PATH, ISSUES_ENTRY_FIELD.HEADING] as const;

function readIssuesEntryReference(
  payload: JsonValue | undefined,
  ...path: readonly string[]
): EvidenceValidationResult<IssuesEntryReference> {
  if (!isJsonRecord(payload)) return rejectEvidenceField(...path);
  return readRequiredStrings(payload, REQUIRED_ISSUES_ENTRY_STRING_FIELDS, ...path);
}

/**
 * Read the evidence a finding's disposition demands beyond the disposition itself. A `filed` or
 * `stale` finding names its `ISSUES.md` entry, and a `filed` finding additionally names the base-ref
 * evidence that places its defect outside the changeset; a `blocking` or `debt` finding may carry
 * either field but needs neither. Each field is read under the same payload path whichever axis —
 * audit `severity` or review `disposition` — selected the class.
 */
function readFindingDispositionEvidence(
  payload: { readonly [key: string]: JsonValue },
  disposition: VerifyFindingDisposition,
  fields: { readonly issuesEntry: string; readonly baseRefEvidence: string },
  ...path: readonly string[]
): EvidenceValidationResult<FindingDispositionEvidence> {
  const entry = readOptionalRecord(payload, fields.issuesEntry);
  const requiresEntry = ENTRY_REFERENCING_DISPOSITIONS.has(disposition);
  if (entry.state === OPTIONAL_FIELD_STATE.INVALID || (requiresEntry && entry.state === OPTIONAL_FIELD_STATE.ABSENT)) {
    return rejectEvidenceField(...path, fields.issuesEntry);
  }
  const issuesEntry = entry.state === OPTIONAL_FIELD_STATE.PRESENT
    ? readIssuesEntryReference(entry.value, ...path, fields.issuesEntry)
    : undefined;
  if (issuesEntry !== undefined && !issuesEntry.ok) return forwardEvidenceRejection(issuesEntry);
  const baseRef = readOptionalString(payload, fields.baseRefEvidence);
  const requiresBaseRef = disposition === VERIFY_FINDING_DISPOSITION.FILED;
  if (
    baseRef.state === OPTIONAL_FIELD_STATE.INVALID
    || (requiresBaseRef && baseRef.state === OPTIONAL_FIELD_STATE.ABSENT)
  ) {
    return rejectEvidenceField(...path, fields.baseRefEvidence);
  }
  const baseRefEvidence = optionalFieldValue(baseRef);
  return acceptEvidence({
    ...(issuesEntry === undefined ? {} : { issuesEntry: issuesEntry.value }),
    ...(baseRefEvidence === undefined ? {} : { baseRefEvidence }),
  });
}

const REVIEW_DISPOSITION_EVIDENCE_FIELDS = {
  issuesEntry: REVIEW_PAYLOAD_FIELD.ISSUES_ENTRY,
  baseRefEvidence: REVIEW_PAYLOAD_FIELD.BASE_REF_EVIDENCE,
} as const;

const AUDIT_DISPOSITION_EVIDENCE_FIELDS = {
  issuesEntry: AUDIT_PAYLOAD_FIELD.ISSUES_ENTRY,
  baseRefEvidence: AUDIT_PAYLOAD_FIELD.BASE_REF_EVIDENCE,
} as const;

function readReviewFindingMetadata(
  payload: JsonValue | undefined,
  ...path: readonly string[]
): EvidenceValidationResult<ReviewFindingMetadata> {
  if (!isJsonRecord(payload)) return rejectEvidenceField(...path);
  const { disposition, summary } = payload;
  if (!isReviewFindingDisposition(disposition)) {
    return rejectEvidenceField(...path, REVIEW_PAYLOAD_FIELD.DISPOSITION);
  }
  if (typeof summary !== "string" || summary.length === 0) {
    return rejectEvidenceField(...path, REVIEW_PAYLOAD_FIELD.SUMMARY);
  }
  const evidence = readFindingDispositionEvidence(
    payload,
    REVIEW_FINDING_DISPOSITION_CLASS[disposition],
    REVIEW_DISPOSITION_EVIDENCE_FIELDS,
    ...path,
  );
  if (!evidence.ok) return forwardEvidenceRejection(evidence);
  return acceptEvidence({ disposition, summary, ...evidence.value });
}

/** Whether the payload carries a field at all, well-formed or not. */
function carriesField(record: { readonly [key: string]: JsonValue }, field: string): boolean {
  return field in record;
}

function readAnchoredReviewFinding(
  payload: { readonly [key: string]: JsonValue },
  common: Omit<UnanchoredReviewFinding, "path">,
  lineValue: number | undefined,
  positionValue: number | undefined,
  pathValue: string | undefined,
): EvidenceValidationResult<ReviewFinding> {
  if (!carriesField(payload, REVIEW_PAYLOAD_FIELD.SIDE)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.SIDE);
  const { side } = payload;
  if (!isReviewAnchorSide(side)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.SIDE);
  if (!carriesField(payload, REVIEW_PAYLOAD_FIELD.DIFF_HUNK)) {
    return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.DIFF_HUNK);
  }
  const diffHunk = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.DIFF_HUNK);
  if (diffHunk === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.DIFF_HUNK);
  if (lineValue === undefined && positionValue === undefined) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_FINDING_ANCHOR, [
      [REVIEW_PAYLOAD_FIELD.LINE],
      [REVIEW_PAYLOAD_FIELD.POSITION],
    ]);
  }
  if (pathValue === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.PATH);
  return acceptEvidence({
    ...common,
    path: pathValue,
    side,
    diffHunk,
    ...(lineValue === undefined ? {} : { line: lineValue }),
    ...(positionValue === undefined ? {} : { position: positionValue }),
  });
}

/**
 * Validate a `review` finding payload as a platform-neutral review comment in one of two shapes.
 * An anchored finding carries a path, a line or position, a side, and a diff hunk; an unanchored
 * finding carries none of line, position, side, and diff hunk, and a path only when it concerns
 * one path. A payload carrying part of the anchor is neither shape and is rejected, naming the
 * missing field.
 */
export function validateReviewFinding(payload: JsonValue): EvidenceValidationResult<ReviewFinding> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const newMark = newReviewFindingMarkPath(payload);
  const earlierMark = earlierReviewFindingMarkPath(payload);
  if (newMark !== undefined && earlierMark !== undefined) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_FINDING_NOT_IN_EARLIER_FORM, [earlierMark]);
  }
  const required = readRequiredStrings(payload, REQUIRED_REVIEW_FINDING_STRING_FIELDS);
  if (!required.ok) return forwardEvidenceRejection(required);
  const finding = readReviewFindingMetadata(payload.finding, REVIEW_PAYLOAD_FIELD.FINDING);
  if (!finding.ok) return forwardEvidenceRejection(finding);
  const line = readOptionalPositiveInteger(payload, REVIEW_PAYLOAD_FIELD.LINE);
  const position = readOptionalPositiveInteger(payload, REVIEW_PAYLOAD_FIELD.POSITION);
  const path = readOptionalString(payload, REVIEW_PAYLOAD_FIELD.PATH);
  const providerIdentity = readOptionalString(payload, REVIEW_PAYLOAD_FIELD.PROVIDER_IDENTITY);
  const url = readOptionalString(payload, REVIEW_PAYLOAD_FIELD.URL);
  const optional = requireValidOptionalFields([
    [REVIEW_PAYLOAD_FIELD.LINE, line],
    [REVIEW_PAYLOAD_FIELD.POSITION, position],
    [REVIEW_PAYLOAD_FIELD.PATH, path],
    [REVIEW_PAYLOAD_FIELD.PROVIDER_IDENTITY, providerIdentity],
    [REVIEW_PAYLOAD_FIELD.URL, url],
  ]);
  if (!optional.ok) return forwardEvidenceRejection(optional);
  const lineValue = optionalFieldValue(line);
  const positionValue = optionalFieldValue(position);
  const pathValue = optionalFieldValue(path);
  const providerIdentityValue = optionalFieldValue(providerIdentity);
  const urlValue = optionalFieldValue(url);
  const common = {
    originalCommit: required.value[REVIEW_PAYLOAD_FIELD.ORIGINAL_COMMIT],
    body: required.value[REVIEW_PAYLOAD_FIELD.BODY],
    finding: finding.value,
    ...(providerIdentityValue === undefined ? {} : { providerIdentity: providerIdentityValue }),
    ...(urlValue === undefined ? {} : { url: urlValue }),
  };
  const carriesAnchor = [
    REVIEW_PAYLOAD_FIELD.LINE,
    REVIEW_PAYLOAD_FIELD.POSITION,
    REVIEW_PAYLOAD_FIELD.SIDE,
    REVIEW_PAYLOAD_FIELD.DIFF_HUNK,
  ].some((field) => carriesField(payload, field));
  if (!carriesAnchor) {
    return acceptEvidence({ ...common, ...(pathValue === undefined ? {} : { path: pathValue }) });
  }
  return readAnchoredReviewFinding(payload, common, lineValue, positionValue, pathValue);
}

export function validateReviewScope(payload: JsonValue): EvidenceValidationResult<ReviewScopeUnit> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const path = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.PATH);
  if (path === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.PATH);
  const commit = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.COMMIT);
  if (commit === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.COMMIT);
  const { side, coverageState } = payload;
  if (!isReviewAnchorSide(side)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.SIDE);
  if (!isReviewScopeCoverageState(coverageState)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.COVERAGE_STATE);
  const line = readOptionalPositiveInteger(payload, REVIEW_PAYLOAD_FIELD.LINE);
  if (line.state === OPTIONAL_FIELD_STATE.INVALID) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.LINE);
  const position = readOptionalPositiveInteger(payload, REVIEW_PAYLOAD_FIELD.POSITION);
  if (position.state === OPTIONAL_FIELD_STATE.INVALID) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.POSITION);
  const providerIdentity = readOptionalString(payload, REVIEW_PAYLOAD_FIELD.PROVIDER_IDENTITY);
  if (providerIdentity.state === OPTIONAL_FIELD_STATE.INVALID) {
    return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.PROVIDER_IDENTITY);
  }
  const url = readOptionalString(payload, REVIEW_PAYLOAD_FIELD.URL);
  if (url.state === OPTIONAL_FIELD_STATE.INVALID) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.URL);
  const lineValue = optionalFieldValue(line);
  const positionValue = optionalFieldValue(position);
  const providerIdentityValue = optionalFieldValue(providerIdentity);
  const urlValue = optionalFieldValue(url);
  return acceptEvidence({
    path,
    side,
    commit,
    coverageState,
    ...(providerIdentityValue === undefined ? {} : { providerIdentity: providerIdentityValue }),
    ...(lineValue === undefined ? {} : { line: lineValue }),
    ...(positionValue === undefined ? {} : { position: positionValue }),
    ...(urlValue === undefined ? {} : { url: urlValue }),
  });
}

export function validateReviewTerminalMetadata(payload: JsonValue): EvidenceValidationResult<ReviewTerminalMetadata> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  if (Object.hasOwn(payload, REVIEW_PAYLOAD_FIELD.JUDGES)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.JUDGES);
  if (Object.hasOwn(payload, REVIEW_PAYLOAD_FIELD.WITHDRAWN)) {
    return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.WITHDRAWN);
  }
  const actor = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.ACTOR);
  if (actor === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.ACTOR);
  const body = readRequiredStringValue(payload, REVIEW_PAYLOAD_FIELD.BODY);
  if (body === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.BODY);
  const submittedAt = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.SUBMITTED_AT);
  if (submittedAt === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.SUBMITTED_AT);
  const commit = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.COMMIT);
  if (commit === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.COMMIT);
  const { state } = payload;
  if (!isReviewTerminalState(state)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.STATE);
  const providerIdentity = readOptionalString(payload, REVIEW_PAYLOAD_FIELD.PROVIDER_IDENTITY);
  if (providerIdentity.state === OPTIONAL_FIELD_STATE.INVALID) {
    return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.PROVIDER_IDENTITY);
  }
  const url = readOptionalString(payload, REVIEW_PAYLOAD_FIELD.URL);
  if (url.state === OPTIONAL_FIELD_STATE.INVALID) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.URL);
  const providerIdentityValue = optionalFieldValue(providerIdentity);
  const urlValue = optionalFieldValue(url);
  return acceptEvidence({
    actor,
    state,
    body,
    submittedAt,
    commit,
    ...(providerIdentityValue === undefined ? {} : { providerIdentity: providerIdentityValue }),
    ...(urlValue === undefined ? {} : { url: urlValue }),
  });
}

export function validateReviewTerminal(input: TerminalValidationInput): TerminalMetadataValidationResult {
  const metadata = input.metadata === undefined ? undefined : validateReviewTerminalMetadata(input.metadata);
  if (metadata !== undefined && !metadata.ok) return rejectTerminalMetadata(metadata.reason);
  const validated = metadata?.value;
  // A review run seals only with a status in the review vocabulary. The journal terminal statuses
  // `isVerifyTerminalStatus` admits but review never uses — `failed`, `interrupted`, and the
  // deterministic-runner status `passed` — never seal a review, even on a clean run whose evidence and
  // metadata compute no concrete expected status; any status outside the journal vocabulary is already
  // rejected upstream before this validator runs.
  if (!REVIEW_TERMINAL_STATUSES.has(input.terminalStatus)) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.STATUS_IN_TYPE_VOCABULARY,
    );
  }
  const evidenceStatus = expectedReviewEvidenceTerminalStatus(input.events);
  const metadataStatus = expectedReviewMetadataTerminalStatus(validated);
  if (evidenceStatus !== undefined && metadataStatus !== undefined && evidenceStatus !== metadataStatus) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.METADATA_MATCHES_EVIDENCE,
    );
  }
  const expectedStatus = evidenceStatus ?? metadataStatus;
  if (expectedStatus !== undefined && input.terminalStatus !== expectedStatus) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.STATUS_MATCHES_EVIDENCE,
    );
  }
  if (validated === undefined) return { ok: true, value: undefined };
  return {
    ok: true,
    value: {
      actor: validated.actor,
      state: validated.state,
      body: validated.body,
      submittedAt: validated.submittedAt,
      commit: validated.commit,
      ...(validated.providerIdentity === undefined ? {} : { providerIdentity: validated.providerIdentity }),
      ...(validated.url === undefined ? {} : { url: validated.url }),
    },
  };
}

function validateAuditProducerIdentity(
  payload: JsonValue | undefined,
  ...path: readonly string[]
): EvidenceValidationResult<AuditProducerIdentity> {
  if (!isJsonRecord(payload)) return rejectEvidenceField(...path);
  const producerKind = readRequiredString(payload, AUDIT_PAYLOAD_FIELD.PRODUCER_KIND);
  if (producerKind === undefined) return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.PRODUCER_KIND);
  const agentName = readRequiredString(payload, AUDIT_PAYLOAD_FIELD.AGENT_NAME);
  if (agentName === undefined) return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.AGENT_NAME);
  const agentOwningPluginName = readRequiredString(payload, AUDIT_PAYLOAD_FIELD.AGENT_OWNING_PLUGIN_NAME);
  if (agentOwningPluginName === undefined) {
    return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.AGENT_OWNING_PLUGIN_NAME);
  }
  const skillName = readRequiredString(payload, AUDIT_PAYLOAD_FIELD.SKILL_NAME);
  if (skillName === undefined) return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.SKILL_NAME);
  const skillOwningPluginName = readRequiredString(payload, AUDIT_PAYLOAD_FIELD.SKILL_OWNING_PLUGIN_NAME);
  if (skillOwningPluginName === undefined) {
    return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.SKILL_OWNING_PLUGIN_NAME);
  }
  const invocationRole = readRequiredString(payload, AUDIT_PAYLOAD_FIELD.INVOCATION_ROLE);
  if (invocationRole === undefined) return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.INVOCATION_ROLE);
  return acceptEvidence({
    producerKind,
    agentName,
    agentOwningPluginName,
    skillName,
    skillOwningPluginName,
    invocationRole,
  });
}

function validateAuditProducerProvenance(
  payload: JsonValue | undefined,
  ...path: readonly string[]
): EvidenceValidationResult<AuditProducerProvenance> {
  if (!isJsonRecord(payload)) return rejectEvidenceField(...path);
  const agentOwningPluginVersion = readRequiredString(payload, AUDIT_PAYLOAD_FIELD.AGENT_OWNING_PLUGIN_VERSION);
  if (agentOwningPluginVersion === undefined) {
    return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.AGENT_OWNING_PLUGIN_VERSION);
  }
  const skillOwningPluginVersion = readRequiredString(payload, AUDIT_PAYLOAD_FIELD.SKILL_OWNING_PLUGIN_VERSION);
  if (skillOwningPluginVersion === undefined) {
    return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.SKILL_OWNING_PLUGIN_VERSION);
  }
  const toolVersion = readOptionalString(payload, AUDIT_PAYLOAD_FIELD.TOOL_VERSION);
  if (toolVersion.state === OPTIONAL_FIELD_STATE.INVALID) {
    return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.TOOL_VERSION);
  }
  const toolVersionValue = optionalFieldValue(toolVersion);
  return acceptEvidence({
    agentOwningPluginVersion,
    skillOwningPluginVersion,
    ...(toolVersionValue === undefined ? {} : { toolVersion: toolVersionValue }),
  });
}

function validateAuditPriorContextPartitions(
  payload: JsonValue | undefined,
  ...path: readonly string[]
): EvidenceValidationResult<AuditPriorContextPartitions> {
  if (!isJsonRecord(payload)) return rejectEvidenceField(...path);
  const changedFilePartition = readRequiredString(payload, AUDIT_PAYLOAD_FIELD.CHANGED_FILE_PARTITION);
  if (changedFilePartition === undefined) {
    return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.CHANGED_FILE_PARTITION);
  }
  const concernPartition = readRequiredString(payload, AUDIT_PAYLOAD_FIELD.CONCERN_PARTITION);
  if (concernPartition === undefined) return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.CONCERN_PARTITION);
  const languagePartition = readOptionalString(payload, AUDIT_PAYLOAD_FIELD.LANGUAGE_PARTITION);
  if (languagePartition.state === OPTIONAL_FIELD_STATE.INVALID) {
    return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.LANGUAGE_PARTITION);
  }
  const languagePartitionValue = optionalFieldValue(languagePartition);
  return acceptEvidence({
    changedFilePartition,
    concernPartition,
    ...(languagePartitionValue === undefined ? {} : { languagePartition: languagePartitionValue }),
  });
}

function auditKindAllowsProducerProvenance(
  auditKind: AuditKind,
  producerProvenance: AuditProducerProvenance | undefined,
): boolean {
  return auditKind !== AUDIT_KIND.COVERAGE_GAP || producerProvenance === undefined;
}

function auditKindAllowsCoverageStatus(auditKind: AuditKind, coverageStatus: AuditCoverageStatus): boolean {
  return (
    auditKind !== AUDIT_KIND.COVERAGE_GAP
    || (
      coverageStatus !== AUDIT_COVERAGE_STATUS.AUDITED
      && coverageStatus !== AUDIT_COVERAGE_STATUS.NOT_APPLICABLE
    )
  );
}

/** An audit unit's typed vocabulary fields, once each is a member of its own closed registry. */
interface AuditScopeClassification {
  readonly auditClass: AuditClass;
  readonly auditKind: AuditKind;
  readonly coverageRequirement: AuditCoverageRequirement;
  readonly coverageStatus: AuditCoverageStatus;
}

/**
 * Read an audit unit's class, kind, coverage requirement, and coverage status, refusing the
 * first field outside its registry and then the two pairings the audit payload decision
 * constrains: kind against class, and a coverage-gap unit against a covered status.
 */
function readAuditScopeClassification(
  payload: { readonly [key: string]: JsonValue },
): EvidenceValidationResult<AuditScopeClassification> {
  const { auditClass, auditKind, coverageRequirement, coverageStatus } = payload;
  if (!isAuditClass(auditClass)) return rejectEvidenceField(AUDIT_PAYLOAD_FIELD.AUDIT_CLASS);
  if (!isAuditKind(auditKind)) return rejectEvidenceField(AUDIT_PAYLOAD_FIELD.AUDIT_KIND);
  if (!isCompatibleAuditKind(auditClass, auditKind)) {
    return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.AUDIT_KIND_MATCHES_CLASS);
  }
  if (!isAuditCoverageRequirement(coverageRequirement)) {
    return rejectEvidenceField(AUDIT_PAYLOAD_FIELD.COVERAGE_REQUIREMENT);
  }
  if (!isAuditCoverageStatus(coverageStatus)) return rejectEvidenceField(AUDIT_PAYLOAD_FIELD.COVERAGE_STATUS);
  if (!auditKindAllowsCoverageStatus(auditKind, coverageStatus)) {
    return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.AUDIT_COVERAGE_GAP_IS_UNCOVERED);
  }
  return acceptEvidence({ auditClass, auditKind, coverageRequirement, coverageStatus });
}

/** Validate an audit unit's producer provenance when the optional field is present. */
function readOptionalAuditProducerProvenance(
  field: OptionalField<{ readonly [key: string]: JsonValue }>,
): EvidenceValidationResult<AuditProducerProvenance | undefined> {
  if (field.state !== OPTIONAL_FIELD_STATE.PRESENT) return acceptEvidence(undefined);
  return validateAuditProducerProvenance(field.value, AUDIT_PAYLOAD_FIELD.PRODUCER_PROVENANCE);
}

export function validateAuditScope(payload: JsonValue): EvidenceValidationResult<AuditScopeUnit> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const required = readRequiredStrings(payload, REQUIRED_AUDIT_SCOPE_STRING_FIELDS);
  if (!required.ok) return forwardEvidenceRejection(required);
  const unitId = required.value[AUDIT_PAYLOAD_FIELD.UNIT_ID];
  const subject = required.value[AUDIT_PAYLOAD_FIELD.SUBJECT];
  const classification = readAuditScopeClassification(payload);
  if (!classification.ok) return forwardEvidenceRejection(classification);
  const { auditClass, auditKind, coverageRequirement, coverageStatus } = classification.value;
  const priorContext = validateAuditPriorContextPartitions(
    readRequiredRecord(payload, AUDIT_PAYLOAD_FIELD.PRIOR_CONTEXT),
    AUDIT_PAYLOAD_FIELD.PRIOR_CONTEXT,
  );
  if (!priorContext.ok) return forwardEvidenceRejection(priorContext);
  const expectedProducer = validateAuditProducerIdentity(
    readRequiredRecord(payload, AUDIT_PAYLOAD_FIELD.EXPECTED_PRODUCER),
    AUDIT_PAYLOAD_FIELD.EXPECTED_PRODUCER,
  );
  if (!expectedProducer.ok) return forwardEvidenceRejection(expectedProducer);
  const recordedByRunDriver = validateAuditProducerIdentity(
    readRequiredRecord(payload, AUDIT_PAYLOAD_FIELD.RECORDED_BY_RUN_DRIVER),
    AUDIT_PAYLOAD_FIELD.RECORDED_BY_RUN_DRIVER,
  );
  if (!recordedByRunDriver.ok) return forwardEvidenceRejection(recordedByRunDriver);
  const parentUnitId = readOptionalString(payload, AUDIT_PAYLOAD_FIELD.PARENT_UNIT_ID);
  const producerProvenanceField = readOptionalRecord(payload, AUDIT_PAYLOAD_FIELD.PRODUCER_PROVENANCE);
  const optional = requireValidOptionalFields([
    [AUDIT_PAYLOAD_FIELD.PARENT_UNIT_ID, parentUnitId],
    [AUDIT_PAYLOAD_FIELD.PRODUCER_PROVENANCE, producerProvenanceField],
  ]);
  if (!optional.ok) return forwardEvidenceRejection(optional);
  const producerProvenance = readOptionalAuditProducerProvenance(producerProvenanceField);
  if (!producerProvenance.ok) return forwardEvidenceRejection(producerProvenance);
  const producerProvenanceValue = producerProvenance.value;
  const parentUnitIdValue = optionalFieldValue(parentUnitId);
  if (parentUnitIdValue === unitId) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.AUDIT_PARENT_IS_NOT_SELF);
  if (!auditKindAllowsProducerProvenance(auditKind, producerProvenanceValue)) {
    return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.AUDIT_COVERAGE_GAP_HAS_NO_PROVENANCE);
  }
  return acceptEvidence({
    unitId,
    auditClass,
    auditKind,
    subject,
    coverageRequirement,
    coverageStatus,
    priorContext: priorContext.value,
    expectedProducer: expectedProducer.value,
    recordedByRunDriver: recordedByRunDriver.value,
    ...(parentUnitIdValue === undefined ? {} : { parentUnitId: parentUnitIdValue }),
    ...(producerProvenanceValue === undefined ? {} : { producerProvenance: producerProvenanceValue }),
  });
}

function validateAuditFindingEvidence(
  evidence: { readonly [key: string]: JsonValue } | undefined,
  ...path: readonly string[]
): EvidenceValidationResult<AuditFinding["evidence"]> {
  if (evidence === undefined) return rejectEvidenceField(...path);
  const observed = readRequiredString(evidence, AUDIT_PAYLOAD_FIELD.OBSERVED);
  if (observed === undefined) return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.OBSERVED);
  const expected = readRequiredString(evidence, AUDIT_PAYLOAD_FIELD.EXPECTED);
  if (expected === undefined) return rejectEvidenceField(...path, AUDIT_PAYLOAD_FIELD.EXPECTED);
  return acceptEvidence({ observed, expected });
}

export function validateAuditFinding(payload: JsonValue): EvidenceValidationResult<AuditFinding> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const required = readRequiredStrings(payload, REQUIRED_AUDIT_FINDING_STRING_FIELDS);
  if (!required.ok) return forwardEvidenceRejection(required);
  const { severity } = payload;
  if (!isAuditFindingSeverity(severity)) return rejectEvidenceField(AUDIT_PAYLOAD_FIELD.SEVERITY);
  const dispositionEvidence = readFindingDispositionEvidence(payload, severity, AUDIT_DISPOSITION_EVIDENCE_FIELDS);
  if (!dispositionEvidence.ok) return forwardEvidenceRejection(dispositionEvidence);
  const producerIdentity = validateAuditProducerIdentity(
    readRequiredRecord(payload, AUDIT_PAYLOAD_FIELD.PRODUCER_IDENTITY),
    AUDIT_PAYLOAD_FIELD.PRODUCER_IDENTITY,
  );
  if (!producerIdentity.ok) return forwardEvidenceRejection(producerIdentity);
  const producerProvenance = validateAuditProducerProvenance(
    readRequiredRecord(payload, AUDIT_PAYLOAD_FIELD.PRODUCER_PROVENANCE),
    AUDIT_PAYLOAD_FIELD.PRODUCER_PROVENANCE,
  );
  if (!producerProvenance.ok) return forwardEvidenceRejection(producerProvenance);
  const evidence = validateAuditFindingEvidence(
    readRequiredRecord(payload, AUDIT_PAYLOAD_FIELD.EVIDENCE),
    AUDIT_PAYLOAD_FIELD.EVIDENCE,
  );
  if (!evidence.ok) return forwardEvidenceRejection(evidence);
  return acceptEvidence({
    unitId: required.value[AUDIT_PAYLOAD_FIELD.UNIT_ID],
    producerIdentity: producerIdentity.value,
    producerProvenance: producerProvenance.value,
    rule: required.value[AUDIT_PAYLOAD_FIELD.RULE],
    severity,
    ...dispositionEvidence.value,
    location: required.value[AUDIT_PAYLOAD_FIELD.LOCATION],
    message: required.value[AUDIT_PAYLOAD_FIELD.MESSAGE],
    evidence: evidence.value,
  });
}

export function auditFindingReferencesRecordedScope(
  events: readonly JournalEvent[],
  finding: AuditFinding,
): boolean {
  return events.some((event) => {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.SCOPE || !isJsonRecord(event.data)) return false;
    const scope = validateAuditScope(event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD]);
    return scope.ok && scope.value.unitId === finding.unitId;
  });
}

function validateAuditFindingForRun(input: EvidenceValidationInput): EvidenceValidationResult<AuditFinding> {
  const finding = validateAuditFinding(input.payload);
  if (!finding.ok) return finding;
  return auditFindingReferencesRecordedScope(input.events, finding.value)
    ? finding
    : rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.AUDIT_FINDING_UNIT_IS_RECORDED);
}

/** One inspected test module recorded as `test` scope evidence, owned by the verify domain. */
export interface TestScopeUnit {
  readonly moduleId: string;
  readonly readPaths?: readonly string[];
}

/** One failing test case recorded as a `test` finding, owned by the verify domain. */
export interface TestFinding {
  readonly moduleId: string;
  readonly testName: string;
  readonly errors: readonly string[];
}

/** Validate a `test` scope payload as one inspected test module. */
export function validateTestScope(payload: JsonValue): EvidenceValidationResult<TestScopeUnit> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const moduleId = readRequiredString(payload, TEST_PAYLOAD_FIELD.MODULE_ID);
  if (moduleId === undefined) return rejectEvidenceField(TEST_PAYLOAD_FIELD.MODULE_ID);
  const readPaths = readTestScopeReadPaths(payload);
  if (!readPaths.ok) return forwardEvidenceRejection(readPaths);
  return acceptEvidence(readPaths.value === undefined ? { moduleId } : { moduleId, readPaths: readPaths.value });
}

/**
 * Read a `test` scope payload's read paths: absent when the payload names none, otherwise an array
 * whose every entry is a safe product-relative path, returned normalized in payload order. A
 * non-array value, an empty array, a non-string entry, an absolute path, or a parent-directory escape refuses the
 * payload naming the failing field path.
 */
function readTestScopeReadPaths(
  payload: { readonly [key: string]: JsonValue },
): EvidenceValidationResult<readonly string[] | undefined> {
  const field = TEST_PAYLOAD_FIELD.READ_PATHS;
  if (!Object.hasOwn(payload, field)) return acceptEvidence(undefined);
  const entries = payload[field];
  if (!Array.isArray(entries) || entries.length === 0) return rejectEvidenceField(field);
  return normalizeProductRelativePathEntries(entries, field);
}

/**
 * Normalize every entry of a payload path array to product-relative form, in payload order so entry
 * indexes stay those the producer sent. A non-string entry, an absolute path, or a parent-directory
 * escape refuses the payload naming the failing entry's field path.
 */
function normalizeProductRelativePathEntries(
  entries: readonly JsonValue[],
  field: string,
): EvidenceValidationResult<readonly string[]> {
  const normalized: string[] = [];
  for (const [index, entry] of entries.entries()) {
    const path = typeof entry === "string" ? normalizeVerificationContextFileSubjectPath(entry) : undefined;
    if (path === undefined) return rejectEvidenceField(field, String(index));
    normalized.push(path);
  }
  return acceptEvidence(normalized);
}

/** Validate a `test` finding payload as one failing test case with its error messages. */
export function validateTestFinding(payload: JsonValue): EvidenceValidationResult<TestFinding> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const moduleId = readRequiredString(payload, TEST_PAYLOAD_FIELD.MODULE_ID);
  if (moduleId === undefined) return rejectEvidenceField(TEST_PAYLOAD_FIELD.MODULE_ID);
  const testName = readRequiredString(payload, TEST_PAYLOAD_FIELD.TEST_NAME);
  if (testName === undefined) return rejectEvidenceField(TEST_PAYLOAD_FIELD.TEST_NAME);
  const errors = readFindingErrors(payload.errors);
  if (errors === undefined) return rejectEvidenceField(TEST_PAYLOAD_FIELD.ERRORS);
  return acceptEvidence({ moduleId, testName, errors });
}

/**
 * Read a `test` finding's error messages: an array of strings. The reporter maps a Vitest error with
 * no message to an empty string and a failing case with no error objects to an empty array, so the
 * validator accepts both — the finding's existence records the failure; the messages are diagnostic
 * detail.
 */
function readFindingErrors(value: JsonValue | undefined): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.every((entry) => typeof entry === "string") ? value : undefined;
}

/**
 * The terminal statuses a `test` run seals with — the runner-mapped subset of the journal
 * vocabulary. A deterministic test run never seals with an agentic disposition (`approved`,
 * `rejected`), so the terminal validator rejects those and any terminal metadata.
 */
const TEST_TERMINAL_STATUSES: ReadonlySet<string> = new Set([
  JOURNAL_RUN_STATE_STATUS.PASSED,
  JOURNAL_RUN_STATE_STATUS.FAILED,
  JOURNAL_RUN_STATE_STATUS.INTERRUPTED,
]);

/** Validate a `test` run's terminal completion: a runner-mapped status with no terminal metadata. */
export function validateTestTerminal(input: TerminalValidationInput): TerminalMetadataValidationResult {
  if (input.metadata !== undefined) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.METADATA_INVALID,
      TERMINAL_REQUIREMENT.NO_METADATA_ACCEPTED,
    );
  }
  if (!TEST_TERMINAL_STATUSES.has(input.terminalStatus)) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.STATUS_IN_TYPE_VOCABULARY,
    );
  }
  // A passing deterministic run produces no findings, so `passed` never seals a run whose evidence
  // already records failures — the public recorder path never marks a run with findings as passing.
  if (input.terminalStatus === JOURNAL_RUN_STATE_STATUS.PASSED && countVerifyFindings(input.events) > 0) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.PASSED_HAS_NO_FINDINGS,
    );
  }
  return { ok: true, value: undefined };
}

/** The field names the `probe` scope and finding payload schemas declare. */
export const PROBE_PAYLOAD_FIELD = {
  UNIT_KIND: "unitKind",
  SUBJECT: "subject",
  SLUG: "slug",
  REASON: "reason",
  MANIFEST: "manifest",
  SIGNATURE: "signature",
  ASSERTION_SUBJECT: "assertionSubject",
  ARTIFACT_SUBJECT: "artifactSubject",
  MESSAGE: "message",
  EVIDENCE: "evidence",
  OBSERVED: "observed",
  EXPECTED: "expected",
} as const;

/** The kinds of unit a `probe` run records as scope evidence. */
export const PROBE_UNIT_KIND = {
  /** The `probe.md` protocol the run executes; the run's first unit, equal to its file scope. */
  PROTOCOL: "protocol",
  /** An Assertion the run observes, by the row's slug in its subject spec. */
  ASSERTION: "assertion",
  /** A retained artifact of the run, a file beside the protocol. */
  ARTIFACT: "artifact",
  /** The CI-signed eight-digest trial manifest binding a trusted `driveMode: spx` run. */
  MANIFEST: "manifest",
  /** A row or area the run left unexercised, with the reason. */
  UNEXERCISED: "unexercised",
} as const;

export type ProbeUnitKind = (typeof PROBE_UNIT_KIND)[keyof typeof PROBE_UNIT_KIND];

/** A validated `manifest` scope unit binding eight composite tuple digests and a trusted-runner signature. */
export interface ProbeManifestScopeUnit {
  readonly unitKind: typeof PROBE_UNIT_KIND.MANIFEST;
  readonly subject: string;
  readonly manifest: ProbeCompositePin;
  readonly signature: string;
}

/** One unit a `probe` run records as scope evidence, owned by the verify domain. */
export type ProbeScopeUnit =
  | {
    readonly unitKind: typeof PROBE_UNIT_KIND.PROTOCOL | typeof PROBE_UNIT_KIND.ARTIFACT;
    readonly subject: string;
  }
  | { readonly unitKind: typeof PROBE_UNIT_KIND.ASSERTION; readonly subject: string; readonly slug: string }
  | ProbeManifestScopeUnit
  | { readonly unitKind: typeof PROBE_UNIT_KIND.UNEXERCISED; readonly subject: string; readonly reason: string };

/** One departure a `probe` run records as a finding, owned by the verify domain. */
export interface ProbeFinding {
  readonly assertionSubject: string;
  readonly slug: string;
  readonly artifactSubject: string;
  readonly message: string;
  readonly evidence: { readonly observed: string; readonly expected: string };
}

const PROBE_PROTOCOL_FILENAME = "probe.md";
const PROBES_DIRECTORY = "probes";
const PATH_SEGMENT_SEPARATOR = "/";
/** A slug: lowercase letters and digits in hyphen-joined groups. */
const PROBE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A probe artifact's file name: a slug, a dot, and an extension of letters and digits. */
const PROBE_ARTIFACT_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*\.[A-Za-z0-9]+$/;

function isProbeUnitKind(value: JsonValue | undefined): value is ProbeUnitKind {
  return typeof value === "string" && (Object.values(PROBE_UNIT_KIND) as readonly string[]).includes(value);
}

/** Read a payload field as a product-relative path, normalized; absent or unsafe reads as undefined. */
function readProbeSubjectPath(payload: { readonly [key: string]: JsonValue }, field: string): string | undefined {
  const value = readRequiredString(payload, field);
  return value === undefined ? undefined : normalizeVerificationContextFileSubjectPath(value);
}

/**
 * Validate a `probe` scope payload: its `unitKind`, its product-relative `subject`, and the further
 * field its kind requires — `slug` for an assertion unit, `reason` for an unexercised unit, none for
 * a protocol or artifact unit.
 */
export function validateProbeScope(payload: JsonValue): EvidenceValidationResult<ProbeScopeUnit> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const unitKind = payload[PROBE_PAYLOAD_FIELD.UNIT_KIND];
  if (!isProbeUnitKind(unitKind)) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.UNIT_KIND);
  const subject = readProbeSubjectPath(payload, PROBE_PAYLOAD_FIELD.SUBJECT);
  if (subject === undefined) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.SUBJECT);
  if (unitKind === PROBE_UNIT_KIND.ASSERTION) {
    const slug = readRequiredString(payload, PROBE_PAYLOAD_FIELD.SLUG);
    if (slug === undefined || !PROBE_SLUG_PATTERN.test(slug)) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.SLUG);
    return acceptEvidence({ unitKind, subject, slug });
  }
  if (unitKind === PROBE_UNIT_KIND.MANIFEST) {
    const manifest = validateProbeManifest(payload[PROBE_PAYLOAD_FIELD.MANIFEST], PROBE_PAYLOAD_FIELD.MANIFEST);
    if (!manifest.ok) return forwardEvidenceRejection(manifest);
    const signature = readRequiredString(payload, PROBE_PAYLOAD_FIELD.SIGNATURE);
    if (signature === undefined) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.SIGNATURE);
    return acceptEvidence({ unitKind, subject, manifest: manifest.value, signature });
  }
  if (unitKind === PROBE_UNIT_KIND.UNEXERCISED) {
    const reason = readRequiredString(payload, PROBE_PAYLOAD_FIELD.REASON);
    if (reason === undefined) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.REASON);
    return acceptEvidence({ unitKind, subject, reason });
  }
  return acceptEvidence({ unitKind, subject });
}

/** The segments a protocol path holds after its Node path: `probes/`, the probe directory, `probe.md`. */
const PROBE_PROTOCOL_TAIL_LENGTH = 3;

/**
 * Whether a path names a `probe.md` directly inside a directory under a Node's `probes/`: the spec
 * tree's root directory, one or more Node directories, the last of them an output Node, since a
 * Product holds no `probes/`, then `probes/<slug>/probe.md`.
 */
function isProbeProtocolPath(path: string): boolean {
  const segments = path.split(PATH_SEGMENT_SEPARATOR);
  const tail = segments.slice(-PROBE_PROTOCOL_TAIL_LENGTH);
  const nodePath = segments.slice(1, -PROBE_PROTOCOL_TAIL_LENGTH);
  const owner = nodePath.length === 0 ? null : parseSpecTreeNodeDirectoryName(nodePath[nodePath.length - 1] ?? "");
  return (
    segments[0] === SPEC_TREE_CONFIG.ROOT_DIRECTORY
    && tail.length === PROBE_PROTOCOL_TAIL_LENGTH
    && tail[0] === PROBES_DIRECTORY
    && PROBE_SLUG_PATTERN.test(tail[1] ?? "")
    && tail[2] === PROBE_PROTOCOL_FILENAME
    && owner !== null
    && owner.suffix !== SPEC_TREE_CONFIG.PRODUCT.NODE_SUFFIX
    && nodePath.every((segment) => parseSpecTreeNodeDirectoryName(segment) !== null)
  );
}

/** The directory of a protocol path: every segment but its file name. */
function protocolDirectoryOf(protocolSubject: string): string {
  return protocolSubject.slice(0, protocolSubject.lastIndexOf(PATH_SEGMENT_SEPARATOR));
}

/** Whether an artifact path names a `<slug>.<ext>` file, other than `probe.md`, directly in the directory. */
function isProbeArtifactPath(path: string, protocolDirectory: string): boolean {
  const prefix = `${protocolDirectory}${PATH_SEGMENT_SEPARATOR}`;
  if (!path.startsWith(prefix)) return false;
  const name = path.slice(prefix.length);
  return name !== PROBE_PROTOCOL_FILENAME && PROBE_ARTIFACT_NAME_PATTERN.test(name);
}

export function probeScopeUnitsFromEvents(events: readonly JournalEvent[]): readonly ProbeScopeUnit[] {
  return events.flatMap((event) => {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.SCOPE || !isJsonRecord(event.data)) return [];
    const scope = validateProbeScope(event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD]);
    return scope.ok ? [scope.value] : [];
  });
}

/** The newest validated `manifest` scope unit recorded in a probe run, or `undefined` when none was recorded. */
export function probeManifestUnitFromEvents(events: readonly JournalEvent[]): ProbeManifestScopeUnit | undefined {
  const manifests = probeScopeUnitsFromEvents(events).filter(
    (unit): unit is ProbeManifestScopeUnit => unit.unitKind === PROBE_UNIT_KIND.MANIFEST,
  );
  return manifests.at(-1);
}

/**
 * Validate a `probe` scope payload against the run: the first unit is the protocol unit equal to the
 * run's file scope, no later unit is a protocol unit, an artifact unit names a file directly in
 * the protocol's directory, and a manifest unit carries a signature verified against the configured
 * trusted-runner public key.
 */
function validateProbeScopeForRun(input: EvidenceValidationInput): EvidenceValidationResult<ProbeScopeUnit> {
  const validated = validateProbeScope(input.payload);
  if (!validated.ok) return validated;
  const unit = validated.value;
  const recorded = probeScopeUnitsFromEvents(input.events);
  const protocol = recorded.find((candidate) => candidate.unitKind === PROBE_UNIT_KIND.PROTOCOL);
  if (protocol === undefined) {
    const roots = unit.unitKind === PROBE_UNIT_KIND.PROTOCOL
      && input.selector.scopeType === VERIFY_SCOPE_TYPE.FILE
      && unit.subject === input.selector.scopeIdentity
      && isProbeProtocolPath(unit.subject);
    return roots ? validated : rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PROBE_PROTOCOL_ROOTS_RUN);
  }
  if (unit.unitKind === PROBE_UNIT_KIND.PROTOCOL) {
    return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PROBE_PROTOCOL_IS_FIRST_UNIT);
  }
  if (
    unit.unitKind === PROBE_UNIT_KIND.ARTIFACT
    && !isProbeArtifactPath(unit.subject, protocolDirectoryOf(protocol.subject))
  ) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.PROBE_ARTIFACT_IN_PROTOCOL_DIRECTORY, [[
      PROBE_PAYLOAD_FIELD.SUBJECT,
    ]]);
  }
  if (
    unit.unitKind === PROBE_UNIT_KIND.MANIFEST
    && !verifyProbeManifestSignature(unit.manifest, unit.signature, input.probeTrustedPublicKey)
  ) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.PROBE_MANIFEST_SIGNATURE_VERIFIED, [[
      PROBE_PAYLOAD_FIELD.SIGNATURE,
    ]]);
  }
  return validated;
}

/** Validate a `probe` finding payload: the assertion and artifact it names, its message, and its evidence. */
export function validateProbeFinding(payload: JsonValue): EvidenceValidationResult<ProbeFinding> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const assertionSubject = readProbeSubjectPath(payload, PROBE_PAYLOAD_FIELD.ASSERTION_SUBJECT);
  if (assertionSubject === undefined) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.ASSERTION_SUBJECT);
  const slug = readRequiredString(payload, PROBE_PAYLOAD_FIELD.SLUG);
  if (slug === undefined || !PROBE_SLUG_PATTERN.test(slug)) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.SLUG);
  const artifactSubject = readProbeSubjectPath(payload, PROBE_PAYLOAD_FIELD.ARTIFACT_SUBJECT);
  if (artifactSubject === undefined) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.ARTIFACT_SUBJECT);
  const message = readRequiredString(payload, PROBE_PAYLOAD_FIELD.MESSAGE);
  if (message === undefined) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.MESSAGE);
  const evidence = payload[PROBE_PAYLOAD_FIELD.EVIDENCE];
  if (!isJsonRecord(evidence)) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.EVIDENCE);
  const observed = readRequiredString(evidence, PROBE_PAYLOAD_FIELD.OBSERVED);
  if (observed === undefined) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.EVIDENCE, PROBE_PAYLOAD_FIELD.OBSERVED);
  const expected = readRequiredString(evidence, PROBE_PAYLOAD_FIELD.EXPECTED);
  if (expected === undefined) return rejectEvidenceField(PROBE_PAYLOAD_FIELD.EVIDENCE, PROBE_PAYLOAD_FIELD.EXPECTED);
  return acceptEvidence({ assertionSubject, slug, artifactSubject, message, evidence: { observed, expected } });
}

/** Validate a `probe` finding against the run: the assertion and artifact units it names are recorded. */
function validateProbeFindingForRun(input: EvidenceValidationInput): EvidenceValidationResult<ProbeFinding> {
  const validated = validateProbeFinding(input.payload);
  if (!validated.ok) return validated;
  const finding = validated.value;
  const recorded = probeScopeUnitsFromEvents(input.events);
  const assertionRecorded = recorded.some((unit) =>
    unit.unitKind === PROBE_UNIT_KIND.ASSERTION
    && unit.subject === finding.assertionSubject
    && unit.slug === finding.slug
  );
  if (!assertionRecorded) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PROBE_FINDING_ASSERTION_IS_RECORDED);
  const artifactRecorded = recorded.some((unit) =>
    unit.unitKind === PROBE_UNIT_KIND.ARTIFACT && unit.subject === finding.artifactSubject
  );
  if (!artifactRecorded) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PROBE_FINDING_ARTIFACT_IS_RECORDED);
  return validated;
}

/** The terminal statuses a `probe` run seals with: the Author's attested verdict. */
const PROBE_TERMINAL_STATUSES: readonly string[] = [
  JOURNAL_RUN_STATE_STATUS.PASSED,
  JOURNAL_RUN_STATE_STATUS.FAILED,
];

/**
 * Validate a `probe` run's terminal completion: no terminal metadata, a status of `passed` or
 * `failed`, an artifact and an assertion unit recorded, and the status the recorded findings require —
 * `failed` when the run recorded a finding, `passed` when it recorded none.
 */
export function validateProbeTerminal(input: TerminalValidationInput): TerminalMetadataValidationResult {
  if (input.metadata !== undefined) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.METADATA_INVALID,
      TERMINAL_REQUIREMENT.NO_METADATA_ACCEPTED,
    );
  }
  if (!PROBE_TERMINAL_STATUSES.includes(input.terminalStatus)) {
    return rejectTerminalNamingStatuses(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.STATUS_IN_TYPE_VOCABULARY,
      PROBE_TERMINAL_STATUSES,
    );
  }
  const recorded = probeScopeUnitsFromEvents(input.events);
  if (!recorded.some((unit) => unit.unitKind === PROBE_UNIT_KIND.ARTIFACT)) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.PROBE_RETAINS_ARTIFACT,
    );
  }
  if (!recorded.some((unit) => unit.unitKind === PROBE_UNIT_KIND.ASSERTION)) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.PROBE_OBSERVES_ASSERTION,
    );
  }
  const required = countVerifyFindings(input.events) > 0
    ? JOURNAL_RUN_STATE_STATUS.FAILED
    : JOURNAL_RUN_STATE_STATUS.PASSED;
  if (input.terminalStatus !== required) {
    return rejectTerminalNamingStatuses(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.STATUS_MATCHES_EVIDENCE,
      [required],
    );
  }
  if (
    input.terminalStatus === JOURNAL_RUN_STATE_STATUS.PASSED
    && driveModeOf(input.events) === VERIFY_DRIVE_MODE.SPX
  ) {
    return validateSpxProbeManifestAtFinish(input, recorded);
  }
  return { ok: true, value: undefined };
}

function validateSpxProbeManifestAtFinish(
  input: TerminalValidationInput,
  recorded: readonly ProbeScopeUnit[],
): TerminalMetadataValidationResult {
  const manifestUnit = recorded
    .filter((unit): unit is ProbeManifestScopeUnit => unit.unitKind === PROBE_UNIT_KIND.MANIFEST)
    .at(-1);
  if (
    manifestUnit === undefined
    || !verifyProbeManifestSignature(manifestUnit.manifest, manifestUnit.signature, input.probeTrustedPublicKey)
  ) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.PROBE_SPX_MANIFEST_VERIFIED,
    );
  }
  const runHeadCommit = input.headCommit ?? headCommitOf(input.events);
  if (runHeadCommit === undefined || manifestUnit.manifest.commitSha !== runHeadCommit) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.PROBE_MANIFEST_COMMIT_MATCHES_HEAD,
    );
  }
  if (
    input.artifactDigests !== undefined
    && !probeArtifactDigestsMatch(manifestUnit.manifest, input.artifactDigests)
  ) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.PROBE_MANIFEST_ARTIFACT_DIGEST_MATCHES,
    );
  }
  return { ok: true, value: undefined };
}

function auditScopeUnitsFromEvents(events: readonly JournalEvent[]): readonly AuditScopeUnit[] {
  return events.flatMap((event) => {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.SCOPE || !isJsonRecord(event.data)) return [];
    const scope = validateAuditScope(event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD]);
    return scope.ok ? [scope.value] : [];
  });
}

/**
 * A changeset-class unit judges the changeset itself, so it belongs only to a changeset-scoped run,
 * a run it roots as a required parentless unit named for the run's own scope. Every review unit the
 * run then records hangs off that root, which is what makes the recorded review units countable as
 * one decomposition rather than an unordered set of siblings. The root is a `coherence` unit when a
 * coherence producer executed and a `coverage-gap` unit when none did; both anchor the run, so the
 * anchoring check cannot be reached only through the `coherence` kind.
 */
function validateChangesetAuditScope(
  scope: AuditScopeUnit,
  recordedScopes: readonly AuditScopeUnit[],
  selector: VerifyRunSelector,
): EvidenceRequirement | undefined {
  if (selector.scopeType !== VERIFY_SCOPE_TYPE.CHANGESET) {
    return EVIDENCE_REQUIREMENT.AUDIT_CHANGESET_CLASS_NEEDS_CHANGESET_SCOPE;
  }
  if (scope.auditKind === AUDIT_KIND.REVIEW_UNIT) {
    return recordedScopes.some((recorded) =>
        recorded.auditKind === AUDIT_KIND.COHERENCE && recorded.unitId === scope.parentUnitId
      )
      ? undefined
      : EVIDENCE_REQUIREMENT.AUDIT_REVIEW_UNIT_PARENT_IS_COHERENCE_ROOT;
  }
  return recordedScopes.length === 0
      && scope.parentUnitId === undefined
      && scope.coverageRequirement === AUDIT_COVERAGE_REQUIREMENT.REQUIRED
      && scope.subject === selector.scopeIdentity
    ? undefined
    : EVIDENCE_REQUIREMENT.AUDIT_CHANGESET_ROOT_ANCHORS_RUN;
}

/** The run's first unit: parentless always, and anchored to the selector in a file-scoped run. */
function validateAuditRootUnit(
  scope: AuditScopeUnit,
  selector: VerifyRunSelector,
): EvidenceRequirement | undefined {
  if (scope.parentUnitId !== undefined) return EVIDENCE_REQUIREMENT.AUDIT_FIRST_UNIT_IS_ROOT;
  if (selector.scopeType !== VERIFY_SCOPE_TYPE.FILE) return undefined;
  return scope.coverageRequirement === AUDIT_COVERAGE_REQUIREMENT.REQUIRED
      && scope.subject === selector.scopeIdentity
    ? undefined
    : EVIDENCE_REQUIREMENT.AUDIT_FILE_ROOT_MATCHES_SCOPE;
}

/** The nesting rules every audit unit satisfies: root first, one file root, and a recorded parent. */
function validateAuditUnitNesting(
  scope: AuditScopeUnit,
  recordedScopes: readonly AuditScopeUnit[],
  selector: VerifyRunSelector,
): EvidenceRequirement | undefined {
  if (recordedScopes.length === 0) return validateAuditRootUnit(scope, selector);
  if (scope.parentUnitId !== undefined) {
    return recordedScopes.some((recorded) => recorded.unitId === scope.parentUnitId)
      ? undefined
      : EVIDENCE_REQUIREMENT.AUDIT_PARENT_IS_RECORDED;
  }
  if (selector.scopeType === VERIFY_SCOPE_TYPE.FILE) {
    return EVIDENCE_REQUIREMENT.AUDIT_FILE_RUN_HAS_ONE_ROOT;
  }
  return recordedScopes.some((recorded) => recorded.parentUnitId !== undefined)
    ? EVIDENCE_REQUIREMENT.AUDIT_PARENT_IS_RECORDED
    : undefined;
}

function validateAuditScopeForRun(input: EvidenceValidationInput): EvidenceValidationResult<AuditScopeUnit> {
  const validated = validateAuditScope(input.payload);
  if (!validated.ok) return validated;
  const scope = validated.value;
  const recordedScopes = auditScopeUnitsFromEvents(input.events);
  const unmet = (scope.auditClass === AUDIT_CLASS.CHANGESET
    ? validateChangesetAuditScope(scope, recordedScopes, input.selector)
    : undefined) ?? validateAuditUnitNesting(scope, recordedScopes, input.selector);
  return unmet === undefined ? validated : rejectEvidenceRequirement(unmet);
}

/**
 * The type-neutral fields a scope payload of every verification type may carry beside its type's
 * own schema. `judgedPaths` lists each file the verifier read, by product-relative path; the run's
 * head commit, recorded once at start, gives each one its content identity when runs are compared.
 */
export const VERIFY_SCOPE_PAYLOAD_FIELD = {
  JUDGED_PATHS: "judgedPaths",
  JUDGED_DELETIONS: "judgedDeletions",
} as const;

type VerifyScopePathListField = (typeof VERIFY_SCOPE_PAYLOAD_FIELD)[keyof typeof VERIFY_SCOPE_PAYLOAD_FIELD];

/**
 * A scope unit carrying the judged paths and judged deletions its payload named, normalized to
 * product-relative form.
 */
export type WithJudgedPaths<T> = T & {
  readonly judgedPaths?: readonly string[];
  readonly judgedDeletions?: readonly string[];
};

/**
 * Read a scope payload's judged paths: absent when the payload names none, otherwise a non-empty
 * array whose every entry is a safe product-relative path, returned normalized in payload order so
 * entry indexes stay those the producer sent. An empty array, a non-string entry, an absolute
 * path, or a parent-directory escape refuses the payload naming the failing field path.
 */
export function readScopeJudgedPaths(payload: JsonValue): EvidenceValidationResult<readonly string[] | undefined> {
  return readScopePathList(payload, VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS);
}

/**
 * Read a scope payload's judged deletions with the same shape rules as its judged paths: absent
 * when the payload names none, otherwise a non-empty array of safe product-relative paths returned
 * normalized in payload order.
 */
export function readScopeJudgedDeletions(
  payload: JsonValue,
): EvidenceValidationResult<readonly string[] | undefined> {
  return readScopePathList(payload, VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_DELETIONS);
}

function readScopePathList(
  payload: JsonValue,
  field: VerifyScopePathListField,
): EvidenceValidationResult<readonly string[] | undefined> {
  if (!isJsonRecord(payload) || !Object.hasOwn(payload, field)) return acceptEvidence(undefined);
  const entries = payload[field];
  if (!Array.isArray(entries) || entries.length === 0) return rejectEvidenceField(field);
  return normalizeProductRelativePathEntries(entries, field);
}

/**
 * The judged paths an accepted scope payload records, in payload order, or none when it names no
 * judged file. Reads the value the scope validator returned, whose paths are already normalized.
 */
export function scopeJudgedPathsOf(payload: JsonValue): readonly string[] {
  const judged = readScopeJudgedPaths(payload);
  return judged.ok && judged.value !== undefined ? judged.value : [];
}

/**
 * The judged deletions an accepted scope payload records, in payload order, or none when it names
 * no judged deletion.
 */
export function scopeJudgedDeletionsOf(payload: JsonValue): readonly string[] {
  const judged = readScopeJudgedDeletions(payload);
  return judged.ok && judged.value !== undefined ? judged.value : [];
}

/**
 * Every path a run judged, folded from the judged paths its recorded scope events carry: each path
 * once, in the order the run first recorded it. A run whose scope evidence names no judged file
 * judged no path.
 */
export function runJudgedPathsOf(events: readonly JournalEvent[]): readonly string[] {
  const judged = new Set<string>();
  for (const event of events) {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.SCOPE || !isJsonRecord(event.data)) continue;
    for (const path of scopeJudgedPathsOf(event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD])) judged.add(path);
  }
  return [...judged];
}

/**
 * Compose a verification type's scope validator with the type-neutral judged-paths field: the
 * type's own schema decides first, then the judged paths are read and carried into the accepted
 * value, so the recorded scope keeps them whichever type validated it.
 */
function scopeEvidenceValidator<T extends object>(
  validator: (input: EvidenceValidationInput) => EvidenceValidationResult<T>,
): (input: EvidenceValidationInput) => EvidenceValidationResult<WithJudgedPaths<T>> {
  return (input) => {
    const validated = validator(input);
    if (!validated.ok) return validated;
    const judged = readScopeJudgedPaths(input.payload);
    if (!judged.ok) return forwardEvidenceRejection(judged);
    const deletions = readScopeJudgedDeletions(input.payload);
    if (!deletions.ok) return forwardEvidenceRejection(deletions);
    return acceptEvidence({
      ...validated.value,
      ...(judged.value === undefined ? {} : { [VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS]: judged.value }),
      ...(deletions.value === undefined ? {} : { [VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_DELETIONS]: deletions.value }),
    });
  };
}

/**
 * Check judged paths against the files the run's head commit holds. A run with no recorded head
 * commit cannot anchor a judged path, so its judged paths are refused; otherwise every path the
 * commit does not hold as a file is refused by its entry's field path.
 */
export function validateJudgedPathsAtHead(
  judgedPaths: readonly string[],
  headCommit: string | undefined,
  filesHeldAtHead: ReadonlySet<string>,
): EvidenceValidationResult<readonly string[]> {
  if (headCommit === undefined) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.JUDGED_PATHS_NEED_HEAD_COMMIT);
  const unheld = judgedPaths.flatMap((path, index) =>
    filesHeldAtHead.has(path) ? [] : [[VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS, String(index)]]
  );
  return unheld.length === 0
    ? acceptEvidence(judgedPaths)
    : rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.JUDGED_PATH_HELD_AT_HEAD, unheld);
}

/**
 * Check judged deletions against the change inventory the run recorded at start. A run with no
 * recorded change inventory has no deletion to judge, so its judged deletions are refused;
 * otherwise every path the inventory does not list as deleted is refused by its entry's field path.
 */
export function validateJudgedDeletionsAgainstInventory(
  judgedDeletions: readonly string[],
  changeInventory: readonly VerifyChangeInventoryEntry[] | undefined,
): EvidenceValidationResult<readonly string[]> {
  if (changeInventory === undefined) {
    return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.JUDGED_DELETIONS_NEED_CHANGE_INVENTORY);
  }
  const deleted = new Set(
    changeInventory
      .filter((entry) => entry.changeKind === VERIFY_CHANGE_KIND.DELETED)
      .map((entry) => entry.path),
  );
  const unlisted = judgedDeletions.flatMap((path, index) =>
    deleted.has(path) ? [] : [[VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_DELETIONS, String(index)]]
  );
  return unlisted.length === 0
    ? acceptEvidence(judgedDeletions)
    : rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.JUDGED_DELETION_LISTED_AS_DELETED, unlisted);
}

const SCOPE_NEUTRAL_FIELDS: readonly string[] = Object.values(VERIFY_SCOPE_PAYLOAD_FIELD);

function reviewJudgmentOf(events: readonly JournalEvent[]): ReviewJudgment | undefined {
  for (const event of events) {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.SCOPE || !isJsonRecord(event.data)) continue;
    const judgment = validateReviewJudgment(event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD], SCOPE_NEUTRAL_FIELDS);
    if (judgment.ok) return judgment.value;
  }
  return undefined;
}

function hasRecordedEarlierReviewFinding(events: readonly JournalEvent[]): boolean {
  return events.some((event) => {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.FINDING || !isJsonRecord(event.data)) return false;
    return validateReviewFinding(event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD]).ok;
  });
}

function recordedJudgedReviewFindings(
  events: readonly JournalEvent[],
): readonly { readonly seq: number; readonly finding: JudgedReviewFinding; readonly judgedKey: string }[] {
  return events.flatMap((event) => {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.FINDING || !isJsonRecord(event.data)) return [];
    const finding = validateJudgedReviewFinding(event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD]);
    return finding.ok
      ? [{ seq: event.seq, finding: finding.value, judgedKey: reviewJudgedFindingKey(judgedFindingOf(finding.value)) }]
      : [];
  });
}

function validateReviewScopeForRun(
  input: EvidenceValidationInput,
): EvidenceValidationResult<ReviewScopeUnit | ReviewJudgment> {
  if (!isReviewJudgmentPayload(input.payload)) return validateReviewScope(input.payload);
  const judgment = validateReviewJudgment(input.payload, SCOPE_NEUTRAL_FIELDS);
  if (!judgment.ok) return judgment;
  if (reviewJudgmentOf(input.events) !== undefined) {
    return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.REVIEW_ONE_JUDGMENT);
  }
  if (hasRecordedEarlierReviewFinding(input.events)) {
    return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.REVIEW_FORMS_NEVER_MIXED);
  }
  const { change } = judgment.value;
  const [named, field] = "reference" in change
    ? [change.reference, REVIEW_PAYLOAD_FIELD.REFERENCE]
    : [undefined, REVIEW_PAYLOAD_FIELD.NONE];
  return named === changeIdentityOf(input.events)
    ? judgment
    : rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_JUDGED_CHANGE_IS_THE_RUNS, [
      [REVIEW_PAYLOAD_FIELD.CHANGE, field],
    ]);
}

function validateReviewFindingForRun(
  input: EvidenceValidationInput,
): EvidenceValidationResult<ReviewFinding | JudgedReviewFinding> {
  if (!isJsonRecord(input.payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const earlierMark = earlierReviewFindingMarkPath(input.payload);
  const newMark = newReviewFindingMarkPath(input.payload);
  if (earlierMark !== undefined && newMark !== undefined) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_FINDING_NOT_IN_EARLIER_FORM, [earlierMark]);
  }
  const judgment = reviewJudgmentOf(input.events);
  if (judgment !== undefined) {
    const finding = validateJudgedReviewFinding(input.payload);
    if (!finding.ok) return finding;
    const recordPiece = "none" in judgment.change ? recordPiecePath(finding.value.finding) : undefined;
    if (recordPiece !== undefined) {
      return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_RECORD_PIECE_NEEDS_CHANGE, [
        [REVIEW_PAYLOAD_FIELD.FINDING, ...recordPiece],
      ]);
    }
    const key = reviewJudgedFindingKey(judgedFindingOf(finding.value));
    if (!judgment.findings.some((judged) => reviewJudgedFindingKey(judged) === key)) {
      return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.REVIEW_FINDING_IN_JUDGMENT);
    }
    return recordedJudgedReviewFindings(input.events).some(({ judgedKey }) => judgedKey === key)
      ? rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.REVIEW_FINDING_ANSWERS_ONCE)
      : finding;
  }
  if (newMark !== undefined) {
    const finding = validateJudgedReviewFinding(input.payload);
    if (!finding.ok) return finding;
    return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.REVIEW_FINDING_AFTER_JUDGMENT);
  }
  return validateReviewFinding(input.payload);
}

/**
 * The evidence-validator registry keyed by verification type and evidence kind. Dispatch is a
 * registry lookup, not verification-type-name branching; a new verification type registers
 * validators here.
 */
const EVIDENCE_VALIDATORS: Readonly<
  Record<
    VerifyVerificationType,
    Readonly<{
      readonly [VERIFY_EVIDENCE_KIND.SCOPE]: EvidenceValidator | undefined;
      readonly [VERIFY_EVIDENCE_KIND.FINDING]: EvidenceValidator | undefined;
      readonly [VERIFY_EVIDENCE_KIND.TERMINAL_METADATA]: TerminalMetadataValidator | undefined;
    }>
  >
> = {
  [VERIFY_VERIFICATION_TYPE.AUDIT]: {
    [VERIFY_EVIDENCE_KIND.SCOPE]: scopeEvidenceValidator(validateAuditScopeForRun),
    [VERIFY_EVIDENCE_KIND.FINDING]: validateAuditFindingForRun,
    [VERIFY_EVIDENCE_KIND.TERMINAL_METADATA]: validateAuditTerminal,
  },
  [VERIFY_VERIFICATION_TYPE.REVIEW]: {
    [VERIFY_EVIDENCE_KIND.SCOPE]: scopeEvidenceValidator(validateReviewScopeForRun),
    [VERIFY_EVIDENCE_KIND.FINDING]: validateReviewFindingForRun,
    [VERIFY_EVIDENCE_KIND.TERMINAL_METADATA]: validateReviewTerminal,
  },
  [VERIFY_VERIFICATION_TYPE.TEST]: {
    [VERIFY_EVIDENCE_KIND.SCOPE]: scopeEvidenceValidator(evidencePayloadValidator(validateTestScope)),
    [VERIFY_EVIDENCE_KIND.FINDING]: evidencePayloadValidator(validateTestFinding),
    [VERIFY_EVIDENCE_KIND.TERMINAL_METADATA]: validateTestTerminal,
  },
  [VERIFY_VERIFICATION_TYPE.PROBE]: {
    [VERIFY_EVIDENCE_KIND.SCOPE]: scopeEvidenceValidator(validateProbeScopeForRun),
    [VERIFY_EVIDENCE_KIND.FINDING]: validateProbeFindingForRun,
    [VERIFY_EVIDENCE_KIND.TERMINAL_METADATA]: validateProbeTerminal,
  },
};

export function evidenceValidatorFor(
  verificationType: string,
  evidenceKind: typeof VERIFY_EVIDENCE_KIND.SCOPE | typeof VERIFY_EVIDENCE_KIND.FINDING,
): EvidenceValidator | undefined {
  return (
    EVIDENCE_VALIDATORS as Readonly<Record<string, typeof EVIDENCE_VALIDATORS[VerifyVerificationType] | undefined>>
  )[verificationType]?.[evidenceKind];
}

export function terminalMetadataValidatorFor(verificationType: string): TerminalMetadataValidator | undefined {
  return (
    EVIDENCE_VALIDATORS as Readonly<Record<string, typeof EVIDENCE_VALIDATORS[VerifyVerificationType] | undefined>>
  )[verificationType]?.[VERIFY_EVIDENCE_KIND.TERMINAL_METADATA];
}

function expectedReviewEvidenceTerminalStatus(events: readonly JournalEvent[]): string | undefined {
  if (countDefectFindings(events) > 0 || countReviewScopeFindingUnits(events) > 0) {
    return JOURNAL_RUN_STATE_STATUS.REJECTED;
  }
  return undefined;
}

function auditCoverageRejectsRun(scope: AuditScopeUnit): boolean {
  if (scope.coverageRequirement !== AUDIT_COVERAGE_REQUIREMENT.REQUIRED) return false;
  return (
    scope.auditKind === AUDIT_KIND.COVERAGE_GAP
    || scope.coverageStatus === AUDIT_COVERAGE_STATUS.UNSUPPORTED
    || scope.coverageStatus === AUDIT_COVERAGE_STATUS.MISSING_SKILL
    || scope.coverageStatus === AUDIT_COVERAGE_STATUS.SKIPPED
    || scope.coverageStatus === AUDIT_COVERAGE_STATUS.INCOMPLETE
  );
}

function fileAuditRootMatchesSelector(
  scopes: readonly AuditScopeUnit[],
  selector: VerifyRunSelector,
): boolean {
  if (selector.scopeType !== VERIFY_SCOPE_TYPE.FILE) return true;
  const roots = scopes.filter(
    (scope) =>
      scope.parentUnitId === undefined
      && scope.coverageRequirement === AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
  );
  return roots.length === 1 && roots[0]?.subject === selector.scopeIdentity;
}

/**
 * A coherence run that decomposes its changeset into more than one review unit has judged the
 * changeset unpublishable as a single unit, so the rollup reads that count rather than waiting for
 * a finding the producer may not record — the terminal status stays derived from recorded evidence.
 */
function auditReviewUnitsRejectRun(scopes: readonly AuditScopeUnit[]): boolean {
  return scopes.filter((scope) => scope.auditKind === AUDIT_KIND.REVIEW_UNIT).length > 1;
}

const CLOSE_AUDIT_MARKER = "close";

/** Whether recorded audit scope units identify a close-audit run subject to the Probe-existence close gate. */
export function isCloseAuditRun(scopes: readonly AuditScopeUnit[]): boolean {
  return scopes.some((scope) =>
    (scope.auditClass === AUDIT_CLASS.COORDINATION && scope.auditKind === AUDIT_KIND.CHANGE)
    || scope.priorContext.concernPartition.toLowerCase().startsWith(CLOSE_AUDIT_MARKER)
    || scope.expectedProducer.invocationRole.toLowerCase().startsWith(CLOSE_AUDIT_MARKER)
    || scope.expectedProducer.skillName.toLowerCase().includes(CLOSE_AUDIT_MARKER)
  );
}

function unverifiedRequiredProbes(
  probes: readonly AuditRequiredProbeEvidence[] | undefined,
): readonly AuditRequiredProbeEvidence[] {
  return (probes ?? []).filter((probe) => probe.status !== AUDIT_PROBE_STATUS.VERIFIED);
}

function formatUnverifiedProbe(probe: AuditRequiredProbeEvidence): string {
  return `${probe.path}#${probe.slug} (${probe.status})`;
}

function expectedAuditTerminalStatus(input: TerminalValidationInput): string {
  const hasFinding = countDefectFindings(input.events) > 0;
  const auditScopes = auditScopeUnitsFromEvents(input.events);
  const hasUncoveredRequiredScope = auditScopes.some(auditCoverageRejectsRun);
  const hasUnverifiedProbe = unverifiedRequiredProbes(input.requiredProbes).length > 0;
  return hasFinding
      || auditScopes.length === 0
      || hasUncoveredRequiredScope
      || auditReviewUnitsRejectRun(auditScopes)
      || !fileAuditRootMatchesSelector(auditScopes, input.selector)
      || hasUnverifiedProbe
    ? JOURNAL_RUN_STATE_STATUS.REJECTED
    : JOURNAL_RUN_STATE_STATUS.APPROVED;
}

export function validateAuditTerminal(input: TerminalValidationInput): TerminalMetadataValidationResult {
  if (input.metadata !== undefined) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.METADATA_INVALID,
      TERMINAL_REQUIREMENT.NO_METADATA_ACCEPTED,
    );
  }
  const missingProbes = unverifiedRequiredProbes(input.requiredProbes);
  if (missingProbes.length > 0 && input.terminalStatus === JOURNAL_RUN_STATE_STATUS.APPROVED) {
    return rejectTerminalNamingStatuses(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.AUDIT_REQUIRED_PROBES_VERIFIED,
      missingProbes.map(formatUnverifiedProbe),
    );
  }
  if (input.terminalStatus !== expectedAuditTerminalStatus(input)) {
    return rejectTerminal(
      TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      TERMINAL_REQUIREMENT.STATUS_MATCHES_EVIDENCE,
    );
  }
  return { ok: true, value: undefined };
}

function expectedReviewMetadataTerminalStatus(metadata?: ReviewTerminalMetadata): string | undefined {
  if (metadata?.state === REVIEW_TERMINAL_STATE.APPROVED) return JOURNAL_RUN_STATE_STATUS.APPROVED;
  if (metadata?.state === REVIEW_TERMINAL_STATE.CHANGES_REQUESTED) return JOURNAL_RUN_STATE_STATUS.REJECTED;
  return undefined;
}

/**
 * Find the sequence of an already-appended event of this append kind bearing this idempotency key,
 * or `undefined` when none exists, so a repeated append returns the existing sequence instead of
 * duplicating evidence. The match is scoped by event type as well as key: an `append-scope` and an
 * `append-finding` never satisfy each other's idempotency check even when a caller reuses one key
 * across both verbs, matching the spec's "duplicating scope or finding evidence" per-kind contract.
 */
export function findAppendedSequence(
  events: readonly JournalEvent[],
  idempotencyKey: string,
  eventType: VerifyAppendEventType,
): number | undefined {
  const match = events.find(
    (event) =>
      event.type === eventType
      && isJsonRecord(event.data)
      && event.data[VERIFY_APPEND_EVENT_FIELD.IDEMPOTENCY_KEY] === idempotencyKey,
  );
  return match?.seq;
}

/** Build the append event input recording the caller idempotency key and the appended payload. */
export function buildAppendEvent(args: {
  readonly eventType: VerifyAppendEventType;
  readonly idempotencyKey: string;
  readonly payload: JsonValue;
  readonly at: Date;
}): JournalEventInput {
  return {
    id: args.idempotencyKey,
    source: VERIFY_EVENT_SOURCE,
    type: args.eventType,
    time: args.at.toISOString(),
    attempt: VERIFY_APPEND_ATTEMPT,
    data: {
      [VERIFY_APPEND_EVENT_FIELD.IDEMPOTENCY_KEY]: args.idempotencyKey,
      [VERIFY_APPEND_EVENT_FIELD.PAYLOAD]: args.payload,
    },
  };
}

/** The CloudEvents `type` the verify run-context event carries: the run-opening event recording drive mode and head commit. */
export const VERIFY_RUN_CONTEXT_EVENT_TYPE = `${RUNTIME_EVENT_NAMESPACE_DEFAULT}.verify.run-context` as const;

/**
 * The `data` fields the run-context event records: the run's drive mode, the head commit the run
 * judges, and, when supplied, the Change it serves.
 */
export const VERIFY_RUN_CONTEXT_EVENT_FIELD = {
  DRIVE_MODE: "driveMode",
  HEAD_COMMIT: "headCommit",
  CHANGE: "change",
  CHANGE_INVENTORY: "changeInventory",
  EXPECTATIONS: "expectations",
  VERIFIER_KIND: "verifierKind",
  VERIFIER_ID: "verifierId",
} as const;

/** How a path differs between a changeset's base and head, as one change-inventory entry records it. */
export const VERIFY_CHANGE_KIND = {
  ADDED: "added",
  MODIFIED: "modified",
  DELETED: "deleted",
  COPY_SOURCE: "copy-source",
} as const;

export type VerifyChangeKind = (typeof VERIFY_CHANGE_KIND)[keyof typeof VERIFY_CHANGE_KIND];

/** The fields of one change-inventory entry. */
export const VERIFY_CHANGE_INVENTORY_ENTRY_FIELD = {
  PATH: "path",
  CHANGE_KIND: "changeKind",
} as const;

/** One path a changeset changes between base and head and how it changes. */
export interface VerifyChangeInventoryEntry {
  readonly path: string;
  readonly changeKind: VerifyChangeKind;
}

const NAME_STATUS_RECORD_SEPARATOR = "\0";
const NAME_STATUS_DELETED = "D";
const NAME_STATUS_RENAMED = "R";
const NAME_STATUS_COPIED = "C";

function nameStatusIsTwoPath(status: string): boolean {
  return status.startsWith(NAME_STATUS_RENAMED) || status.startsWith(NAME_STATUS_COPIED);
}

function inventoryEntriesOfNameStatus(
  status: string,
  paths: readonly string[],
): readonly VerifyChangeInventoryEntry[] {
  const [first, second] = paths;
  if (status.startsWith(NAME_STATUS_RENAMED)) {
    return [
      { path: first, changeKind: VERIFY_CHANGE_KIND.DELETED },
      { path: second, changeKind: VERIFY_CHANGE_KIND.ADDED },
    ];
  }
  if (status.startsWith(NAME_STATUS_COPIED)) {
    return [
      { path: second, changeKind: VERIFY_CHANGE_KIND.ADDED },
      { path: first, changeKind: VERIFY_CHANGE_KIND.COPY_SOURCE },
    ];
  }
  if (status === GIT_ADD_STATUS_EXAMPLE) return [{ path: first, changeKind: VERIFY_CHANGE_KIND.ADDED }];
  if (status === NAME_STATUS_DELETED) return [{ path: first, changeKind: VERIFY_CHANGE_KIND.DELETED }];
  return [{ path: first, changeKind: VERIFY_CHANGE_KIND.MODIFIED }];
}

/**
 * The change inventory of a changeset, derived from its null-delimited `--name-status` diff with
 * rename and copy detection: an added path is `added`; a modified path and a type change are
 * `modified`; a deleted path is `deleted`; a rename contributes its base-side path as `deleted` and
 * its head-side path as `added`; a copy contributes its head-side path as `added` and its base-side
 * path, which the head still holds, as `copy-source`. A base-side path the inventory also holds as
 * `deleted`, such as one source a rename and a copy share, is no longer held by the head, so it keeps
 * its `deleted` entry and carries no `copy-source` entry. Entries are ordered by path, then change kind.
 */
export function changeInventoryOfNameStatus(stdout: string): readonly VerifyChangeInventoryEntry[] {
  const fields = stdout.split(NAME_STATUS_RECORD_SEPARATOR).filter((field) => field.length > 0);
  const recorded: VerifyChangeInventoryEntry[] = [];
  for (let index = 0; index < fields.length;) {
    const status = fields[index];
    const pathCount = nameStatusIsTwoPath(status) ? 2 : 1;
    recorded.push(...inventoryEntriesOfNameStatus(status, fields.slice(index + 1, index + 1 + pathCount)));
    index += 1 + pathCount;
  }
  const deletedPaths = new Set(
    recorded.filter((entry) => entry.changeKind === VERIFY_CHANGE_KIND.DELETED).map((entry) => entry.path),
  );
  const entries = recorded.filter((entry) =>
    !(entry.changeKind === VERIFY_CHANGE_KIND.COPY_SOURCE && deletedPaths.has(entry.path))
  );
  return entries.sort((left, right) =>
    compareAsciiStrings(left.path, right.path) || compareAsciiStrings(left.changeKind, right.changeKind)
  );
}

/** The supported schema version of the expectations document a changeset-scoped run is bound to. */
export const VERIFY_EXPECTATIONS_SCHEMA_VERSION = 1;

/** The fields of the expectations document. */
export const VERIFY_EXPECTATIONS_FIELD = {
  SCHEMA_VERSION: "schemaVersion",
  ADDITIONAL_PATHS: "additionalPaths",
} as const;

/** The expectations a changeset-scoped run is bound to: product-relative paths beyond the changeset the run is expected to judge. */
export interface VerifyExpectations {
  readonly [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: typeof VERIFY_EXPECTATIONS_SCHEMA_VERSION;
  readonly [VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS]: readonly string[];
}

/** The reasons an expectations document is refused; each names the field or the path at fault. */
export const VERIFY_EXPECTATIONS_ERROR = {
  NOT_JSON: "the expectations document is not valid JSON",
  NOT_OBJECT: "the expectations document is not a JSON object",
  SCHEMA_VERSION_UNSUPPORTED:
    `${VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION} is missing or unsupported; the supported version is ${VERIFY_EXPECTATIONS_SCHEMA_VERSION}`,
  ADDITIONAL_PATHS_NOT_ARRAY: `${VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS} is not an array of paths`,
  NOT_CHANGESET_SCOPED: "expectations bind only a changeset-scoped run",
  PATH_NOT_PRODUCT_RELATIVE: "is not a product-relative path in",
  PATH_NOT_HELD: "is not held by the head commit in",
} as const;

/** A declared additional path refused because it is not a product-relative path: `<path> is not ... in additionalPaths`. */
export function expectationsPathError(
  path: string,
  reason: typeof VERIFY_EXPECTATIONS_ERROR.PATH_NOT_PRODUCT_RELATIVE | typeof VERIFY_EXPECTATIONS_ERROR.PATH_NOT_HELD,
): string {
  return `${path} ${reason} ${VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS}`;
}

/**
 * Parse an expectations document: a JSON object carrying `schemaVersion` `1` and an optional
 * `additionalPaths` array of product-relative paths, absent meaning none. The accepted value holds
 * every path in its normalized product-relative form.
 */
export function parseVerifyExpectations(source: string): Result<VerifyExpectations> {
  let document: unknown;
  try {
    document = JSON.parse(source);
  } catch {
    return { ok: false, error: VERIFY_EXPECTATIONS_ERROR.NOT_JSON };
  }
  return validateVerifyExpectationsDocument(document);
}

/**
 * Validate an expectations document already parsed from JSON: an object carrying `schemaVersion`
 * `1` and an optional `additionalPaths` array of product-relative paths, absent meaning none. The
 * rejection names the field or the path at fault.
 */
function validateVerifyExpectationsDocument(document: unknown): Result<VerifyExpectations> {
  if (typeof document !== "object" || document === null || Array.isArray(document)) {
    return { ok: false, error: VERIFY_EXPECTATIONS_ERROR.NOT_OBJECT };
  }
  const fields = document as Readonly<Record<string, unknown>>;
  if (fields[VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION] !== VERIFY_EXPECTATIONS_SCHEMA_VERSION) {
    return { ok: false, error: VERIFY_EXPECTATIONS_ERROR.SCHEMA_VERSION_UNSUPPORTED };
  }
  const declared = fields[VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS] ?? [];
  if (!Array.isArray(declared)) return { ok: false, error: VERIFY_EXPECTATIONS_ERROR.ADDITIONAL_PATHS_NOT_ARRAY };
  const additionalPaths: string[] = [];
  for (const entry of declared) {
    const path = typeof entry === "string" ? normalizeVerificationContextFileSubjectPath(entry) : undefined;
    if (path === undefined) {
      return {
        ok: false,
        error: typeof entry === "string"
          ? expectationsPathError(entry, VERIFY_EXPECTATIONS_ERROR.PATH_NOT_PRODUCT_RELATIVE)
          : VERIFY_EXPECTATIONS_ERROR.ADDITIONAL_PATHS_NOT_ARRAY,
      };
    }
    additionalPaths.push(path);
  }
  return {
    ok: true,
    value: {
      [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION,
      [VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS]: additionalPaths,
    },
  };
}

/** The kinds of Verifier that can judge a run: a person or an agent. */
export const VERIFY_VERIFIER_KIND = {
  PERSON: "person",
  AGENT: "agent",
} as const;

export type VerifyVerifierKind = (typeof VERIFY_VERIFIER_KIND)[keyof typeof VERIFY_VERIFIER_KIND];

const VERIFY_VERIFIER_KINDS: ReadonlySet<string> = new Set(Object.values(VERIFY_VERIFIER_KIND));

/** The Verifier a run is started with: its kind and its id. */
export interface VerifyVerifier {
  readonly kind: VerifyVerifierKind;
  readonly id: string;
}

/** Whether a value is a Verifier kind the run lifecycle records. */
export function isVerifyVerifierKind(value: string): value is VerifyVerifierKind {
  return VERIFY_VERIFIER_KINDS.has(value);
}

/** Whether a Verifier id names a Verifier: a non-empty value that is not only whitespace. */
export function isVerifyVerifierId(value: string): boolean {
  return value.trim().length > 0;
}

/**
 * The canonical Change identity form `owner/repo#N`: an owner and a repository name, each one or
 * more ASCII letters, digits, `-`, `_`, or `.`, and a positive issue number written without a
 * leading zero.
 */
const VERIFY_CHANGE_IDENTITY_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+#[1-9][0-9]*$/;

/** Whether a value is a Change identity in the canonical `owner/repo#N` form. */
export function isVerifyChangeIdentity(value: string): boolean {
  return VERIFY_CHANGE_IDENTITY_PATTERN.test(value);
}

/** The id prefix the run-context event carries; with the run token it forms a stable per-run event id. */
export const VERIFY_RUN_CONTEXT_EVENT_ID_PREFIX = "verify-run-context-";

/**
 * Build the run-context event input recording, at start, the run's drive mode, the head commit the
 * run judges, and the Change it serves when one is supplied. `start` supplies the head commit for
 * every scope type whenever the product's HEAD names a commit; a run-context event without one is
 * the shape of a run opened outside a Git repository, in a repository whose HEAD is unborn, or
 * before head commits were recorded.
 */
export function buildRunContextEvent(args: {
  readonly runToken: string;
  readonly driveMode: VerifyDriveMode;
  readonly headCommit?: string;
  readonly change?: string;
  readonly changeInventory?: readonly VerifyChangeInventoryEntry[];
  readonly expectations?: VerifyExpectations;
  readonly verifier?: VerifyVerifier;
  readonly at: Date;
}): JournalEventInput {
  return {
    id: `${VERIFY_RUN_CONTEXT_EVENT_ID_PREFIX}${args.runToken}`,
    source: VERIFY_EVENT_SOURCE,
    type: VERIFY_RUN_CONTEXT_EVENT_TYPE,
    time: args.at.toISOString(),
    attempt: VERIFY_APPEND_ATTEMPT,
    data: {
      [VERIFY_RUN_CONTEXT_EVENT_FIELD.DRIVE_MODE]: args.driveMode,
      ...(args.headCommit === undefined ? {} : { [VERIFY_RUN_CONTEXT_EVENT_FIELD.HEAD_COMMIT]: args.headCommit }),
      ...(args.change === undefined ? {} : { [VERIFY_RUN_CONTEXT_EVENT_FIELD.CHANGE]: args.change }),
      ...(args.changeInventory === undefined
        ? {}
        : { [VERIFY_RUN_CONTEXT_EVENT_FIELD.CHANGE_INVENTORY]: args.changeInventory.map((entry) => ({ ...entry })) }),
      ...(args.expectations === undefined
        ? {}
        : {
          [VERIFY_RUN_CONTEXT_EVENT_FIELD.EXPECTATIONS]: {
            ...args.expectations,
            [VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS]: [...args.expectations.additionalPaths],
          },
        }),
      ...(args.verifier === undefined
        ? {}
        : {
          [VERIFY_RUN_CONTEXT_EVENT_FIELD.VERIFIER_KIND]: args.verifier.kind,
          [VERIFY_RUN_CONTEXT_EVENT_FIELD.VERIFIER_ID]: args.verifier.id,
        }),
    },
  };
}

/** The CloudEvents `type` the verify terminal-completion event carries, distinguishing it from appends. */
export const VERIFY_TERMINAL_EVENT_TYPE = `${RUNTIME_EVENT_NAMESPACE_DEFAULT}.verify.terminal` as const;

/** The `data` field the terminal-completion event records: the run's terminal status. */
export const VERIFY_TERMINAL_EVENT_FIELD = {
  TERMINAL_METADATA: "terminalMetadata",
  TERMINAL_STATUS: "terminalStatus",
} as const;

/** The id prefix the terminal-completion event carries; with the run token it forms a stable per-run event id. Repeated-finish idempotency comes from the pre-append terminal-event check, not this id. */
export const VERIFY_TERMINAL_EVENT_ID_PREFIX = "verify-terminal-";

/**
 * Whether a value is a terminal status `finish` accepts. The terminal-status vocabulary is the
 * journal run-state vocabulary; verify validates against it rather than owning a second copy.
 */
export function isVerifyTerminalStatus(value: string): boolean {
  return isJournalRunStateStatus(value);
}

/** Build the terminal-completion event input recording the run's terminal status. */
export function buildTerminalEvent(args: {
  readonly runToken: string;
  readonly terminalStatus: string;
  readonly terminalMetadata?: JsonValue;
  readonly at: Date;
}): JournalEventInput {
  return {
    id: `${VERIFY_TERMINAL_EVENT_ID_PREFIX}${args.runToken}`,
    source: VERIFY_EVENT_SOURCE,
    type: VERIFY_TERMINAL_EVENT_TYPE,
    time: args.at.toISOString(),
    attempt: VERIFY_APPEND_ATTEMPT,
    data: {
      [VERIFY_TERMINAL_EVENT_FIELD.TERMINAL_STATUS]: args.terminalStatus,
      ...(args.terminalMetadata === undefined
        ? {}
        : { [VERIFY_TERMINAL_EVENT_FIELD.TERMINAL_METADATA]: args.terminalMetadata }),
    },
  };
}

/** One recorded finding as the projection lists it: the journal sequence and the validated payload. */
export interface VerifyRecordedFinding {
  readonly seq: number;
  readonly payload: JsonValue;
}

/** The recorded findings grouped by disposition class, each group in journal order. */
export type VerifyFindingsByDisposition = Readonly<Record<VerifyFindingDisposition, readonly VerifyRecordedFinding[]>>;

/**
 * The recorded finding count per disposition class beside the authoritative total of every
 * recorded finding. The total counts each finding event whatever its shape, so a `test` run's
 * failing cases — findings that carry no disposition — enter the total and no class; the four
 * class counts sum to the total only for a run whose every finding is audit- or review-shaped.
 */
export interface VerifyFindingCounts extends Readonly<Record<VerifyFindingDisposition, number>> {
  readonly total: number;
}

/** The run's projected lifecycle state, folded from its journal event history. */
export interface VerifyRunProjection {
  readonly sealed: boolean;
  readonly driveMode: VerifyDriveMode;
  readonly change?: string;
  readonly verifier?: VerifyVerifier;
  readonly terminalStatus?: string;
  readonly terminalMetadata?: JsonValue;
  readonly findingCount: number;
  readonly findingCounts: VerifyFindingCounts;
  readonly findings: VerifyFindingsByDisposition;
  readonly lastSequence: number;
  readonly nextActions: readonly string[];
  readonly auditScopeUnits: readonly AuditScopeUnit[];
}

/**
 * The run's drive mode folded from its run-context event. A run opened before drive mode was
 * recorded, or one whose run-context event is absent, folds to caller-driven — the mode under
 * which a caller appends its own evidence.
 */
export function driveModeOf(events: readonly JournalEvent[]): VerifyDriveMode {
  const runContext = events.find((event) => event.type === VERIFY_RUN_CONTEXT_EVENT_TYPE);
  if (runContext === undefined || !isJsonRecord(runContext.data)) return VERIFY_DRIVE_MODE.CALLER;
  const driveMode = runContext.data[VERIFY_RUN_CONTEXT_EVENT_FIELD.DRIVE_MODE];
  return typeof driveMode === "string" && isVerifyDriveMode(driveMode) ? driveMode : VERIFY_DRIVE_MODE.CALLER;
}

/**
 * The Change identity folded from the run's run-context event, or `undefined` when the run was
 * started without one and so belongs to no Change.
 */
export function changeIdentityOf(events: readonly JournalEvent[]): string | undefined {
  const runContext = events.find((event) => event.type === VERIFY_RUN_CONTEXT_EVENT_TYPE);
  if (runContext === undefined || !isJsonRecord(runContext.data)) return undefined;
  const change = runContext.data[VERIFY_RUN_CONTEXT_EVENT_FIELD.CHANGE];
  return typeof change === "string" ? change : undefined;
}

/**
 * The Verifier folded from the run's run-context event, or `undefined` when the run was started
 * without one or the recorded kind and id do not name a valid Verifier.
 */
export function verifierOf(events: readonly JournalEvent[]): VerifyVerifier | undefined {
  const runContext = events.find((event) => event.type === VERIFY_RUN_CONTEXT_EVENT_TYPE);
  if (runContext === undefined || !isJsonRecord(runContext.data)) return undefined;
  const kind = runContext.data[VERIFY_RUN_CONTEXT_EVENT_FIELD.VERIFIER_KIND];
  const id = runContext.data[VERIFY_RUN_CONTEXT_EVENT_FIELD.VERIFIER_ID];
  if (typeof kind !== "string" || typeof id !== "string") return undefined;
  return isVerifyVerifierKind(kind) && isVerifyVerifierId(id) ? { kind, id } : undefined;
}

/** A full commit object name: a SHA-1 or SHA-256 hex digest, as `start` records the run's head commit. */
const VERIFY_HEAD_COMMIT_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/**
 * The head commit folded from the run's run-context event, or `undefined` when the run recorded
 * none — a run opened outside a Git repository, in a repository whose HEAD is unborn, or before
 * head commits were recorded — or the recorded value is not a full commit object name.
 */
export function headCommitOf(events: readonly JournalEvent[]): string | undefined {
  const runContext = events.find((event) => event.type === VERIFY_RUN_CONTEXT_EVENT_TYPE);
  if (runContext === undefined || !isJsonRecord(runContext.data)) return undefined;
  const headCommit = runContext.data[VERIFY_RUN_CONTEXT_EVENT_FIELD.HEAD_COMMIT];
  return typeof headCommit === "string" && VERIFY_HEAD_COMMIT_PATTERN.test(headCommit) ? headCommit : undefined;
}

/** The reasons a recorded change inventory is refused; each names the field or the entry at fault. */
export const VERIFY_CHANGE_INVENTORY_ERROR = {
  NOT_ARRAY: `${VERIFY_RUN_CONTEXT_EVENT_FIELD.CHANGE_INVENTORY} is not an array of entries`,
  ENTRY_MALFORMED: "is not an entry carrying a path and a known change kind in",
} as const;

/**
 * The change inventory folded from the run's run-context event. A run that recorded none — one that
 * is not changeset-scoped, or one opened before inventories were recorded — yields `undefined`. A
 * recorded value that is not an array, or an entry that is not a path with a known change kind, is
 * refused naming the field or the offending entry, so a malformed entry never shrinks the inventory.
 */
export function changeInventoryOfRun(
  events: readonly JournalEvent[],
): Result<readonly VerifyChangeInventoryEntry[] | undefined> {
  const runContext = events.find((event) => event.type === VERIFY_RUN_CONTEXT_EVENT_TYPE);
  if (runContext === undefined || !isJsonRecord(runContext.data)) return { ok: true, value: undefined };
  const inventory = runContext.data[VERIFY_RUN_CONTEXT_EVENT_FIELD.CHANGE_INVENTORY];
  if (!(VERIFY_RUN_CONTEXT_EVENT_FIELD.CHANGE_INVENTORY in runContext.data)) return { ok: true, value: undefined };
  if (!Array.isArray(inventory)) return { ok: false, error: VERIFY_CHANGE_INVENTORY_ERROR.NOT_ARRAY };
  const kinds: ReadonlySet<string> = new Set(Object.values(VERIFY_CHANGE_KIND));
  const entries: VerifyChangeInventoryEntry[] = [];
  for (const [index, entry] of inventory.entries()) {
    const path = isJsonRecord(entry) ? entry[VERIFY_CHANGE_INVENTORY_ENTRY_FIELD.PATH] : undefined;
    const changeKind = isJsonRecord(entry) ? entry[VERIFY_CHANGE_INVENTORY_ENTRY_FIELD.CHANGE_KIND] : undefined;
    if (typeof path !== "string" || typeof changeKind !== "string" || !kinds.has(changeKind)) {
      return {
        ok: false,
        error: `${
          JSON.stringify(entry)
        } ${VERIFY_CHANGE_INVENTORY_ERROR.ENTRY_MALFORMED} ${VERIFY_RUN_CONTEXT_EVENT_FIELD.CHANGE_INVENTORY}[${index}]`,
      };
    }
    entries.push({ path, changeKind: changeKind as VerifyChangeKind });
  }
  return { ok: true, value: entries };
}

/**
 * The expectations folded from the run's run-context event. A run-context event that carries no
 * expectations value leaves the run unbound and yields `undefined`. A recorded value that is not a
 * valid expectations document is refused naming the malformed field, never read as unbound.
 */
export function expectationsOfRun(events: readonly JournalEvent[]): Result<VerifyExpectations | undefined> {
  const runContext = events.find((event) => event.type === VERIFY_RUN_CONTEXT_EVENT_TYPE);
  if (runContext === undefined || !isJsonRecord(runContext.data)) return { ok: true, value: undefined };
  const expectations = runContext.data[VERIFY_RUN_CONTEXT_EVENT_FIELD.EXPECTATIONS];
  if (!(VERIFY_RUN_CONTEXT_EVENT_FIELD.EXPECTATIONS in runContext.data)) return { ok: true, value: undefined };
  return validateVerifyExpectationsDocument(expectations);
}

/**
 * Every deletion a run judged, folded from the judged deletions its recorded scope events carry:
 * each path once, in the order the run first recorded it.
 */
export function runJudgedDeletionsOf(events: readonly JournalEvent[]): readonly string[] {
  const judged = new Set<string>();
  for (const event of events) {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.SCOPE || !isJsonRecord(event.data)) continue;
    for (const path of scopeJudgedDeletionsOf(event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD])) judged.add(path);
  }
  return [...judged];
}

/** The last-sequence value a run with no events projects, one below the first assigned sequence. */
export const VERIFY_NO_EVENTS_SEQUENCE = 0;

/** The run's terminal-completion event, or `undefined` when the run is not finished. */
export function findTerminalEvent(
  events: readonly JournalEvent[],
): JournalEvent | undefined {
  return events.find((event) => event.type === VERIFY_TERMINAL_EVENT_TYPE);
}

function terminalStatusOf(event: JournalEvent | undefined): string | undefined {
  if (event === undefined || !isJsonRecord(event.data)) return undefined;
  const status = event.data[VERIFY_TERMINAL_EVENT_FIELD.TERMINAL_STATUS];
  return typeof status === "string" ? status : undefined;
}

function terminalMetadataOf(event: JournalEvent | undefined): JsonValue | undefined {
  if (event === undefined || !isJsonRecord(event.data)) return undefined;
  return event.data[VERIFY_TERMINAL_EVENT_FIELD.TERMINAL_METADATA];
}

/** The authoritative finding count from the event history: the number of recorded finding events. */
export function countVerifyFindings(events: readonly JournalEvent[]): number {
  return events.filter(
    (event) => event.type === VERIFY_APPEND_EVENT_TYPE.FINDING,
  ).length;
}

/**
 * The disposition class a recorded finding payload rolls up under: an audit finding's severity, a
 * review finding's disposition class, and no class for a finding shape that carries neither — a
 * `test` finding is a failing case, not a disposed defect.
 */
export function findingDispositionOf(payload: JsonValue): VerifyFindingDisposition | undefined {
  const audit = validateAuditFinding(payload);
  if (audit.ok) return audit.value.severity;
  const review = validateReviewFinding(payload);
  if (review.ok) return REVIEW_FINDING_DISPOSITION_CLASS[review.value.finding.disposition];
  return undefined;
}

function recordedFindingsOf(events: readonly JournalEvent[]): readonly (VerifyRecordedFinding & {
  readonly disposition: VerifyFindingDisposition | undefined;
})[] {
  return events.flatMap((event) => {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.FINDING || !isJsonRecord(event.data)) return [];
    const payload = event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD];
    return [{ seq: event.seq, payload, disposition: findingDispositionOf(payload) }];
  });
}

/** The recorded findings grouped by disposition class, in journal order. */
export function groupVerifyFindingsByDisposition(events: readonly JournalEvent[]): VerifyFindingsByDisposition {
  const groups: Record<VerifyFindingDisposition, VerifyRecordedFinding[]> = {
    [VERIFY_FINDING_DISPOSITION.BLOCKING]: [],
    [VERIFY_FINDING_DISPOSITION.DEBT]: [],
    [VERIFY_FINDING_DISPOSITION.FILED]: [],
    [VERIFY_FINDING_DISPOSITION.STALE]: [],
  };
  for (const finding of recordedFindingsOf(events)) {
    if (finding.disposition === undefined) continue;
    groups[finding.disposition].push({ seq: finding.seq, payload: finding.payload });
  }
  return groups;
}

/** The recorded finding count per disposition class, with the total of every recorded finding. */
export function countVerifyFindingsByDisposition(events: readonly JournalEvent[]): VerifyFindingCounts {
  const groups = groupVerifyFindingsByDisposition(events);
  return {
    [VERIFY_FINDING_DISPOSITION.BLOCKING]: groups[VERIFY_FINDING_DISPOSITION.BLOCKING].length,
    [VERIFY_FINDING_DISPOSITION.DEBT]: groups[VERIFY_FINDING_DISPOSITION.DEBT].length,
    [VERIFY_FINDING_DISPOSITION.FILED]: groups[VERIFY_FINDING_DISPOSITION.FILED].length,
    [VERIFY_FINDING_DISPOSITION.STALE]: groups[VERIFY_FINDING_DISPOSITION.STALE].length,
    total: countVerifyFindings(events),
  };
}

/**
 * The number of recorded findings that record a defect the changeset introduces — the findings a
 * terminal rollup reads. A `filed` or `stale` finding determines no terminal status.
 */
export function countDefectFindings(events: readonly JournalEvent[]): number {
  return recordedFindingsOf(events).filter(
    (finding) => finding.disposition !== undefined && isDefectDisposition(finding.disposition),
  ).length;
}

function countReviewScopeFindingUnits(events: readonly JournalEvent[]): number {
  return events.filter((event) => {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.SCOPE || !isJsonRecord(event.data)) return false;
    const payload = event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD];
    const scope = validateReviewScope(payload);
    return scope.ok && scope.value.coverageState === REVIEW_SCOPE_COVERAGE_STATE.FINDING;
  }).length;
}

function lastSequenceOf(events: readonly JournalEvent[]): number {
  return events.reduce(
    (max, event) => (event.seq > max ? event.seq : max),
    VERIFY_NO_EVENTS_SEQUENCE,
  );
}

/**
 * Fold a run's journal event history into its projected lifecycle state. A run is sealed once it
 * carries a terminal-completion event; its terminal status, authoritative finding count, last
 * journal sequence, and remaining legal lifecycle actions all derive from the same history.
 */
export function projectVerifyRun(
  events: readonly JournalEvent[],
): VerifyRunProjection {
  const terminal = findTerminalEvent(events);
  const terminalStatus = terminalStatusOf(terminal);
  const terminalMetadata = terminalMetadataOf(terminal);
  const sealed = terminal !== undefined;
  const driveMode = driveModeOf(events);
  const change = changeIdentityOf(events);
  const verifier = verifierOf(events);
  return {
    sealed,
    driveMode,
    ...(change === undefined ? {} : { change }),
    ...(verifier === undefined ? {} : { verifier }),
    ...(terminalStatus === undefined ? {} : { terminalStatus }),
    ...(terminalMetadata === undefined ? {} : { terminalMetadata }),
    findingCount: countVerifyFindings(events),
    findingCounts: countVerifyFindingsByDisposition(events),
    findings: groupVerifyFindingsByDisposition(events),
    lastSequence: lastSequenceOf(events),
    nextActions: sealed ? [] : unsealedNextActionsForDriveMode(driveMode),
    auditScopeUnits: auditScopeUnitsFromEvents(events),
  };
}
