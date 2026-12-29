import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { validateJudgedReviewFinding } from "@/domains/verify/review-payload";
import { validateReviewFinding } from "@/domains/verify/verify";
import type { JsonValue } from "@/lib/agent-run-journal";
import { asJsonPayload } from "@testing/generators/verify/nested-payload";
import { REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";

describe("review payload provider-optionality properties", () => {
  it("accepts local and provider-backed earlier review comments without requiring GitHub provider fields", () => {
    assertProperty(
      VERIFY_TEST_GENERATOR.reviewFindingAnchorVariants(),
      (variants) => {
        for (const finding of variants) {
          expect(validateReviewFinding(finding as unknown as JsonValue)).toEqual({ ok: true, value: finding });
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("accepts a judged finding with each of provider identity and URL present or absent", () => {
    assertProperty(
      fc.tuple(REVIEW_TEST_GENERATOR.finding(), REVIEW_TEST_GENERATOR.text(), REVIEW_TEST_GENERATOR.text()),
      ([drawn, providerIdentity, url]) => {
        const { originalCommit, body, finding } = drawn;
        const local = { originalCommit, body, finding };
        for (const provider of [{}, { providerIdentity }, { url }, { providerIdentity, url }]) {
          const payload = { ...local, ...provider };
          expect(validateJudgedReviewFinding(asJsonPayload(payload))).toEqual({ ok: true, value: payload });
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
