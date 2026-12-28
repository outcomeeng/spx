import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { REVIEW_PIECE_FORM, type ReviewFinding } from "@/domains/verify/review-payload";
import {
  REVIEW_FINDING_IDENTITY_RULE,
  reviewFindingIdentityFields,
  reviewRunSetFindingIdentity,
  reviewRunSetScopeUnitKey,
  reviewScopeUnitKey,
} from "@/domains/verify/review-run-set";
import { findingIdentityKey } from "@/domains/verify/run-set";
import { VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import type { JsonValue } from "@/lib/agent-run-journal";
import { asJsonPayload } from "@testing/generators/verify/nested-payload";
import { REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";

const pieceForms = Object.values(REVIEW_PIECE_FORM);
const formsWithPath = pieceForms.filter((form) => form !== REVIEW_PIECE_FORM.RECORD);

function identityKeyOf(finding: ReviewFinding): string {
  return findingIdentityKey(reviewFindingIdentityFields(finding));
}

/** The key the payload-shaped adapter gives a finding's payload. */
function adaptedKeyOf(finding: ReviewFinding): string {
  return findingIdentityKey(reviewRunSetFindingIdentity(asJsonPayload(finding)));
}

/** Expect the adapter to map each payload to an identity made of the whole payload. */
function expectWholePayloadIdentity(payloads: fc.Arbitrary<JsonValue>): void {
  assertProperty(
    payloads,
    (payload) => {
      const canonical = JSON.stringify(payload);
      expect(reviewRunSetFindingIdentity(payload)).toEqual({
        verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
        normalizedSubject: canonical,
        rule: REVIEW_FINDING_IDENTITY_RULE,
        fingerprint: canonical,
      });
    },
    { level: PROPERTY_LEVEL.L1 },
  );
}

describe("review finding identity properties", () => {
  it("composes the identity from the review type, the empty rule, and the SPX summary", () => {
    assertProperty(
      REVIEW_TEST_GENERATOR.finding(),
      (finding) => {
        expect(reviewFindingIdentityFields(finding)).toMatchObject({
          verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
          rule: "",
          fingerprint: finding.finding.summary,
        });
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it.each(pieceForms)(
    "keeps the identity of a finding that opens with a piece of the form %s when all but form, path, and summary change",
    (form) => {
      assertProperty(
        REVIEW_TEST_GENERATOR.sameIdentityPair(form),
        ({ base, other }) => {
          expect(identityKeyOf(other)).toBe(identityKeyOf(base));
          expect(adaptedKeyOf(other)).toBe(adaptedKeyOf(base));
        },
        { level: PROPERTY_LEVEL.L1 },
      );
    },
  );

  it.each(formsWithPath)("separates findings that open with the form %s by the path of that piece", (form) => {
    assertProperty(
      REVIEW_TEST_GENERATOR.pathDivergentPair(form),
      ({ base, other }) => {
        expect(identityKeyOf(other)).not.toBe(identityKeyOf(base));
        expect(adaptedKeyOf(other)).not.toBe(adaptedKeyOf(base));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it.each([
    ["the form of the first piece", REVIEW_TEST_GENERATOR.formDivergentPair()],
    ["the SPX summary", REVIEW_TEST_GENERATOR.summaryDivergentPair()],
  ])("separates findings by %s alone", (_axis, pairs) => {
    assertProperty(
      pairs,
      ({ base, other }) => {
        expect(identityKeyOf(other)).not.toBe(identityKeyOf(base));
        expect(adaptedKeyOf(other)).not.toBe(adaptedKeyOf(base));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("maps a non-conforming finding payload to its whole-payload identity", () => {
    expectWholePayloadIdentity(REVIEW_TEST_GENERATOR.rejectedFinding());
    expectWholePayloadIdentity(REVIEW_TEST_GENERATOR.nonObjectPayload());
  });
});

describe("review scope key properties", () => {
  it("keeps the key of a reviewed unit when all but its side and path change", () => {
    assertProperty(
      REVIEW_TEST_GENERATOR.unitSharingKeyPair(),
      ({ base, other }) => {
        expect(reviewScopeUnitKey(other)).toBe(reviewScopeUnitKey(base));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it.each([
    ["the anchor side", REVIEW_TEST_GENERATOR.unitSideDivergentPair()],
    ["the anchor path", REVIEW_TEST_GENERATOR.unitPathDivergentPair()],
  ])("separates reviewed units by %s alone", (_axis, pairs) => {
    assertProperty(
      pairs,
      ({ base, other }) => {
        expect(reviewScopeUnitKey(other)).not.toBe(reviewScopeUnitKey(base));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("maps a reviewed-unit payload to the key of its unit", () => {
    assertProperty(
      REVIEW_TEST_GENERATOR.scopeUnit(),
      (unit) => {
        expect(reviewRunSetScopeUnitKey(asJsonPayload(unit))).toBe(reviewScopeUnitKey(unit));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("gives every judgment one key, which no reviewed unit shares", () => {
    assertProperty(
      fc.tuple(
        REVIEW_TEST_GENERATOR.anyJudgment(),
        REVIEW_TEST_GENERATOR.anyJudgment(),
        REVIEW_TEST_GENERATOR.scopeUnit(),
      ),
      ([one, another, unit]) => {
        const key = reviewRunSetScopeUnitKey(asJsonPayload(one));
        expect(reviewRunSetScopeUnitKey(asJsonPayload(another))).toBe(key);
        expect(reviewScopeUnitKey(unit)).not.toBe(key);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("maps a non-conforming scope payload to its whole payload", () => {
    assertProperty(
      fc.oneof(
        REVIEW_TEST_GENERATOR.rejectedScopeUnit(),
        REVIEW_TEST_GENERATOR.rejectedJudgment(),
        REVIEW_TEST_GENERATOR.nonObjectPayload(),
      ),
      (payload) => {
        expect(reviewRunSetScopeUnitKey(payload)).toBe(JSON.stringify(payload));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
