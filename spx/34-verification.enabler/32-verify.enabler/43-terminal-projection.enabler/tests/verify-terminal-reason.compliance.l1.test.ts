import { describe, expect, it } from "vitest";

import {
  VERIFY_CLI_ERROR,
  VERIFY_CLI_EXIT_CODE,
  verifyAppendScopeCommand,
  verifyFinishCommand,
} from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { VERIFY_REJECTION_TEXT } from "@/domains/verify/rejection-report";
import {
  REVIEW_FINDING_DISPOSITION,
  REVIEW_TERMINAL_STATUSES,
  TERMINAL_REQUIREMENT,
  terminalMetadataValidatorFor,
  type TerminalValidationInput,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import type { JournalEvent, JsonValue } from "@/lib/agent-run-journal";
import { AUDIT_FIXTURE } from "@testing/fixtures/verify/audit";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { arbitraryTerminalEscapingCase } from "@testing/generators/terminal-text/terminal-text";
import { arbitraryFileAuditScopeScenario } from "@testing/generators/verify/audit";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { readVerificationFixture, withVerificationFixtureRun } from "@testing/harnesses/verify/audit-fixtures";
import {
  readVerifyRunEvents,
  reviewAppendScenario,
  verifyAppendOptions,
  verifyFinishOptions,
} from "@testing/harnesses/verify/harness";

/** Project one terminal-completion validation, so a case reads the refusal class and its reason. */
function validateTerminal(
  verificationType: string,
  terminalStatus: string,
  metadata: JsonValue | undefined,
  events: readonly JournalEvent[],
) {
  return terminalMetadataValidatorFor(verificationType)?.({
    terminalStatus,
    metadata,
    events,
    selector: {
      scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
      scopeIdentity: sampleVerifyTestValue(STATE_STORE_TEST_GENERATOR.scopeToken()),
    },
  });
}

describe("verify terminal rejection reasons", () => {
  it("reports evidence and metadata refusals through finish without sealing or appending", async () => {
    await withVerificationFixtureRun(async (env) => {
      expect((await env.appendScope(AUDIT_FIXTURE.ROOT)).exitCode).toBe(0);
      const before = await env.events();
      const evidence = await env.finish({ terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED });
      expect(evidence.exitCode).not.toBe(0);
      expect(evidence.output).toContain(TERMINAL_REQUIREMENT.STATUS_MATCHES_EVIDENCE);
      expect(await env.events()).toEqual(before);
      const metadata = await env.finish({
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        terminalMetadata: AUDIT_FIXTURE.TERMINAL_METADATA,
      });
      expect(metadata.exitCode).not.toBe(0);
      expect(metadata.output).toContain(TERMINAL_REQUIREMENT.NO_METADATA_ACCEPTED);
      expect(await env.events()).toEqual(before);
      expect((await env.appendScope(AUDIT_FIXTURE.CHILD)).exitCode).toBe(0);
      expect((await env.events()).length).toBeGreaterThan(before.length);
    });
  });
  it("identifies the violated terminal requirement in complete file-backed input", async () => {
    const result = terminalMetadataValidatorFor(VERIFY_VERIFICATION_TYPE.AUDIT)?.(
      await readVerificationFixture<TerminalValidationInput>(AUDIT_FIXTURE.TERMINAL_METADATA),
    );
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(TERMINAL_REQUIREMENT.NO_METADATA_ACCEPTED);
  });
  it("names the no-metadata requirement when a deterministic type is handed terminal metadata", () => {
    const metadata = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewApprovedTerminalMetadata());
    const result = validateTerminal(
      VERIFY_VERIFICATION_TYPE.TEST,
      JOURNAL_RUN_STATE_STATUS.PASSED,
      metadata as unknown as JsonValue,
      [],
    );
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(TERMINAL_REQUIREMENT.NO_METADATA_ACCEPTED);
  });

  it("names the type-vocabulary requirement when a status outside the type's vocabulary seals a run", () => {
    const result = validateTerminal(
      VERIFY_VERIFICATION_TYPE.TEST,
      JOURNAL_RUN_STATE_STATUS.APPROVED,
      undefined,
      [],
    );
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(TERMINAL_REQUIREMENT.STATUS_IN_TYPE_VOCABULARY);
  });

  it("names the no-findings requirement when a run sealing as passed recorded findings", () => {
    const scenario = sampleVerifyTestValue(arbitraryFileAuditScopeScenario());
    const result = validateTerminal(
      VERIFY_VERIFICATION_TYPE.TEST,
      JOURNAL_RUN_STATE_STATUS.PASSED,
      undefined,
      scenario.defectFindingEvents,
    );
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(TERMINAL_REQUIREMENT.PASSED_HAS_NO_FINDINGS);
  });

  it("names the type-vocabulary requirement when a review run seals with a runner-mapped status", () => {
    const result = validateTerminal(
      VERIFY_VERIFICATION_TYPE.REVIEW,
      JOURNAL_RUN_STATE_STATUS.PASSED,
      undefined,
      [],
    );
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(TERMINAL_REQUIREMENT.STATUS_IN_TYPE_VOCABULARY);
  });

  it("names the evidence-agreement requirement when an audit status contradicts its recorded evidence", () => {
    const scenario = sampleVerifyTestValue(arbitraryFileAuditScopeScenario());
    const result = validateTerminal(
      VERIFY_VERIFICATION_TYPE.AUDIT,
      JOURNAL_RUN_STATE_STATUS.APPROVED,
      undefined,
      scenario.defectFindingEvents,
    );
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(TERMINAL_REQUIREMENT.STATUS_MATCHES_EVIDENCE);
  });

  it("names the no-metadata requirement when an audit run is handed terminal metadata", () => {
    const metadata = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewApprovedTerminalMetadata());
    const result = validateTerminal(
      VERIFY_VERIFICATION_TYPE.AUDIT,
      JOURNAL_RUN_STATE_STATUS.APPROVED,
      metadata as unknown as JsonValue,
      [],
    );
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(TERMINAL_REQUIREMENT.NO_METADATA_ACCEPTED);
  });

  it("names the metadata-agreement requirement when review metadata contradicts the run's evidence", () => {
    const scenario = sampleVerifyTestValue(arbitraryFileAuditScopeScenario());
    const metadata = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewApprovedTerminalMetadata());
    const result = validateTerminal(
      VERIFY_VERIFICATION_TYPE.REVIEW,
      JOURNAL_RUN_STATE_STATUS.APPROVED,
      metadata as unknown as JsonValue,
      scenario.defectFindingEvents,
    );
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(TERMINAL_REQUIREMENT.METADATA_MATCHES_EVIDENCE);
  });
  it("names the path whose finding the run lacks, and no status requirement, when no recorded finding names a finding-covered review unit", async () => {
    const { scenario, fs, deps, runToken } = await reviewAppendScenario();
    const coverage = sampleVerifyTestValue(
      VERIFY_TEST_GENERATOR.findingCoverageScenario(REVIEW_FINDING_DISPOSITION.BLOCKING),
    );
    const appended = await verifyAppendScopeCommand(
      verifyAppendOptions(scenario, {
        run: runToken,
        payload: JSON.stringify(coverage.unit),
        idempotencyKey: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey()),
      }),
      deps,
    );
    expect(appended.exitCode, appended.output).toBe(0);
    const events = await readVerifyRunEvents(scenario, runToken, fs);

    for (const terminalStatus of REVIEW_TERMINAL_STATUSES) {
      const result = validateTerminal(VERIFY_VERIFICATION_TYPE.REVIEW, terminalStatus, undefined, events);
      expect(result?.ok, terminalStatus).toBe(false);
      const reason = result?.ok === false ? result.reason : "";
      expect(reason).toContain(coverage.unit.path);
      expect(reason).not.toContain(TERMINAL_REQUIREMENT.STATUS_MATCHES_EVIDENCE);
      expect(reason).not.toContain(TERMINAL_REQUIREMENT.STATUS_IN_TYPE_VOCABULARY);
    }
  });

  it("prints the missing finding's path escaped, under the missing-evidence headline and its retry note", async () => {
    const { scenario, fs, deps, runToken } = await reviewAppendScenario();
    const path = sampleGeneratedValue(arbitraryTerminalEscapingCase());
    const { unit } = sampleVerifyTestValue(
      VERIFY_TEST_GENERATOR.findingCoverageScenario(REVIEW_FINDING_DISPOSITION.BLOCKING),
    );
    const appended = await verifyAppendScopeCommand(
      verifyAppendOptions(scenario, {
        run: runToken,
        payload: JSON.stringify({ ...unit, path: path.input }),
        idempotencyKey: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey()),
      }),
      deps,
    );
    expect(appended.exitCode, appended.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const before = await readVerifyRunEvents(scenario, runToken, fs);

    const refused = await verifyFinishCommand(
      verifyFinishOptions(scenario, { run: runToken, terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED }),
      deps,
    );

    expect(refused.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(refused.output.startsWith(VERIFY_CLI_ERROR.TERMINAL_EVIDENCE_MISSING), refused.output).toBe(true);
    expect(refused.output).toContain(VERIFY_REJECTION_TEXT.FINISH_EVIDENCE_NOTE);
    expect(refused.output).toContain(path.escaped);
    expect(refused.output).not.toContain(path.input);
    expect(await readVerifyRunEvents(scenario, runToken, fs)).toEqual(before);
  });

  it("reports the type vocabulary refusal through finish without changing the journal", async () => {
    await withVerificationFixtureRun(async (env) => {
      const before = await env.events();
      const rejected = await env.finish({ terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED });
      expect(rejected.exitCode).not.toBe(0);
      expect(rejected.output).toContain(TERMINAL_REQUIREMENT.STATUS_IN_TYPE_VOCABULARY);
      expect(await env.events()).toEqual(before);
      expect((await env.finish({ terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED })).exitCode).toBe(0);
    }, VERIFY_VERIFICATION_TYPE.TEST);
  });
});
