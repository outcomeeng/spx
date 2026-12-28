import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { validateReviewFinding } from "@/domains/verify/review-payload";
import { asJsonPayload } from "@testing/generators/verify/nested-payload";
import { REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";

describe("review payload provider-optionality properties", () => {
  it("accepts a finding with each of provider identity and URL present or absent", () => {
    assertProperty(
      fc.tuple(REVIEW_TEST_GENERATOR.finding(), REVIEW_TEST_GENERATOR.text(), REVIEW_TEST_GENERATOR.text()),
      ([drawn, providerIdentity, url]) => {
        const { originalCommit, body, finding } = drawn;
        const local = { originalCommit, body, finding };
        for (const provider of [{}, { providerIdentity }, { url }, { providerIdentity, url }]) {
          const payload = { ...local, ...provider };
          expect(validateReviewFinding(asJsonPayload(payload))).toEqual({ ok: true, value: payload });
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
