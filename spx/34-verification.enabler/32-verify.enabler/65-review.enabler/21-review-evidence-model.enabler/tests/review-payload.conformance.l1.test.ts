import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  REVIEW_PAYLOAD_FIELD,
  validateReviewFinding,
  validateReviewScope,
  validateReviewTerminalMetadata,
} from "@/domains/verify/verify";
import type { JsonValue } from "@/lib/agent-run-journal";
import {
  RETIRED_FINDING_LABEL,
  VERIFY_TEST_GENERATOR,
  WRITTEN_FINDING_FIELD,
  writtenReviewFindingPath,
} from "@testing/generators/verify/verify";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";

describe("review payload conformance", () => {
  it("conforms review envelope payloads to the platform-neutral review envelope schema", () => {
    assertProperty(
      VERIFY_TEST_GENERATOR.reviewTerminalMetadataVariants(),
      (variants) => {
        for (const envelope of variants) {
          expect(validateReviewTerminalMetadata(envelope as unknown as JsonValue)).toEqual({
            ok: true,
            value: envelope,
          });
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
    assertProperty(
      VERIFY_TEST_GENERATOR.invalidReviewTerminalMetadata(),
      (payload) => {
        expect(validateReviewTerminalMetadata(payload as JsonValue).ok).toBe(false);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it.each([
    REVIEW_PAYLOAD_FIELD.ACTOR,
    REVIEW_PAYLOAD_FIELD.STATE,
    REVIEW_PAYLOAD_FIELD.BODY,
    REVIEW_PAYLOAD_FIELD.SUBMITTED_AT,
    REVIEW_PAYLOAD_FIELD.COMMIT,
  ])("rejects a review envelope that lacks only its %s, naming the field", (field) => {
    assertProperty(
      VERIFY_TEST_GENERATOR.reviewTerminalMetadataVariants(),
      (variants) => {
        for (const envelope of variants) {
          const payload = Object.fromEntries(Object.entries(envelope).filter(([name]) => name !== field));
          const result = validateReviewTerminalMetadata(payload);
          expect(result.ok ? "" : result.reason).toContain(`"${field}"`);
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it.each([REVIEW_PAYLOAD_FIELD.LINE, REVIEW_PAYLOAD_FIELD.POSITION])(
    "rejects a reviewed unit and an anchored finding whose %s is no positive integer, naming the field",
    (field) => {
      assertProperty(
        fc.record({
          unit: VERIFY_TEST_GENERATOR.reviewScopeUnit(),
          finding: VERIFY_TEST_GENERATOR.anchoredReviewFinding(),
          invalid: fc.oneof(fc.integer({ max: 0 }), fc.integer({ min: 1 }).map((whole) => whole + 0.5), fc.string()),
        }),
        ({ unit, finding, invalid }) => {
          const scoped = validateReviewScope({ ...unit, [field]: invalid });
          const found = validateReviewFinding({ ...finding, [field]: invalid } as unknown as JsonValue);
          expect(scoped.ok ? "" : scoped.reason).toContain(`"${field}"`);
          expect(found.ok ? "" : found.reason).toContain(`"${field}"`);
        },
        { level: PROPERTY_LEVEL.L1 },
      );
    },
  );

  it("conforms review scope payloads to the platform-neutral reviewed-unit schema", () => {
    assertProperty(
      VERIFY_TEST_GENERATOR.reviewScopeUnit(),
      (unit) => {
        expect(validateReviewScope(unit as unknown as JsonValue)).toEqual({ ok: true, value: unit });
      },
      { level: PROPERTY_LEVEL.L1 },
    );
    assertProperty(
      VERIFY_TEST_GENERATOR.invalidReviewScopeUnit(),
      (payload) => {
        expect(validateReviewScope(payload as JsonValue).ok).toBe(false);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("conforms review finding payloads to the platform-neutral review comment schema with required SPX finding metadata", () => {
    assertProperty(
      VERIFY_TEST_GENERATOR.reviewFinding(),
      (finding) => {
        expect(validateReviewFinding(finding as unknown as JsonValue)).toEqual({ ok: true, value: finding });
      },
      { level: PROPERTY_LEVEL.L1 },
    );
    assertProperty(
      VERIFY_TEST_GENERATOR.invalidReviewFinding(),
      (payload) => {
        expect(validateReviewFinding(payload as JsonValue).ok).toBe(false);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("conforms anchored findings and unanchored findings, with a path or without one, read back unchanged", () => {
    assertProperty(
      VERIFY_TEST_GENERATOR.anchoredReviewFinding(),
      (finding) => {
        expect(validateReviewFinding(finding as unknown as JsonValue)).toEqual({ ok: true, value: finding });
      },
      { level: PROPERTY_LEVEL.L1 },
    );
    assertProperty(
      VERIFY_TEST_GENERATOR.unanchoredReviewFinding(),
      (finding) => {
        expect(validateReviewFinding(finding as unknown as JsonValue)).toEqual({ ok: true, value: finding });
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("conforms FILED review findings carrying their carrier reference and base-ref evidence, read back unchanged", () => {
    assertProperty(
      VERIFY_TEST_GENERATOR.filedReviewFinding(),
      (finding) => {
        expect(validateReviewFinding(finding as unknown as JsonValue)).toEqual({ ok: true, value: finding });
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("refuses the disposition STALE, naming the field", () => {
    assertProperty(
      VERIFY_TEST_GENERATOR.filedReviewFinding(),
      (finding) => {
        const payload = { ...finding, finding: { ...finding.finding, disposition: RETIRED_FINDING_LABEL.REVIEW } };
        const result = validateReviewFinding(payload as unknown as JsonValue);
        expect(result.ok ? "" : result.reason).toContain(
          `"${writtenReviewFindingPath(WRITTEN_FINDING_FIELD.DISPOSITION)}"`,
        );
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
