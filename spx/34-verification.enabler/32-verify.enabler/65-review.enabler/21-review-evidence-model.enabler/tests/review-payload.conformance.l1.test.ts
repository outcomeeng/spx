import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  REVIEW_FINDING_GROUND,
  REVIEW_PAYLOAD_FIELD,
  REVIEW_PIECE_FORM,
  type ReviewFindingSide,
  type ReviewPiece,
  validateReviewFinding,
  validateReviewJudgment,
  validateReviewScope,
  validateReviewTerminalMetadata,
} from "@/domains/verify/review-payload";
import type { JsonValue } from "@/lib/agent-run-journal";
import { asJsonPayload } from "@testing/generators/verify/nested-payload";
import {
  REVIEW_FINDING_COURSE,
  REVIEW_TEST_GENERATOR,
  type ReviewFindingCourse,
} from "@testing/generators/verify/review";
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
  it("reads back an envelope with its judges and withdrawn findings, with or without provider identity and URL", () => {
    expectConforms(REVIEW_TEST_GENERATOR.anyTerminalMetadata(), validateReviewTerminalMetadata);
  });

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedTerminalMetadata))(
    "refuses terminal metadata when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateReviewTerminalMetadata);
    },
  );
});

describe("reviewed-unit conformance", () => {
  it("reads back a reviewed unit", () => {
    expectConforms(REVIEW_TEST_GENERATOR.scopeUnit(), validateReviewScope);
  });

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedScopeUnits))(
    "refuses a reviewed unit when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateReviewScope);
    },
  );
});

describe("review finding conformance", () => {
  it.each(Object.values(REVIEW_FINDING_GROUND))("reads back a finding with the ground %s", (ground) => {
    expectConforms(REVIEW_TEST_GENERATOR.findingOfGround(ground), validateReviewFinding);
  });

  it.each(Object.values(REVIEW_FINDING_COURSE))("reads back a finding that came to be %s", (course) => {
    expectConforms(REVIEW_TEST_GENERATOR.findingOfCourse(course), validateReviewFinding);
  });

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedFindingFields))(
    "refuses a finding when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateReviewFinding);
    },
  );

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedFindingCarriers))(
    "refuses a carrier when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateReviewFinding);
    },
  );

  it.each([REVIEW_PAYLOAD_FIELD.CHANGE, REVIEW_PAYLOAD_FIELD.LIST])(
    "reads back an older finding whose carrier holds its %s alone",
    (field) => {
      expectConforms(
        REVIEW_TEST_GENERATOR.findingOfCourse(REVIEW_FINDING_COURSE.OLDER).filter(({ finding }) =>
          finding.carrier !== undefined && field in finding.carrier
        ),
        validateReviewFinding,
      );
    },
  );

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedFindingLooks))(
    "refuses a second look when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateReviewFinding);
    },
  );
});

/** A finding of `course` whose side `side` closes with `piece` where nothing follows it. */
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
        validateReviewFinding,
      );
    }
  });

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedFindingPieces))(
    "refuses a piece when %s",
    (_condition, payloads) => {
      expectRefused(payloads, validateReviewFinding);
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
