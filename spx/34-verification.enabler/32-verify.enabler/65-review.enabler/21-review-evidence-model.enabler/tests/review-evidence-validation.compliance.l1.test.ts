import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE, verifyAppendFindingCommand } from "@/commands/verify/cli";
import { EVIDENCE_REQUIREMENT, evidenceFieldPath } from "@/domains/verify/evidence-rejection";
import {
  evidenceValidatorFor,
  validateReviewFinding,
  VERIFY_EVIDENCE_KIND,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import {
  arbitraryDefectReviewFindingWithRefusedCarrier,
  arbitraryReviewFindingMissingRequiredField,
  arbitraryReviewFindingWithoutAnchor,
  arbitraryReviewFindingWithoutBaseRefEvidence,
  arbitraryReviewFindingWithPartialAnchor,
  arbitraryReviewFindingWithRefusedCarrier,
  arbitraryReviewScopeMissingRequiredField,
  arbitrarySealedEntryReviewFinding,
  MALFORMED_CARRIER_CASES,
  REFUSED_CARRIER_CASES,
  sampleVerifyTestValue,
  VERIFY_TEST_GENERATOR,
  WRITTEN_FINDING_FIELD,
  writtenReviewFindingPath,
} from "@testing/generators/verify/verify";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";
import { readVerifyRunEvents, reviewAppendScenario, verifyAppendOptions } from "@testing/harnesses/verify/harness";

describe("review evidence validation", () => {
  it("names the missing required field when it rejects a review scope payload", () => {
    assertProperty(
      arbitraryReviewScopeMissingRequiredField(),
      (scenario) => {
        const result = evidenceValidatorFor(VERIFY_VERIFICATION_TYPE.REVIEW, VERIFY_EVIDENCE_KIND.SCOPE)?.({
          payload: scenario.payload,
          events: [],
          selector: {
            scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
            scopeIdentity: sampleReviewScopeIdentity(),
          },
        });
        expect(result?.ok).toBe(false);
        expect(result?.ok === false ? result.reason : "").toContain(scenario.missingField);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("names the missing required field when it rejects a review finding payload", () => {
    assertProperty(
      arbitraryReviewFindingMissingRequiredField(),
      (scenario) => {
        const result = evidenceValidatorFor(VERIFY_VERIFICATION_TYPE.REVIEW, VERIFY_EVIDENCE_KIND.FINDING)?.({
          payload: scenario.payload,
          events: [],
          selector: {
            scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
            scopeIdentity: sampleReviewScopeIdentity(),
          },
        });
        expect(result?.ok).toBe(false);
        expect(result?.ok === false ? result.reason : "").toContain(scenario.missingField);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it.each(REFUSED_CARRIER_CASES.map((refused) => [refused.label, refused] as const))(
    "refuses a FILED review finding with %s, naming the failing path",
    (_label, refused) => {
      assertProperty(
        arbitraryReviewFindingWithRefusedCarrier(refused),
        (payload) => {
          const result = validateReviewFinding(payload);
          expect(result.ok ? "" : result.reason).toContain(`"${writtenReviewFindingPath(refused.failingPath)}"`);
        },
        { level: PROPERTY_LEVEL.L1 },
      );
    },
  );

  it.each(MALFORMED_CARRIER_CASES.map((refused) => [refused.label, refused] as const))(
    "refuses a BLOCKING or DEBT review finding with %s, naming the failing path",
    (_label, refused) => {
      assertProperty(
        arbitraryDefectReviewFindingWithRefusedCarrier(refused),
        (payload) => {
          const result = validateReviewFinding(payload);
          expect(result.ok ? "" : result.reason).toContain(`"${writtenReviewFindingPath(refused.failingPath)}"`);
        },
        { level: PROPERTY_LEVEL.L1 },
      );
    },
  );

  it("refuses a new FILED review finding that names an issues entry in the place of its carrier", () => {
    assertProperty(
      arbitrarySealedEntryReviewFinding(),
      (payload) => {
        const result = validateReviewFinding(payload);
        expect(result.ok ? "" : result.reason).toContain(
          `"${writtenReviewFindingPath(WRITTEN_FINDING_FIELD.CARRIER)}"`,
        );
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("refuses a FILED review finding without base-ref evidence, naming the field", () => {
    assertProperty(
      arbitraryReviewFindingWithoutBaseRefEvidence(),
      (payload) => {
        const result = validateReviewFinding(payload);
        expect(result.ok ? "" : result.reason).toContain(
          `"${writtenReviewFindingPath(WRITTEN_FINDING_FIELD.BASE_REF_EVIDENCE)}"`,
        );
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("appends no journal event for a FILED review finding without a valid carrier or base-ref evidence", async () => {
    const { scenario, fs, deps, runToken } = await reviewAppendScenario();
    const before = await readVerifyRunEvents(scenario, runToken, fs);

    for (
      const payload of [
        ...REFUSED_CARRIER_CASES.map((refused) =>
          sampleGeneratedValue(arbitraryReviewFindingWithRefusedCarrier(refused))
        ),
        sampleGeneratedValue(arbitraryReviewFindingWithoutBaseRefEvidence()),
      ]
    ) {
      const result = await verifyAppendFindingCommand(
        verifyAppendOptions(scenario, {
          run: runToken,
          payload: JSON.stringify(payload),
          idempotencyKey: sampleGeneratedValue(VERIFY_TEST_GENERATOR.idempotencyKey()),
        }),
        deps,
      );
      expect(result.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    }
    expect(await readVerifyRunEvents(scenario, runToken, fs)).toEqual(before);
  });

  it("names the unmet structural requirement when a review scope payload is not a JSON object", () => {
    const result = evidenceValidatorFor(VERIFY_VERIFICATION_TYPE.REVIEW, VERIFY_EVIDENCE_KIND.SCOPE)?.({
      payload: sampleReviewScopeIdentity(),
      events: [],
      selector: { scopeType: VERIFY_SCOPE_TYPE.CHANGESET, scopeIdentity: sampleReviewScopeIdentity() },
    });
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  });

  it("names the unmet structural requirement when a review finding payload is not a JSON object", () => {
    const result = evidenceValidatorFor(VERIFY_VERIFICATION_TYPE.REVIEW, VERIFY_EVIDENCE_KIND.FINDING)?.({
      payload: sampleReviewScopeIdentity(),
      events: [],
      selector: { scopeType: VERIFY_SCOPE_TYPE.CHANGESET, scopeIdentity: sampleReviewScopeIdentity() },
    });
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  });

  it("names the unmet structural requirement when a review finding anchors to neither line nor position", () => {
    assertProperty(
      arbitraryReviewFindingWithoutAnchor(),
      (payload) => {
        const result = evidenceValidatorFor(VERIFY_VERIFICATION_TYPE.REVIEW, VERIFY_EVIDENCE_KIND.FINDING)?.({
          payload,
          events: [],
          selector: { scopeType: VERIFY_SCOPE_TYPE.CHANGESET, scopeIdentity: sampleReviewScopeIdentity() },
        });
        expect(result?.ok).toBe(false);
        expect(result?.ok === false ? result.reason : "").toContain(EVIDENCE_REQUIREMENT.REVIEW_FINDING_ANCHOR);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("names a missing anchor field when a review finding carries some but not all of line-or-position, side, and diff hunk", () => {
    assertProperty(
      arbitraryReviewFindingWithPartialAnchor(),
      (scenario) => {
        const result = evidenceValidatorFor(VERIFY_VERIFICATION_TYPE.REVIEW, VERIFY_EVIDENCE_KIND.FINDING)?.({
          payload: scenario.payload,
          events: [],
          selector: { scopeType: VERIFY_SCOPE_TYPE.CHANGESET, scopeIdentity: sampleReviewScopeIdentity() },
        });
        expect(result?.ok).toBe(false);
        const reason = result?.ok === false ? result.reason : "";
        expect(
          scenario.missingFields.some((field) => reason.includes(JSON.stringify(evidenceFieldPath(field)))),
        ).toBe(true);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});

function sampleReviewScopeIdentity(): string {
  return sampleVerifyTestValue(STATE_STORE_TEST_GENERATOR.scopeToken());
}
