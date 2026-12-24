import { describe, expect, it } from "vitest";

import { VERIFY_CLI_ERROR, VERIFY_CLI_EXIT_CODE, verifyFinishCommand } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { EVIDENCE_REQUIREMENT } from "@/domains/verify/evidence-rejection";
import {
  evidenceValidatorFor,
  VERIFY_EVIDENCE_KIND,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { JOURNAL_REPORTER_TEST_GENERATOR } from "@testing/generators/testing/journal-reporter";
import { sampleVerifyTestValue } from "@testing/generators/verify/verify";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";
import {
  assertInvalidTestFindingRejectedBeforeAppend,
  assertInvalidTestScopeRejectedBeforeAppend,
  assertTestTerminalRejectsAgenticDisposition,
  assertTestTerminalRejectsPassedWithFindings,
  assertTestTerminalRejectsSuppliedMetadata,
  parseFinishReport,
  readVerifyRunEvents,
  testAppendScenario,
  verifyFinishOptions,
} from "@testing/harnesses/verify/harness";

describe("test evidence validation", () => {
  it("rejects invalid test scope payloads before append", async () => {
    await assertInvalidTestScopeRejectedBeforeAppend();
  });

  it("rejects invalid test finding payloads before append", async () => {
    await assertInvalidTestFindingRejectedBeforeAppend();
  });

  it("rejects an agentic terminal disposition, sealing only with a runner-mapped status", async () => {
    await assertTestTerminalRejectsAgenticDisposition();
  });

  it.each([JOURNAL_RUN_STATE_STATUS.APPROVED, JOURNAL_RUN_STATE_STATUS.REJECTED])(
    "refuses to seal a test run with the agentic disposition %s, and appends nothing",
    async (terminalStatus) => {
      const { scenario, fs, deps, runToken } = await testAppendScenario();
      const before = await readVerifyRunEvents(scenario, runToken, fs);

      const finished = await verifyFinishCommand(
        verifyFinishOptions(scenario, { run: runToken, terminalStatus }),
        deps,
      );

      expect(finished.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(finished.output.startsWith(VERIFY_CLI_ERROR.TERMINAL_STATUS_CONFLICT)).toBe(true);
      expect(await readVerifyRunEvents(scenario, runToken, fs)).toEqual(before);
    },
  );

  it.each([JOURNAL_RUN_STATE_STATUS.PASSED, JOURNAL_RUN_STATE_STATUS.FAILED, JOURNAL_RUN_STATE_STATUS.INTERRUPTED])(
    "seals a test run with the runner-mapped status %s",
    async (terminalStatus) => {
      const { scenario, deps, runToken } = await testAppendScenario();

      const finished = await verifyFinishCommand(
        verifyFinishOptions(scenario, { run: runToken, terminalStatus }),
        deps,
      );

      expect(finished.exitCode, finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(parseFinishReport(finished.output).terminalStatus).toBe(terminalStatus);
    },
  );

  it("rejects supplied terminal metadata, since a deterministic run produces none", async () => {
    await assertTestTerminalRejectsSuppliedMetadata();
  });

  it("rejects a passed terminal when findings exist, since a passing run produces none", async () => {
    await assertTestTerminalRejectsPassedWithFindings();
  });

  it("names the missing required field when it rejects a test scope payload", () => {
    assertProperty(
      JOURNAL_REPORTER_TEST_GENERATOR.scopeUnitMissingRequiredField(),
      (scenario) => {
        const result = evidenceValidatorFor(VERIFY_VERIFICATION_TYPE.TEST, VERIFY_EVIDENCE_KIND.SCOPE)?.({
          payload: scenario.payload,
          events: [],
          selector: { scopeType: VERIFY_SCOPE_TYPE.CHANGESET, scopeIdentity: sampleScopeIdentity() },
        });
        expect(result?.ok).toBe(false);
        expect(result?.ok === false ? result.reason : "").toContain(scenario.missingField);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("names the missing required field when it rejects a test finding payload", () => {
    assertProperty(
      JOURNAL_REPORTER_TEST_GENERATOR.findingMissingRequiredField(),
      (scenario) => {
        const result = evidenceValidatorFor(VERIFY_VERIFICATION_TYPE.TEST, VERIFY_EVIDENCE_KIND.FINDING)?.({
          payload: scenario.payload,
          events: [],
          selector: { scopeType: VERIFY_SCOPE_TYPE.CHANGESET, scopeIdentity: sampleScopeIdentity() },
        });
        expect(result?.ok).toBe(false);
        expect(result?.ok === false ? result.reason : "").toContain(scenario.missingField);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("names the unmet structural requirement when a test scope payload is not a JSON object", () => {
    const result = evidenceValidatorFor(VERIFY_VERIFICATION_TYPE.TEST, VERIFY_EVIDENCE_KIND.SCOPE)?.({
      payload: sampleScopeIdentity(),
      events: [],
      selector: { scopeType: VERIFY_SCOPE_TYPE.CHANGESET, scopeIdentity: sampleScopeIdentity() },
    });
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  });

  it("names the unmet structural requirement when a test finding payload is not a JSON object", () => {
    const result = evidenceValidatorFor(VERIFY_VERIFICATION_TYPE.TEST, VERIFY_EVIDENCE_KIND.FINDING)?.({
      payload: sampleScopeIdentity(),
      events: [],
      selector: { scopeType: VERIFY_SCOPE_TYPE.CHANGESET, scopeIdentity: sampleScopeIdentity() },
    });
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT);
  });
});

function sampleScopeIdentity(): string {
  return sampleVerifyTestValue(STATE_STORE_TEST_GENERATOR.scopeToken());
}
