/**
 * The payload schemas of a `review` verification run: the reviewed unit, the judgment, the finding
 * that shows a fault by pieces, and the terminal metadata. Each schema has one validator, which
 * answers with the accepted value or with the reason it refuses the payload.
 *
 * A validator here reads one payload alone. What a payload owes to the evidence its run already
 * holds is decided where the run's events are read.
 *
 * @module domains/verify/review-payload
 */

import { normalizeVerificationContextFileSubjectPath } from "@/domains/verification-context/context";
import {
  acceptEvidence,
  EVIDENCE_REQUIREMENT,
  type EvidenceValidationResult,
  forwardEvidenceRejection,
  rejectEvidenceField,
  rejectEvidenceRequirement,
  rejectEvidenceRequirementAt,
} from "@/domains/verify/evidence-rejection";
import {
  isCommitIdentity,
  isHttpsUrl,
  isRepositoryName,
  isSha256Digest,
  isVerifyChangeIdentity,
} from "@/domains/verify/identity-forms";
import {
  isJsonRecord,
  type JsonRecord,
  optionalFieldValue,
  readOptionalPositiveInteger,
  readOptionalString,
  readRequiredString,
  readRequiredStringValue,
  requireValidOptionalFields,
} from "@/domains/verify/payload-reading";
import type { JsonValue } from "@/lib/agent-run-journal";

/** The field names the `review` scope, judgment, finding, and terminal-metadata schemas declare. */
export const REVIEW_PAYLOAD_FIELD = {
  PATH: "path",
  ORIGINAL_COMMIT: "originalCommit",
  BODY: "body",
  SIDE: "side",
  FINDING: "finding",
  SUMMARY: "summary",
  LINE: "line",
  POSITION: "position",
  PROVIDER_IDENTITY: "providerIdentity",
  URL: "url",
  COMMIT: "commit",
  COVERAGE_STATE: "coverageState",
  ACTOR: "actor",
  STATE: "state",
  SUBMITTED_AT: "submittedAt",
  GROUND: "ground",
  FAULT: "fault",
  AGAINST: "against",
  OUTCOME: "outcome",
  CARRIER: "carrier",
  SECOND_LOOK: "secondLook",
  SESSION: "session",
  CHANGE: "change",
  LIST: "list",
  TEXT: "text",
  ABSENT: "absent",
  MISSING: "missing",
  REPOSITORY: "repository",
  RECORD: "record",
  FINDINGS: "findings",
  REFERENCE: "reference",
  BODY_SHA256: "bodySha256",
  NONE: "none",
  JUDGES: "judges",
  WITHDRAWN: "withdrawn",
  REASON: "reason",
} as const;

/** The kinds of fault a finding names. No outcome follows from the kind. */
export const REVIEW_FINDING_GROUND = {
  BROKEN_RULE: "broken-rule",
  WRONG_RESULT: "wrong-result",
  UNTRUE: "untrue",
  CONTRADICTION: "contradiction",
  UNPROVEN: "unproven",
  UNDECLARED: "undeclared",
  DEAD_NAME: "dead-name",
  OTHER: "other",
} as const;

export type ReviewFindingGround = (typeof REVIEW_FINDING_GROUND)[keyof typeof REVIEW_FINDING_GROUND];

/** A fault the changeset brings in `blocks`; one it does not bring in is `older`. */
export const REVIEW_FINDING_OUTCOME = {
  BLOCKS: "blocks",
  OLDER: "older",
} as const;

export type ReviewFindingOutcome = (typeof REVIEW_FINDING_OUTCOME)[keyof typeof REVIEW_FINDING_OUTCOME];

/** The two sides of a finding: the pieces that show the fault, and the pieces it is measured against. */
export type ReviewFindingSide = typeof REVIEW_PAYLOAD_FIELD.FAULT | typeof REVIEW_PAYLOAD_FIELD.AGAINST;

/** The seven forms of a piece. */
export const REVIEW_PIECE_FORM = {
  LINE: "line",
  REMOVED_LINE: "removed-line",
  PLACE: "place",
  ABSENT_FILE: "absent-file",
  MISSING_THING: "missing-thing",
  LINE_ELSEWHERE: "line-elsewhere",
  RECORD: "record",
} as const;

export type ReviewPieceForm = (typeof REVIEW_PIECE_FORM)[keyof typeof REVIEW_PIECE_FORM];

/** The value a removed line carries as its `side`. */
export const REVIEW_REMOVED_SIDE = "removed";

/** The fields of each form, in the order a validated piece holds them. */
export const REVIEW_PIECE_FORM_FIELDS = {
  [REVIEW_PIECE_FORM.LINE]: [REVIEW_PAYLOAD_FIELD.PATH, REVIEW_PAYLOAD_FIELD.LINE, REVIEW_PAYLOAD_FIELD.TEXT],
  [REVIEW_PIECE_FORM.REMOVED_LINE]: [
    REVIEW_PAYLOAD_FIELD.PATH,
    REVIEW_PAYLOAD_FIELD.LINE,
    REVIEW_PAYLOAD_FIELD.TEXT,
    REVIEW_PAYLOAD_FIELD.SIDE,
  ],
  [REVIEW_PIECE_FORM.PLACE]: [REVIEW_PAYLOAD_FIELD.PATH],
  [REVIEW_PIECE_FORM.ABSENT_FILE]: [REVIEW_PAYLOAD_FIELD.PATH, REVIEW_PAYLOAD_FIELD.ABSENT],
  [REVIEW_PIECE_FORM.MISSING_THING]: [REVIEW_PAYLOAD_FIELD.MISSING, REVIEW_PAYLOAD_FIELD.PATH],
  [REVIEW_PIECE_FORM.LINE_ELSEWHERE]: [
    REVIEW_PAYLOAD_FIELD.REPOSITORY,
    REVIEW_PAYLOAD_FIELD.COMMIT,
    REVIEW_PAYLOAD_FIELD.PATH,
    REVIEW_PAYLOAD_FIELD.LINE,
    REVIEW_PAYLOAD_FIELD.TEXT,
  ],
  [REVIEW_PIECE_FORM.RECORD]: [REVIEW_PAYLOAD_FIELD.RECORD, REVIEW_PAYLOAD_FIELD.TEXT],
} as const satisfies Readonly<Record<ReviewPieceForm, readonly string[]>>;

type ReviewPieceField = (typeof REVIEW_PIECE_FORM_FIELDS)[ReviewPieceForm][number];

/** One piece of a finding: a record holding exactly the fields of its form. */
export type ReviewPiece =
  | { readonly path: string; readonly line: number; readonly text: string }
  | {
    readonly path: string;
    readonly line: number;
    readonly text: string;
    readonly side: typeof REVIEW_REMOVED_SIDE;
  }
  | { readonly path: string }
  | { readonly path: string; readonly absent: true }
  | { readonly missing: string; readonly path: string }
  | {
    readonly repository: string;
    readonly commit: string;
    readonly path: string;
    readonly line: number;
    readonly text: string;
  }
  | { readonly record: true; readonly text: string };

/** Where an `older` fault is kept: the open Change that covers it, or the list put to the Operator. */
export type ReviewFindingCarrier = { readonly change: string } | { readonly list: string };

/** The search of a second session for the change behind a fault: who looked, and the pieces found. */
export interface ReviewSecondLook {
  readonly session: string;
  readonly change: readonly ReviewPiece[];
}

/** What a finding holds for its outcome: where an `older` fault is kept, and the second look it had. */
interface ReviewOutcomeEvidence {
  readonly carrier?: ReviewFindingCarrier;
  readonly secondLook?: ReviewSecondLook;
}

/** The SPX metadata that makes a review comment a finding. */
export interface ReviewFindingMetadata extends ReviewOutcomeEvidence {
  readonly ground: ReviewFindingGround;
  readonly fault: readonly ReviewPiece[];
  readonly against: readonly ReviewPiece[];
  readonly outcome: ReviewFindingOutcome;
  readonly summary: string;
}

/** A validated review finding, with the platform identity of the comment that carries it when it has one. */
export interface ReviewFinding {
  readonly originalCommit: string;
  readonly body: string;
  readonly finding: ReviewFindingMetadata;
  readonly providerIdentity?: string;
  readonly url?: string;
}

/** A finding as the Reviewer hands it over, before any outcome. */
export interface ReviewJudgedFinding {
  readonly ground: ReviewFindingGround;
  readonly fault: readonly ReviewPiece[];
  readonly against: readonly ReviewPiece[];
  readonly summary: string;
  readonly body: string;
}

/** What a review judged against: a Change with the checksum of its text, or the reason there is none. */
export type ReviewJudgedChange =
  | { readonly reference: string; readonly bodySha256: string }
  | { readonly none: string };

/** What the Reviewer found, recorded before any outcome. */
export interface ReviewJudgment {
  readonly findings: readonly ReviewJudgedFinding[];
  readonly change: ReviewJudgedChange;
}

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

export const REVIEW_TERMINAL_STATE = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes_requested",
  COMMENTED: "commented",
} as const;

export type ReviewTerminalState = (typeof REVIEW_TERMINAL_STATE)[keyof typeof REVIEW_TERMINAL_STATE];

/** A finding of the judgment that is taken back, with the reason and the session that confirmed it. */
export interface ReviewWithdrawal {
  readonly finding: ReviewJudgedFinding;
  readonly reason: string;
  readonly session: string;
}

/** The review envelope, the sessions that judged, and the findings of the judgment taken back. */
export interface ReviewTerminalMetadata {
  readonly actor: string;
  readonly state: ReviewTerminalState;
  readonly body: string;
  readonly submittedAt: string;
  readonly commit: string;
  readonly providerIdentity?: string;
  readonly url?: string;
  readonly judges: readonly string[];
  readonly withdrawn: readonly ReviewWithdrawal[];
}

/** The labels a finding of the earlier form carries as its disposition. */
export const EARLIER_REVIEW_LABEL = {
  BLOCKING: "BLOCKING",
  DEBT: "DEBT",
  FILED: "FILED",
  STALE: "STALE",
} as const;

export type EarlierReviewLabel = (typeof EARLIER_REVIEW_LABEL)[keyof typeof EARLIER_REVIEW_LABEL];

/** The field an earlier-form finding carries its label in. */
export const EARLIER_REVIEW_LABEL_FIELD = "disposition";

/**
 * The fields of the earlier form. A piece names a path, a line, or a side of its own, so each of
 * these marks the earlier form only outside the pieces of a finding.
 */
export const EARLIER_REVIEW_FINDING_FIELDS = [
  EARLIER_REVIEW_LABEL_FIELD,
  "issuesEntry",
  "baseRefEvidence",
  "path",
  "line",
  "position",
  "side",
  "diffHunk",
] as const;

function isMemberOf<T extends string>(vocabulary: Readonly<Record<string, T>>, value: unknown): value is T {
  return typeof value === "string" && (Object.values(vocabulary) as readonly string[]).includes(value);
}

function holdsMoreThanBlanks(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** The first field `record` holds beside `allowed`, or `undefined` when it holds none. */
function fieldBeside(record: JsonRecord, allowed: readonly string[]): string | undefined {
  return Object.keys(record).find((field) => !allowed.includes(field));
}

/** The first field of the earlier form a finding payload carries outside its pieces, as a field path. */
function earlierFindingFieldPath(payload: JsonRecord): readonly string[] | undefined {
  const { finding } = payload;
  for (const field of EARLIER_REVIEW_FINDING_FIELDS) {
    if (Object.hasOwn(payload, field)) return [field];
    if (isJsonRecord(finding) && Object.hasOwn(finding, field)) return [REVIEW_PAYLOAD_FIELD.FINDING, field];
  }
  return undefined;
}

/** Whether a recorded finding payload is in the earlier form. */
export function isEarlierReviewFinding(payload: JsonValue): boolean {
  return isJsonRecord(payload) && earlierFindingFieldPath(payload) !== undefined;
}

/** The label an earlier-form finding carries, or `undefined` when it carries none. */
export function earlierReviewLabelOf(payload: JsonValue): EarlierReviewLabel | undefined {
  if (!isJsonRecord(payload) || !isJsonRecord(payload.finding)) return undefined;
  const label = payload.finding[EARLIER_REVIEW_LABEL_FIELD];
  return isMemberOf(EARLIER_REVIEW_LABEL, label) ? label : undefined;
}

/**
 * The form a piece takes, read from the field that sets the form apart: the fields that name a form
 * of their own come first, then the fields two forms share.
 */
function formOfPiece(piece: JsonRecord): ReviewPieceForm | undefined {
  const holds = (field: string): boolean => Object.hasOwn(piece, field);
  if (holds(REVIEW_PAYLOAD_FIELD.RECORD)) return REVIEW_PIECE_FORM.RECORD;
  if (holds(REVIEW_PAYLOAD_FIELD.MISSING)) return REVIEW_PIECE_FORM.MISSING_THING;
  if (holds(REVIEW_PAYLOAD_FIELD.ABSENT)) return REVIEW_PIECE_FORM.ABSENT_FILE;
  if (holds(REVIEW_PAYLOAD_FIELD.REPOSITORY) || holds(REVIEW_PAYLOAD_FIELD.COMMIT)) {
    return REVIEW_PIECE_FORM.LINE_ELSEWHERE;
  }
  if (holds(REVIEW_PAYLOAD_FIELD.SIDE)) return REVIEW_PIECE_FORM.REMOVED_LINE;
  if (holds(REVIEW_PAYLOAD_FIELD.LINE) || holds(REVIEW_PAYLOAD_FIELD.TEXT)) return REVIEW_PIECE_FORM.LINE;
  return holds(REVIEW_PAYLOAD_FIELD.PATH) ? REVIEW_PIECE_FORM.PLACE : undefined;
}

/** The form of a validated piece. */
export function reviewPieceForm(piece: ReviewPiece): ReviewPieceForm {
  return formOfPiece(piece) ?? REVIEW_PIECE_FORM.PLACE;
}

/** The accepted value of each field a piece holds, or `undefined` when the value is refused. */
const PIECE_FIELD_READERS: Readonly<Record<ReviewPieceField, (value: JsonValue | undefined) => JsonValue | undefined>> =
  {
    [REVIEW_PAYLOAD_FIELD.PATH]: (value) =>
      typeof value === "string" ? normalizeVerificationContextFileSubjectPath(value) : undefined,
    [REVIEW_PAYLOAD_FIELD.LINE]: (value) =>
      typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined,
    [REVIEW_PAYLOAD_FIELD.TEXT]: (value) => holdsMoreThanBlanks(value) ? value : undefined,
    [REVIEW_PAYLOAD_FIELD.MISSING]: (value) => holdsMoreThanBlanks(value) ? value : undefined,
    [REVIEW_PAYLOAD_FIELD.SIDE]: (value) => value === REVIEW_REMOVED_SIDE ? value : undefined,
    [REVIEW_PAYLOAD_FIELD.ABSENT]: (value) => value === true ? value : undefined,
    [REVIEW_PAYLOAD_FIELD.RECORD]: (value) => value === true ? value : undefined,
    [REVIEW_PAYLOAD_FIELD.REPOSITORY]: (value) =>
      typeof value === "string" && isRepositoryName(value) ? value : undefined,
    [REVIEW_PAYLOAD_FIELD.COMMIT]: (value) => typeof value === "string" && isCommitIdentity(value) ? value : undefined,
  };

function readReviewPiece(
  value: JsonValue,
  admitsMissingThing: boolean,
  ...path: readonly string[]
): EvidenceValidationResult<ReviewPiece> {
  const form = isJsonRecord(value) ? formOfPiece(value) : undefined;
  if (!isJsonRecord(value) || form === undefined) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_PIECE_HAS_A_FORM, [path]);
  }
  if (form === REVIEW_PIECE_FORM.MISSING_THING && !admitsMissingThing) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_MISSING_THING_IN_FAULT, [path]);
  }
  const fields: readonly ReviewPieceField[] = REVIEW_PIECE_FORM_FIELDS[form];
  const beside = fieldBeside(value, fields);
  if (beside !== undefined) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_PIECE_HOLDS_ITS_FORM, [[...path, beside]]);
  }
  const read: { [field: string]: JsonValue } = {};
  for (const field of fields) {
    const accepted = PIECE_FIELD_READERS[field](value[field]);
    if (accepted === undefined) return rejectEvidenceField(...path, field);
    read[field] = accepted;
  }
  return acceptEvidence(read as unknown as ReviewPiece);
}

/** Read a list of pieces, refusing at the first piece out of form; `minimum` is the fewest it may hold. */
function readReviewPieces(
  value: JsonValue | undefined,
  options: { readonly minimum: number; readonly admitsMissingThing: boolean },
  ...path: readonly string[]
): EvidenceValidationResult<readonly ReviewPiece[]> {
  if (!Array.isArray(value) || value.length < options.minimum) return rejectEvidenceField(...path);
  const pieces: ReviewPiece[] = [];
  for (const [index, entry] of value.entries()) {
    const piece = readReviewPiece(entry, options.admitsMissingThing, ...path, String(index));
    if (!piece.ok) return forwardEvidenceRejection(piece);
    pieces.push(piece.value);
  }
  return acceptEvidence(pieces);
}

/** The ground, the two sides, and the summary: what a judged finding and a recorded one hold alike. */
type ReviewFindingCore = Omit<ReviewJudgedFinding, typeof REVIEW_PAYLOAD_FIELD.BODY>;

function readReviewFindingCore(
  record: JsonRecord,
  ...path: readonly string[]
): EvidenceValidationResult<ReviewFindingCore> {
  const { ground, summary } = record;
  if (!isMemberOf(REVIEW_FINDING_GROUND, ground)) return rejectEvidenceField(...path, REVIEW_PAYLOAD_FIELD.GROUND);
  const fault = readReviewPieces(
    record[REVIEW_PAYLOAD_FIELD.FAULT],
    { minimum: 1, admitsMissingThing: true },
    ...path,
    REVIEW_PAYLOAD_FIELD.FAULT,
  );
  if (!fault.ok) return forwardEvidenceRejection(fault);
  const against = readReviewPieces(
    record[REVIEW_PAYLOAD_FIELD.AGAINST],
    { minimum: 1, admitsMissingThing: false },
    ...path,
    REVIEW_PAYLOAD_FIELD.AGAINST,
  );
  if (!against.ok) return forwardEvidenceRejection(against);
  if (!holdsMoreThanBlanks(summary)) return rejectEvidenceField(...path, REVIEW_PAYLOAD_FIELD.SUMMARY);
  return acceptEvidence({ ground, fault: fault.value, against: against.value, summary });
}

const CARRIER_FIELDS = [REVIEW_PAYLOAD_FIELD.CHANGE, REVIEW_PAYLOAD_FIELD.LIST] as const;

function readReviewCarrier(
  value: JsonValue | undefined,
  ...path: readonly string[]
): EvidenceValidationResult<ReviewFindingCarrier> {
  if (!isJsonRecord(value)) return rejectEvidenceField(...path);
  const beside = fieldBeside(value, CARRIER_FIELDS);
  if (beside !== undefined) return rejectEvidenceField(...path, beside);
  if (CARRIER_FIELDS.filter((field) => Object.hasOwn(value, field)).length !== 1) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_CARRIER_HOLDS_ONE_FIELD, [path]);
  }
  const { change, list } = value;
  if (Object.hasOwn(value, REVIEW_PAYLOAD_FIELD.CHANGE)) {
    return typeof change === "string" && isVerifyChangeIdentity(change)
      ? acceptEvidence({ change })
      : rejectEvidenceField(...path, REVIEW_PAYLOAD_FIELD.CHANGE);
  }
  return typeof list === "string" && isHttpsUrl(list)
    ? acceptEvidence({ list })
    : rejectEvidenceField(...path, REVIEW_PAYLOAD_FIELD.LIST);
}

const SECOND_LOOK_FIELDS = [REVIEW_PAYLOAD_FIELD.SESSION, REVIEW_PAYLOAD_FIELD.CHANGE] as const;

function readReviewSecondLook(
  value: JsonValue | undefined,
  ...path: readonly string[]
): EvidenceValidationResult<ReviewSecondLook> {
  if (!isJsonRecord(value)) return rejectEvidenceField(...path);
  const beside = fieldBeside(value, SECOND_LOOK_FIELDS);
  if (beside !== undefined) return rejectEvidenceField(...path, beside);
  const { session } = value;
  if (!holdsMoreThanBlanks(session)) return rejectEvidenceField(...path, REVIEW_PAYLOAD_FIELD.SESSION);
  // The pieces a second look finds close the `fault` of the finding, so they take every form `fault` admits.
  const change = readReviewPieces(
    value[REVIEW_PAYLOAD_FIELD.CHANGE],
    { minimum: 0, admitsMissingThing: true },
    ...path,
    REVIEW_PAYLOAD_FIELD.CHANGE,
  );
  return change.ok ? acceptEvidence({ session, change: change.value }) : forwardEvidenceRejection(change);
}

/** A validated value as text two values share exactly when they are equal, since each holds its fields in one order. */
function canonicalText(value: unknown): string {
  return JSON.stringify(value);
}

function closesFault(fault: readonly ReviewPiece[], change: readonly ReviewPiece[]): boolean {
  return change.length < fault.length && canonicalText(fault.slice(-change.length)) === canonicalText(change);
}

/** Check the carrier and the second look a finding holds against its outcome. */
function readOutcomeEvidence(
  metadata: JsonRecord,
  outcome: ReviewFindingOutcome,
  fault: readonly ReviewPiece[],
): EvidenceValidationResult<ReviewOutcomeEvidence> {
  const carrierPath = [REVIEW_PAYLOAD_FIELD.FINDING, REVIEW_PAYLOAD_FIELD.CARRIER];
  const lookPath = [REVIEW_PAYLOAD_FIELD.FINDING, REVIEW_PAYLOAD_FIELD.SECOND_LOOK];
  const holdsCarrier = Object.hasOwn(metadata, REVIEW_PAYLOAD_FIELD.CARRIER);
  const holdsLook = Object.hasOwn(metadata, REVIEW_PAYLOAD_FIELD.SECOND_LOOK);
  if (outcome === REVIEW_FINDING_OUTCOME.BLOCKS) {
    if (holdsCarrier) {
      return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_CARRIER_OF_OLDER_ALONE, [carrierPath]);
    }
    if (!holdsLook) return acceptEvidence({});
  }
  const carrier = holdsCarrier || outcome === REVIEW_FINDING_OUTCOME.OLDER
    ? readReviewCarrier(metadata[REVIEW_PAYLOAD_FIELD.CARRIER], ...carrierPath)
    : undefined;
  if (carrier !== undefined && !carrier.ok) return forwardEvidenceRejection(carrier);
  const look = readReviewSecondLook(metadata[REVIEW_PAYLOAD_FIELD.SECOND_LOOK], ...lookPath);
  if (!look.ok) return forwardEvidenceRejection(look);
  const { change } = look.value;
  const changePath = [...lookPath, REVIEW_PAYLOAD_FIELD.CHANGE];
  if (outcome === REVIEW_FINDING_OUTCOME.OLDER && change.length > 0) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_OLDER_LOOK_FOUND_NOTHING, [changePath]);
  }
  if (outcome === REVIEW_FINDING_OUTCOME.BLOCKS && (change.length === 0 || !closesFault(fault, change))) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_BLOCKS_LOOK_CLOSES_FAULT, [changePath]);
  }
  return acceptEvidence({
    ...(carrier === undefined ? {} : { carrier: carrier.value }),
    secondLook: look.value,
  });
}

/**
 * Validate a `review` finding payload. A payload in the earlier form is refused at the field that
 * marks it.
 */
export function validateReviewFinding(payload: JsonValue): EvidenceValidationResult<ReviewFinding> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const earlier = earlierFindingFieldPath(payload);
  if (earlier !== undefined) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_FINDING_NOT_IN_EARLIER_FORM, [earlier]);
  }
  const originalCommit = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.ORIGINAL_COMMIT);
  if (originalCommit === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.ORIGINAL_COMMIT);
  const { body, finding: metadata } = payload;
  if (!holdsMoreThanBlanks(body)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.BODY);
  if (!isJsonRecord(metadata)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.FINDING);
  const core = readReviewFindingCore(metadata, REVIEW_PAYLOAD_FIELD.FINDING);
  if (!core.ok) return forwardEvidenceRejection(core);
  const { ground, fault, against, summary } = core.value;
  const { outcome } = metadata;
  if (!isMemberOf(REVIEW_FINDING_OUTCOME, outcome)) {
    return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.FINDING, REVIEW_PAYLOAD_FIELD.OUTCOME);
  }
  const evidence = readOutcomeEvidence(metadata, outcome, fault);
  if (!evidence.ok) return forwardEvidenceRejection(evidence);
  const provider = readProviderFields(payload);
  if (!provider.ok) return forwardEvidenceRejection(provider);
  return acceptEvidence({
    originalCommit,
    body,
    finding: { ground, fault, against, outcome, summary, ...evidence.value },
    ...provider.value,
  });
}

interface ProviderFields {
  readonly providerIdentity?: string;
  readonly url?: string;
}

function readProviderFields(payload: JsonRecord): EvidenceValidationResult<ProviderFields> {
  const providerIdentity = readOptionalString(payload, REVIEW_PAYLOAD_FIELD.PROVIDER_IDENTITY);
  const url = readOptionalString(payload, REVIEW_PAYLOAD_FIELD.URL);
  const optional = requireValidOptionalFields([
    [REVIEW_PAYLOAD_FIELD.PROVIDER_IDENTITY, providerIdentity],
    [REVIEW_PAYLOAD_FIELD.URL, url],
  ]);
  if (!optional.ok) return forwardEvidenceRejection(optional);
  const providerIdentityValue = optionalFieldValue(providerIdentity);
  const urlValue = optionalFieldValue(url);
  return acceptEvidence({
    ...(providerIdentityValue === undefined ? {} : { providerIdentity: providerIdentityValue }),
    ...(urlValue === undefined ? {} : { url: urlValue }),
  });
}

/** The text two judged findings share exactly when they agree in ground, sides, summary, and body. */
export function reviewJudgedFindingKey(finding: ReviewJudgedFinding): string {
  const { ground, fault, against, summary, body } = finding;
  return canonicalText([ground, fault, against, summary, body]);
}

/** The finding of the judgment a recorded finding answers to: its `fault` ends before the pieces of a second look. */
export function judgedFindingOf(recorded: ReviewFinding): ReviewJudgedFinding {
  const { ground, fault, against, summary, secondLook } = recorded.finding;
  return {
    ground,
    fault: fault.slice(0, fault.length - (secondLook?.change.length ?? 0)),
    against,
    summary,
    body: recorded.body,
  };
}

const JUDGED_FINDING_FIELDS = [
  REVIEW_PAYLOAD_FIELD.GROUND,
  REVIEW_PAYLOAD_FIELD.FAULT,
  REVIEW_PAYLOAD_FIELD.AGAINST,
  REVIEW_PAYLOAD_FIELD.SUMMARY,
  REVIEW_PAYLOAD_FIELD.BODY,
] as const;

function readJudgedFinding(
  value: JsonValue | undefined,
  ...path: readonly string[]
): EvidenceValidationResult<ReviewJudgedFinding> {
  if (!isJsonRecord(value)) return rejectEvidenceField(...path);
  const beside = fieldBeside(value, JUDGED_FINDING_FIELDS);
  if (beside !== undefined) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_JUDGED_FINDING_FIELDS, [[...path, beside]]);
  }
  const core = readReviewFindingCore(value, ...path);
  if (!core.ok) return forwardEvidenceRejection(core);
  const { body } = value;
  if (!holdsMoreThanBlanks(body)) return rejectEvidenceField(...path, REVIEW_PAYLOAD_FIELD.BODY);
  return acceptEvidence({ ...core.value, body });
}

const JUDGED_REFERENCE_FIELDS = [REVIEW_PAYLOAD_FIELD.REFERENCE, REVIEW_PAYLOAD_FIELD.BODY_SHA256] as const;

function readJudgedChange(value: JsonValue | undefined): EvidenceValidationResult<ReviewJudgedChange> {
  const path = REVIEW_PAYLOAD_FIELD.CHANGE;
  if (!isJsonRecord(value)) return rejectEvidenceField(path);
  const holdsNone = Object.hasOwn(value, REVIEW_PAYLOAD_FIELD.NONE);
  const holdsReference = JUDGED_REFERENCE_FIELDS.some((field) => Object.hasOwn(value, field));
  if (holdsNone === holdsReference) {
    return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_JUDGED_CHANGE_OR_REASON, [[path]]);
  }
  const beside = fieldBeside(value, [...JUDGED_REFERENCE_FIELDS, REVIEW_PAYLOAD_FIELD.NONE]);
  if (beside !== undefined) return rejectEvidenceField(path, beside);
  const { none, reference, bodySha256 } = value;
  if (holdsNone) {
    return holdsMoreThanBlanks(none)
      ? acceptEvidence({ none })
      : rejectEvidenceField(path, REVIEW_PAYLOAD_FIELD.NONE);
  }
  if (typeof reference !== "string" || !isVerifyChangeIdentity(reference)) {
    return rejectEvidenceField(path, REVIEW_PAYLOAD_FIELD.REFERENCE);
  }
  if (typeof bodySha256 !== "string" || !isSha256Digest(bodySha256)) {
    return rejectEvidenceField(path, REVIEW_PAYLOAD_FIELD.BODY_SHA256);
  }
  return acceptEvidence({ reference, bodySha256 });
}

/** The first piece of `finding` that is wording of the record, as a field path under the finding. */
export function recordPiecePath(finding: ReviewFindingCore): readonly string[] | undefined {
  for (const side of [REVIEW_PAYLOAD_FIELD.FAULT, REVIEW_PAYLOAD_FIELD.AGAINST] as const) {
    const index = finding[side].findIndex((piece) => reviewPieceForm(piece) === REVIEW_PIECE_FORM.RECORD);
    if (index >= 0) return [side, String(index)];
  }
  return undefined;
}

/** Whether a review scope payload is a judgment rather than a reviewed unit. */
export function isReviewJudgmentPayload(payload: JsonValue): boolean {
  return isJsonRecord(payload)
    && [REVIEW_PAYLOAD_FIELD.FINDINGS, REVIEW_PAYLOAD_FIELD.CHANGE].some((field) => Object.hasOwn(payload, field));
}

/**
 * Validate a judgment payload. `neutralFields` names the fields a scope payload of every
 * verification type may carry beside its own schema.
 */
export function validateReviewJudgment(
  payload: JsonValue,
  neutralFields: readonly string[] = [],
): EvidenceValidationResult<ReviewJudgment> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const beside = fieldBeside(payload, [REVIEW_PAYLOAD_FIELD.FINDINGS, REVIEW_PAYLOAD_FIELD.CHANGE, ...neutralFields]);
  if (beside !== undefined) return rejectEvidenceField(beside);
  const entries = payload[REVIEW_PAYLOAD_FIELD.FINDINGS];
  if (!Array.isArray(entries)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.FINDINGS);
  const findings: ReviewJudgedFinding[] = [];
  const keys = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    const path = [REVIEW_PAYLOAD_FIELD.FINDINGS, String(index)];
    const finding = readJudgedFinding(entry, ...path);
    if (!finding.ok) return forwardEvidenceRejection(finding);
    const key = reviewJudgedFindingKey(finding.value);
    if (keys.has(key)) {
      return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_JUDGED_FINDINGS_DIFFER, [path]);
    }
    keys.add(key);
    findings.push(finding.value);
  }
  const change = readJudgedChange(payload[REVIEW_PAYLOAD_FIELD.CHANGE]);
  if (!change.ok) return forwardEvidenceRejection(change);
  if (REVIEW_PAYLOAD_FIELD.NONE in change.value) {
    for (const [index, finding] of findings.entries()) {
      const piece = recordPiecePath(finding);
      if (piece === undefined) continue;
      return rejectEvidenceRequirementAt(EVIDENCE_REQUIREMENT.REVIEW_RECORD_PIECE_NEEDS_CHANGE, [
        [REVIEW_PAYLOAD_FIELD.FINDINGS, String(index), ...piece],
      ]);
    }
  }
  return acceptEvidence({ findings, change: change.value });
}

export function validateReviewScope(payload: JsonValue): EvidenceValidationResult<ReviewScopeUnit> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const path = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.PATH);
  if (path === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.PATH);
  const commit = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.COMMIT);
  if (commit === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.COMMIT);
  const { side, coverageState } = payload;
  if (!isMemberOf(REVIEW_ANCHOR_SIDE, side)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.SIDE);
  if (!isMemberOf(REVIEW_SCOPE_COVERAGE_STATE, coverageState)) {
    return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.COVERAGE_STATE);
  }
  const line = readOptionalPositiveInteger(payload, REVIEW_PAYLOAD_FIELD.LINE);
  const position = readOptionalPositiveInteger(payload, REVIEW_PAYLOAD_FIELD.POSITION);
  const optional = requireValidOptionalFields([
    [REVIEW_PAYLOAD_FIELD.LINE, line],
    [REVIEW_PAYLOAD_FIELD.POSITION, position],
  ]);
  if (!optional.ok) return forwardEvidenceRejection(optional);
  const provider = readProviderFields(payload);
  if (!provider.ok) return forwardEvidenceRejection(provider);
  const lineValue = optionalFieldValue(line);
  const positionValue = optionalFieldValue(position);
  return acceptEvidence({
    path,
    side,
    commit,
    coverageState,
    ...provider.value,
    ...(lineValue === undefined ? {} : { line: lineValue }),
    ...(positionValue === undefined ? {} : { position: positionValue }),
  });
}

function readJudges(value: JsonValue | undefined): EvidenceValidationResult<readonly string[]> {
  if (!Array.isArray(value) || value.length === 0) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.JUDGES);
  const judges: string[] = [];
  for (const [index, session] of value.entries()) {
    if (!holdsMoreThanBlanks(session)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.JUDGES, String(index));
    judges.push(session);
  }
  return acceptEvidence(judges);
}

const WITHDRAWAL_FIELDS = [
  REVIEW_PAYLOAD_FIELD.FINDING,
  REVIEW_PAYLOAD_FIELD.REASON,
  REVIEW_PAYLOAD_FIELD.SESSION,
] as const;

function readWithdrawals(value: JsonValue | undefined): EvidenceValidationResult<readonly ReviewWithdrawal[]> {
  if (!Array.isArray(value)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.WITHDRAWN);
  const withdrawn: ReviewWithdrawal[] = [];
  for (const [index, entry] of value.entries()) {
    const path = [REVIEW_PAYLOAD_FIELD.WITHDRAWN, String(index)];
    if (!isJsonRecord(entry)) return rejectEvidenceField(...path);
    const beside = fieldBeside(entry, WITHDRAWAL_FIELDS);
    if (beside !== undefined) return rejectEvidenceField(...path, beside);
    const finding = readJudgedFinding(entry[REVIEW_PAYLOAD_FIELD.FINDING], ...path, REVIEW_PAYLOAD_FIELD.FINDING);
    if (!finding.ok) return forwardEvidenceRejection(finding);
    const { reason, session } = entry;
    if (!holdsMoreThanBlanks(reason)) return rejectEvidenceField(...path, REVIEW_PAYLOAD_FIELD.REASON);
    if (!holdsMoreThanBlanks(session)) return rejectEvidenceField(...path, REVIEW_PAYLOAD_FIELD.SESSION);
    withdrawn.push({ finding: finding.value, reason, session });
  }
  return acceptEvidence(withdrawn);
}

export function validateReviewTerminalMetadata(payload: JsonValue): EvidenceValidationResult<ReviewTerminalMetadata> {
  if (!isJsonRecord(payload)) return rejectEvidenceRequirement(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  const actor = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.ACTOR);
  if (actor === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.ACTOR);
  const body = readRequiredStringValue(payload, REVIEW_PAYLOAD_FIELD.BODY);
  if (body === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.BODY);
  const submittedAt = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.SUBMITTED_AT);
  if (submittedAt === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.SUBMITTED_AT);
  const commit = readRequiredString(payload, REVIEW_PAYLOAD_FIELD.COMMIT);
  if (commit === undefined) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.COMMIT);
  const { state } = payload;
  if (!isMemberOf(REVIEW_TERMINAL_STATE, state)) return rejectEvidenceField(REVIEW_PAYLOAD_FIELD.STATE);
  const provider = readProviderFields(payload);
  if (!provider.ok) return forwardEvidenceRejection(provider);
  const judges = readJudges(payload[REVIEW_PAYLOAD_FIELD.JUDGES]);
  if (!judges.ok) return forwardEvidenceRejection(judges);
  const withdrawn = readWithdrawals(payload[REVIEW_PAYLOAD_FIELD.WITHDRAWN]);
  if (!withdrawn.ok) return forwardEvidenceRejection(withdrawn);
  return acceptEvidence({
    actor,
    state,
    body,
    submittedAt,
    commit,
    ...provider.value,
    judges: judges.value,
    withdrawn: withdrawn.value,
  });
}
