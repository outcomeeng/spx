/**
 * Reasoned evidence-validator results.
 *
 * A validator answers with the accepted value or with the reason it refused: the payload field
 * path that was missing or malformed, or the structural requirement the payload did not meet.
 * A bare rejection collapses every malformed payload into one aggregate diagnostic, so a producer
 * cannot tell a missing identity field from an incompatible kind pairing or an out-of-order unit;
 * the validator already holds the exact check that failed, so surfacing it costs nothing and
 * removes a guess-and-retry loop from every producer.
 *
 * The reason is diagnostic text about the payload's shape. It names field paths and requirements
 * the product itself authored and never echoes a payload's own values, so a caller-supplied
 * string cannot travel into a reason and reach a consumer through it.
 *
 * @module domains/verify/evidence-rejection
 */

/** A validated evidence payload, or the reason validation refused it. */
export type EvidenceValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

const FIELD_REASON_PREFIX = "payload field ";
const FIELD_REASON_SUFFIX = " is missing or malformed";
const REQUIREMENT_REASON_PREFIX = "payload does not satisfy: ";
const FIELD_PATH_SEPARATOR = ".";
const FIELD_PATH_QUOTE = "\"";
const FIELD_PATH_LIST_PREFIX = " at ";
const FIELD_PATH_LIST_SEPARATOR = ", ";

/**
 * The structural requirements a payload can fail beyond a single field being missing or
 * malformed — relationships between fields, between a unit and the run's recorded evidence, or
 * between a payload and the run's own scope selector. Source-owned here so a validator and its
 * evidence name the same requirement.
 */
export const EVIDENCE_REQUIREMENT = {
  PAYLOAD_IS_OBJECT: "the payload is a JSON object",
  REVIEW_FINDING_ANCHOR: "a review finding anchors to a line or to a position",
  REVIEW_FINDING_NOT_IN_EARLIER_FORM: "a review finding carries no field of the earlier form outside its pieces",
  REVIEW_FORMS_NEVER_MIXED: "a review run that holds an earlier finding records no judgment",
  REVIEW_PIECE_HAS_A_FORM: "a piece takes one of the seven forms",
  REVIEW_PIECE_HOLDS_ITS_FORM: "a piece holds no field beside those of its form",
  REVIEW_MISSING_THING_IN_FAULT: "a missing thing stands among the pieces that show the fault alone",
  REVIEW_CARRIER_HOLDS_ONE_FIELD: "a carrier holds exactly one of change and list",
  REVIEW_CARRIER_OF_OLDER_ALONE: "an older finding alone holds a carrier",
  REVIEW_OLDER_LOOK_FOUND_NOTHING: "the second look of an older finding found no piece",
  REVIEW_BLOCKS_LOOK_CLOSES_FAULT:
    "the pieces the second look of a blocking finding found stand, in the same order, after the others of its fault",
  REVIEW_JUDGED_FINDING_FIELDS: "a finding of the judgment holds its ground, fault, against, summary, and body alone",
  REVIEW_JUDGED_FINDINGS_DIFFER: "no two findings of the judgment agree in ground, fault, against, summary, and body",
  REVIEW_JUDGED_CHANGE_OR_REASON:
    "a judgment names either a Change with the checksum of its text or the reason why there is none",
  REVIEW_RECORD_PIECE_NEEDS_CHANGE: "wording of the record stands only in a review whose judgment names a Change",
  REVIEW_JUDGED_CHANGE_IS_THE_RUNS:
    "the judgment names the Change the run was started with, and no Change where the run was started without one",
  REVIEW_ONE_JUDGMENT: "a review records one judgment",
  REVIEW_FINDING_AFTER_JUDGMENT: "a review finding is recorded after the judgment of its run",
  REVIEW_FINDING_IN_JUDGMENT:
    "a review finding answers to a finding of the judgment with the same ground, against, summary, and body, and the same fault before the pieces of its second look",
  REVIEW_FINDING_ANSWERS_ONCE: "a finding of the judgment is recorded once",
  AUDIT_KIND_MATCHES_CLASS: "the audit kind is compatible with the audit class",
  AUDIT_CHANGESET_CLASS_NEEDS_CHANGESET_SCOPE:
    "a unit whose audit class is the changeset itself is recorded only in a changeset-scoped run",
  AUDIT_CHANGESET_ROOT_ANCHORS_RUN:
    "a run rooted in the changeset class opens with a required, parentless unit whose subject is the run's changeset scope",
  AUDIT_REVIEW_UNIT_PARENT_IS_COHERENCE_ROOT: "a review unit names the run's coherence root as its parent",
  AUDIT_COVERAGE_GAP_IS_UNCOVERED: "a coverage-gap unit carries an uncovered coverage status",
  AUDIT_COVERAGE_GAP_HAS_NO_PROVENANCE: "a coverage-gap unit records no producer provenance",
  AUDIT_PARENT_IS_NOT_SELF: "a unit's parent unit differs from the unit itself",
  AUDIT_FIRST_UNIT_IS_ROOT: "the run's first unit records no parent unit",
  AUDIT_FILE_ROOT_MATCHES_SCOPE:
    "a file-scoped run opens with a required root unit whose subject is the run's file selector",
  AUDIT_FILE_RUN_HAS_ONE_ROOT: "a file-scoped run records no second root unit",
  AUDIT_PARENT_IS_RECORDED: "a child unit names a parent unit already recorded in the run",
  AUDIT_FINDING_UNIT_IS_RECORDED: "a finding names a unit already recorded as scope evidence in the run",
  JUDGED_PATHS_NEED_HEAD_COMMIT: "a run recording judged paths carries the head commit recorded at its start",
  JUDGED_PATH_HELD_AT_HEAD: "every judged path names a file the run's head commit holds",
  JUDGED_DELETIONS_NEED_CHANGE_INVENTORY:
    "a run recording judged deletions carries the change inventory recorded at its start",
  JUDGED_DELETION_LISTED_AS_DELETED: "every judged deletion names a path the run's change inventory lists as deleted",
  PROBE_PROTOCOL_ROOTS_RUN:
    "a probe run opens, in a file-scoped run, with a protocol unit whose subject is the run's file selector and names a probe.md directly inside a directory under a Node's probes/",
  PROBE_PROTOCOL_IS_FIRST_UNIT: "a probe run records its protocol unit as its first unit only",
  PROBE_ARTIFACT_IN_PROTOCOL_DIRECTORY:
    "an artifact unit's subject names a file of the form <slug>.<ext>, other than probe.md, directly inside the protocol unit's directory",
  PROBE_MANIFEST_SIGNATURE_VERIFIED:
    "a manifest unit carries a valid signature verified against the configured trusted-runner public key",
  PROBE_FINDING_ASSERTION_IS_RECORDED:
    "a probe finding names, by its subject and slug, an assertion unit already recorded in the run",
  PROBE_FINDING_ARTIFACT_IS_RECORDED:
    "a probe finding names, by its subject, an artifact unit already recorded in the run",
} as const;

export type EvidenceRequirement = (typeof EVIDENCE_REQUIREMENT)[keyof typeof EVIDENCE_REQUIREMENT];

/** Accept a validated payload. */
export function acceptEvidence<T>(value: T): EvidenceValidationResult<T> {
  return { ok: true, value };
}

/**
 * The dotted field path a rejection names, composed from the path segments a validator reads. A
 * producer reads the same path in the payload it sent, so the composition is the one grammar a
 * rejection reason and its reader share.
 */
export function evidenceFieldPath(...path: readonly string[]): string {
  return path.join(FIELD_PATH_SEPARATOR);
}

/**
 * Refuse a payload because one field is missing or malformed. Path segments compose the dotted
 * field path a producer reads in the payload it sent, so a nested validator names its own leaf
 * while its caller supplies the enclosing field.
 */
export function rejectEvidenceField(...path: readonly string[]): EvidenceValidationResult<never> {
  const fieldPath = `${FIELD_PATH_QUOTE}${evidenceFieldPath(...path)}${FIELD_PATH_QUOTE}`;
  return { ok: false, reason: `${FIELD_REASON_PREFIX}${fieldPath}${FIELD_REASON_SUFFIX}` };
}

/** Refuse a payload because it does not meet a structural requirement. */
export function rejectEvidenceRequirement(requirement: EvidenceRequirement): EvidenceValidationResult<never> {
  return { ok: false, reason: `${REQUIREMENT_REASON_PREFIX}${requirement}` };
}

/**
 * Refuse a payload because some of its entries do not meet a structural requirement, naming the
 * field path of each failing entry so a producer finds them in the payload it sent. The paths are
 * composed from product-authored segments and entry indexes, never from the entries' own values.
 */
export function rejectEvidenceRequirementAt(
  requirement: EvidenceRequirement,
  fieldPaths: readonly (readonly string[])[],
): EvidenceValidationResult<never> {
  const located = fieldPaths
    .map((path) => `${FIELD_PATH_QUOTE}${evidenceFieldPath(...path)}${FIELD_PATH_QUOTE}`)
    .join(FIELD_PATH_LIST_SEPARATOR);
  return { ok: false, reason: `${REQUIREMENT_REASON_PREFIX}${requirement}${FIELD_PATH_LIST_PREFIX}${located}` };
}

/**
 * Carry a nested validator's rejection outward unchanged. The nested validator already composed
 * the full field path from the prefix its caller supplied, so re-wrapping would restate it.
 */
export function forwardEvidenceRejection<T>(
  rejection: Extract<EvidenceValidationResult<unknown>, { readonly ok: false }>,
): EvidenceValidationResult<T> {
  return rejection;
}
