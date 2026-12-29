import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  REVIEW_FINDING_GROUND,
  REVIEW_PAYLOAD_FIELD,
  REVIEW_PIECE_FORM,
  type ReviewFindingSide,
  type ReviewPiece,
  validateJudgedReviewFinding,
  validateJudgedReviewTerminalMetadata,
  validateReviewJudgment,
} from "@/domains/verify/review-payload";
import { validateReviewFinding, validateReviewScope, validateReviewTerminalMetadata } from "@/domains/verify/verify";
import type { JsonValue } from "@/lib/agent-run-journal";
import { asJsonPayload } from "@testing/generators/verify/nested-payload";
import {
  REVIEW_FINDING_COURSE,
  REVIEW_TEST_GENERATOR,
  type ReviewFindingCourse,
} from "@testing/generators/verify/review";
import { VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";

type PayloadValidator = (payload: JsonValue) => { readonly ok: boolean };

/** Expect `validate` to read each drawn payload back unchanged. */
function expectConforms(payloads: fc.Arbitrary<unknown>, validate: PayloadValidator): void {
  assertProperty(
    payloads,
    (payload) => {
      expect(validate(asJsonPayload(payload))).toEqual({ ok: true, value: payload });
    },
    { level: PROPERTY_LEVEL.L1 },
  );
}

/** Expect `validate` to refuse each drawn payload. */
function expectRefused(payloads: fc.Arbitrary<{ readonly payload: JsonValue }>, validate: PayloadValidator): void {
  assertProperty(
    payloads,
    ({ payload }) => {
      expect(validate(payload).ok).toBe(false);
    },
    { level: PROPERTY_LEVEL.L1 },
  );
}

describe("review envelope and terminal metadata conformance", () => {
  it("conforms earlier-form review envelope payloads with or without provider identity and rejects judged-only fields", () => {
    assertProperty(
      VERIFY_TEST_GENERATOR.reviewTerminalMetadataVariants(),
      (variants) => {
        for (const envelope of variants) {
          expect(validateReviewTerminalMetadata(envelope as unknown as JsonValue)).toEqual({
            ok: true,
            value: envelope,
          });
          const withJudges = validateReviewTerminalMetadata({
            ...envelope,
            [REVIEW_PAYLOAD_FIELD.JUDGES]: ["judge-1"],
          } as unknown as JsonValue);
          expect(withJudges.ok).toBe(false);
          expect(withJudges.ok ? "" : withJudges.reason).toContain(`"${REVIEW_PAYLOAD_FIELD.JUDGES}"`);
          const withWithdrawn = validateReviewTerminalMetadata({
            ...envelope,
            [REVIEW_PAYLOAD_FIELD.WITHDRAWN]: [],
          } as unknown as JsonValue);
          expect(withWithdrawn.ok).toBe(false);
          expect(withWithdrawn.ok ? "" : withWithdrawn.reason).toContain(`"${REVIEW_PAYLOAD_FIELD.WITHDRAWN}"`);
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
  ])("rejects an earlier review envelope that lacks only its %s, naming the field", (field) => {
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

  it("reads back a judged envelope with its judges and withdrawn findings, with or without provider identity and URL", () => {
    expectConforms(REVIEW_TEST_GENERATOR.anyTerminalMetadata(), validateJudgedReviewTerminalMetadata);
  });

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedTerminalMetadata))(
    "refuses judged terminal metadata when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateJudgedReviewTerminalMetadata);
    },
  );
});

describe("reviewed-unit conformance", () => {
  it("conforms review scope payloads to the platform-neutral reviewed-unit schema", () => {
    expectConforms(REVIEW_TEST_GENERATOR.scopeUnit(), validateReviewScope);
    assertProperty(
      VERIFY_TEST_GENERATOR.invalidReviewScopeUnit(),
      (payload) => {
        expect(validateReviewScope(payload as JsonValue).ok).toBe(false);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedScopeUnits))(
    "refuses a reviewed unit when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateReviewScope);
    },
  );

  it.each([REVIEW_PAYLOAD_FIELD.LINE, REVIEW_PAYLOAD_FIELD.POSITION])(
    "rejects a reviewed unit and an anchored earlier finding whose %s is no positive integer, naming the field",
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
});

describe("earlier review finding conformance", () => {
  it("conforms earlier review finding payloads, anchored or unanchored, with FILED and STALE evidence read back unchanged", () => {
    expectConforms(VERIFY_TEST_GENERATOR.reviewFinding(), validateReviewFinding);
    expectConforms(VERIFY_TEST_GENERATOR.anchoredReviewFinding(), validateReviewFinding);
    expectConforms(VERIFY_TEST_GENERATOR.unanchoredReviewFinding(), validateReviewFinding);
    expectConforms(VERIFY_TEST_GENERATOR.filedOrStaleReviewFinding(), validateReviewFinding);
    assertProperty(
      VERIFY_TEST_GENERATOR.invalidReviewFinding(),
      (payload) => {
        expect(validateReviewFinding(payload as JsonValue).ok).toBe(false);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});

describe("judged review finding conformance", () => {
  it.each(Object.values(REVIEW_FINDING_GROUND))("reads back a finding with the ground %s", (ground) => {
    expectConforms(REVIEW_TEST_GENERATOR.findingOfGround(ground), validateJudgedReviewFinding);
  });

  it.each(Object.values(REVIEW_FINDING_COURSE))("reads back a finding that came to be %s", (course) => {
    expectConforms(REVIEW_TEST_GENERATOR.findingOfCourse(course), validateJudgedReviewFinding);
  });

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedFindingFields))(
    "refuses a finding when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateJudgedReviewFinding);
    },
  );

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedFindingCarriers))(
    "refuses a carrier when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateJudgedReviewFinding);
    },
  );

  it.each([REVIEW_PAYLOAD_FIELD.CHANGE, REVIEW_PAYLOAD_FIELD.LIST])(
    "reads back an older finding whose carrier holds its %s alone",
    (field) => {
      expectConforms(
        REVIEW_TEST_GENERATOR.findingOfCourse(REVIEW_FINDING_COURSE.OLDER).filter(({ finding }) =>
          finding.carrier !== undefined && field in finding.carrier
        ),
        validateJudgedReviewFinding,
      );
    },
  );

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedFindingLooks))(
    "refuses a second look when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateJudgedReviewFinding);
    },
  );
});

/** A finding of `course` whose side `side` opens with `piece`. */
function findingHolding(
  piece: fc.Arbitrary<ReviewPiece>,
  side: ReviewFindingSide,
  course: ReviewFindingCourse,
): fc.Arbitrary<unknown> {
  return fc.tuple(REVIEW_TEST_GENERATOR.findingOfCourse(course), piece).map(([finding, held]) => ({
    ...finding,
    finding: { ...finding.finding, [side]: [held, ...finding.finding[side]] },
  }));
}

describe("piece conformance", () => {
  it.each(Object.values(REVIEW_PIECE_FORM))("reads back a piece of the form %s on each side that admits it", (form) => {
    const { FAULT, AGAINST } = REVIEW_PAYLOAD_FIELD;
    const sides = form === REVIEW_PIECE_FORM.MISSING_THING ? [FAULT] : [FAULT, AGAINST];
    for (const side of sides) {
      expectConforms(
        findingHolding(REVIEW_TEST_GENERATOR.pieceOfForm(form), side, REVIEW_FINDING_COURSE.BLOCKS),
        validateJudgedReviewFinding,
      );
    }
  });

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedFindingPieces))(
    "refuses a piece when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateJudgedReviewFinding);
    },
  );
});

describe("judgment conformance", () => {
  it("reads back a judgment that names a Change with its checksum, or the reason why there is none, with or without findings", () => {
    expectConforms(REVIEW_TEST_GENERATOR.anyJudgment(), validateReviewJudgment);
  });

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedJudgments))(
    "refuses a judgment when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateReviewJudgment);
    },
  );
});
