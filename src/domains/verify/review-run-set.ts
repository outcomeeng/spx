import type { FindingIdentityFields } from "@/domains/verify/run-set";
import {
  readRecordedReviewFinding,
  type ReviewFinding,
  type ReviewScopeUnit,
  validateReviewScope,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import type { JsonValue } from "@/lib/agent-run-journal";

/** Review defines no rule vocabulary; the identity record's rule component is this review-owned constant. */
export const REVIEW_FINDING_IDENTITY_RULE = "";

/**
 * The normalized subject of a review anchor: the side and path name where a defect lives across
 * commits, while line, position, and provider anchors move with each re-publication.
 */
function reviewAnchorSubject(side: string, path: string): string {
  return JSON.stringify([side, path]);
}

/** The subject of a finding that concerns the changeset as a whole and carries no path. */
export const REVIEW_CHANGESET_FINDING_SUBJECT = JSON.stringify(["changeset"]);

/**
 * The subject of an unanchored finding that concerns one path and carries no side. The object
 * shape differs from the array shapes of the anchored and changeset-wide subjects, so no path
 * value can make this subject equal either.
 */
function reviewPathSubject(path: string): string {
  return JSON.stringify({ path });
}

function reviewFindingSubject(finding: ReviewFinding): string {
  if (finding.side !== undefined) return reviewAnchorSubject(finding.side, finding.path);
  return finding.path === undefined ? REVIEW_CHANGESET_FINDING_SUBJECT : reviewPathSubject(finding.path);
}

/** Map a validated review finding to its run-set identity fields. */
export function reviewFindingIdentityFields(finding: ReviewFinding): FindingIdentityFields {
  return {
    verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
    normalizedSubject: reviewFindingSubject(finding),
    rule: REVIEW_FINDING_IDENTITY_RULE,
    fingerprint: finding.finding.summary,
  };
}

/** Map a validated reviewed unit to its run-set coverage key. */
export function reviewScopeUnitKey(unit: ReviewScopeUnit): string {
  return reviewAnchorSubject(unit.side, unit.path);
}

function wholePayloadIdentity(payload: JsonValue): FindingIdentityFields {
  const canonical = JSON.stringify(payload);
  return {
    verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
    normalizedSubject: canonical,
    rule: REVIEW_FINDING_IDENTITY_RULE,
    fingerprint: canonical,
  };
}

/**
 * Total payload-shaped finding-identity adapter for the run-set projection: a validated review
 * finding maps through its schema fields; a non-conforming payload maps to its whole-payload
 * canonical identity instead of throwing.
 */
export function reviewRunSetFindingIdentity(payload: JsonValue): FindingIdentityFields {
  const finding = readRecordedReviewFinding(payload);
  return finding.ok ? reviewFindingIdentityFields(finding.value) : wholePayloadIdentity(payload);
}

/** Total payload-shaped reviewed-unit key adapter for the run-set projection. */
export function reviewRunSetScopeUnitKey(payload: JsonValue): string {
  const unit = validateReviewScope(payload);
  return unit.ok ? reviewScopeUnitKey(unit.value) : JSON.stringify(payload);
}
