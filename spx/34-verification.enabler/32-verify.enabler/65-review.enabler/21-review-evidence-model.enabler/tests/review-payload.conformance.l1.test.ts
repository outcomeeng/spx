import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  isCommitIdentity,
  isHttpsUrl,
  isRepositoryName,
  isSha256Digest,
  isVerifyChangeIdentity,
} from "@/domains/verify/identity-forms";
import {
  REVIEW_PAYLOAD_FIELD,
  validateReviewFinding,
  validateReviewScope,
  validateReviewTerminalMetadata,
} from "@/domains/verify/verify";
import type { JsonValue } from "@/lib/agent-run-journal";
import {
  arbitraryChangeIdentity,
  arbitraryCommitIdentity,
  arbitraryHttpsUrl,
  arbitraryMalformedCommitIdentity,
  arbitraryMalformedHttpsUrl,
  arbitraryMalformedRepositoryName,
  arbitraryMalformedSha256Digest,
  arbitraryNonCanonicalChangeIdentity,
  arbitraryRepositoryName,
  arbitrarySha256Digest,
} from "@testing/generators/verify/change-identity";
import { asJsonPayload, withNestedValue, withoutNestedField } from "@testing/generators/verify/nested-payload";
import { VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";

describe("review payload conformance", () => {
  it("conforms review envelope payloads to the platform-neutral review envelope schema", () => {
    assertProperty(
      VERIFY_TEST_GENERATOR.reviewTerminalMetadataVariants(),
      (variants) => {
        for (const envelope of variants) {
          expect(validateReviewTerminalMetadata(asJsonPayload(envelope))).toEqual({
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
          const payload = withoutNestedField(asJsonPayload(envelope), [field]);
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
          const scoped = validateReviewScope(withNestedValue(asJsonPayload(unit), [field], invalid));
          const found = validateReviewFinding(withNestedValue(asJsonPayload(finding), [field], invalid));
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
        expect(validateReviewScope(asJsonPayload(unit))).toEqual({ ok: true, value: unit });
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
        expect(validateReviewFinding(asJsonPayload(finding))).toEqual({ ok: true, value: finding });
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
        expect(validateReviewFinding(asJsonPayload(finding))).toEqual({ ok: true, value: finding });
      },
      { level: PROPERTY_LEVEL.L1 },
    );
    assertProperty(
      VERIFY_TEST_GENERATOR.unanchoredReviewFinding(),
      (finding) => {
        expect(validateReviewFinding(asJsonPayload(finding))).toEqual({ ok: true, value: finding });
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("conforms FILED and STALE review findings carrying their entry reference and base-ref evidence, read back unchanged", () => {
    assertProperty(
      VERIFY_TEST_GENERATOR.filedOrStaleReviewFinding(),
      (finding) => {
        expect(validateReviewFinding(asJsonPayload(finding))).toEqual({ ok: true, value: finding });
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});

describe("verification identity form helpers", () => {
  it("accepts canonical Change identities and rejects malformed ones", () => {
    assertProperty(
      arbitraryChangeIdentity(),
      (identity) => {
        expect(isVerifyChangeIdentity(identity)).toBe(true);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
    assertProperty(
      arbitraryNonCanonicalChangeIdentity(),
      (identity) => {
        expect(isVerifyChangeIdentity(identity)).toBe(false);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("accepts owner/repo repository names and rejects malformed ones", () => {
    assertProperty(
      arbitraryRepositoryName(),
      (name) => {
        expect(isRepositoryName(name)).toBe(true);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
    assertProperty(
      arbitraryMalformedRepositoryName(),
      (name) => {
        expect(isRepositoryName(name)).toBe(false);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("accepts full commit identities and lowercase 64-hex SHA-256 digests and rejects malformed ones", () => {
    assertProperty(
      arbitraryCommitIdentity(),
      (commit) => {
        expect(isCommitIdentity(commit)).toBe(true);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
    assertProperty(
      arbitraryMalformedCommitIdentity(),
      (commit) => {
        expect(isCommitIdentity(commit)).toBe(false);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
    assertProperty(
      arbitrarySha256Digest(),
      (digest) => {
        expect(isSha256Digest(digest)).toBe(true);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
    assertProperty(
      arbitraryMalformedSha256Digest(),
      (digest) => {
        expect(isSha256Digest(digest)).toBe(false);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("accepts https URLs without whitespace and rejects malformed ones", () => {
    assertProperty(
      arbitraryHttpsUrl(),
      (url) => {
        expect(isHttpsUrl(url)).toBe(true);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
    assertProperty(
      arbitraryMalformedHttpsUrl(),
      (url) => {
        expect(isHttpsUrl(url)).toBe(false);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
