import {
  isReviewJudgmentPayload,
  type ReviewFinding,
  reviewPieceForm,
  type ReviewScopeUnit,
  validateReviewFinding,
  validateReviewJudgment,
  validateReviewScope,
} from "@/domains/verify/review-payload";
import type { FindingIdentityFields } from "@/domains/verify/run-set";
import { VERIFY_SCOPE_PAYLOAD_FIELD, VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import type { JsonValue } from "@/lib/agent-run-journal";

/** Review defines no rule vocabulary; the identity record's rule component is this review-owned constant. */
export const REVIEW_FINDING_IDENTITY_RULE = "";

/**
 * The key of every judgment. A judgment is no reviewed unit, so two runs share it and its presence
 * opens no coverage gap; the key of a reviewed unit is a list of two entries and never equals it.
 */
export const REVIEW_JUDGMENT_SCOPE_KEY = JSON.stringify(["judgment"]);

/**
 * The subject of a finding: the form and the path of the first piece that shows the fault, and the
 * form alone for wording of the record, which has no path.
 */
function reviewFindingSubject(finding: ReviewFinding): string {
  const [first] = finding.finding.fault;
  const form = reviewPieceForm(first);
  return JSON.stringify("path" in first ? [form, first.path] : [form]);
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
  return JSON.stringify([unit.side, unit.path]);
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
  const finding = validateReviewFinding(payload);
  return finding.ok ? reviewFindingIdentityFields(finding.value) : wholePayloadIdentity(payload);
}

/** Total payload-shaped scope key adapter for the run-set projection, over reviewed units and judgments. */
export function reviewRunSetScopeUnitKey(payload: JsonValue): string {
  if (isReviewJudgmentPayload(payload)) {
    return validateReviewJudgment(payload, Object.values(VERIFY_SCOPE_PAYLOAD_FIELD)).ok
      ? REVIEW_JUDGMENT_SCOPE_KEY
      : JSON.stringify(payload);
  }
  const unit = validateReviewScope(payload);
  return unit.ok ? reviewScopeUnitKey(unit.value) : JSON.stringify(payload);
}
