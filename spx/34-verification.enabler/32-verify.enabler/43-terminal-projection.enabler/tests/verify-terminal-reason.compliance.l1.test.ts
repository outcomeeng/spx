import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE, type VerifyCliDeps, verifyFinishCommand } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { EARLIER_REVIEW_LABEL, REVIEW_PAYLOAD_FIELD, REVIEW_TERMINAL_STATE } from "@/domains/verify/review-payload";
import {
  TERMINAL_REQUIREMENT,
  terminalMetadataValidatorFor,
  type TerminalValidationInput,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import type { JournalEvent, JsonValue } from "@/lib/agent-run-journal";
import { AUDIT_FIXTURE } from "@testing/fixtures/verify/audit";
import { STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { arbitraryFileAuditScopeScenario } from "@testing/generators/verify/audit";
import { asJsonPayload } from "@testing/generators/verify/nested-payload";
import { REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { sampleVerifyTestValue } from "@testing/generators/verify/verify";
import { readVerificationFixture, withVerificationFixtureRun } from "@testing/harnesses/verify/audit-fixtures";
import {
  appendFindingBatch,
  appendJudgment,
  readVerifyRunEvents,
  recordRawFindings,
  reviewAppendScenario,
  reviewMetadataFor,
  verifyFinishOptions,
  type VerifyRunContextScenario,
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

interface ReviewRefusal {
  readonly terminalStatus: string;
  readonly metadata?: unknown;
  readonly reason: string;
}

const { APPROVED, REJECTED } = JOURNAL_RUN_STATE_STATUS;

/** Each requirement a review sets on its completion, with a run that meets every other one. */
const reviewRefusals: Readonly<
  Record<string, (scenario: VerifyRunContextScenario, deps: VerifyCliDeps, runToken: string) => Promise<ReviewRefusal>>
> = {
  "it holds a finding in the earlier form": async (scenario, deps, runToken) => {
    await appendJudgment(scenario, deps, runToken, []);
    const [earlier] = sampleVerifyTestValue(REVIEW_TEST_GENERATOR.earlierFindings([EARLIER_REVIEW_LABEL.DEBT]));
    await recordRawFindings(scenario, deps, runToken, [earlier]);
    return {
      terminalStatus: APPROVED,
      metadata: reviewMetadataFor(APPROVED),
      reason: TERMINAL_REQUIREMENT.REVIEW_NO_EARLIER_FORM,
    };
  },
  "it holds no judgment": async () => ({
    terminalStatus: APPROVED,
    metadata: reviewMetadataFor(APPROVED),
    reason: TERMINAL_REQUIREMENT.REVIEW_HOLDS_JUDGMENT,
  }),
  "it recorded a finding its judgment does not hold": async (scenario, deps, runToken) => {
    await appendJudgment(scenario, deps, runToken, []);
    const { finding } = sampleVerifyTestValue(REVIEW_TEST_GENERATOR.findingCase());
    await recordRawFindings(scenario, deps, runToken, [asJsonPayload(finding)]);
    return {
      terminalStatus: APPROVED,
      metadata: reviewMetadataFor(APPROVED, [finding]),
      reason: TERMINAL_REQUIREMENT.REVIEW_RECORDED_STANDS_IN_JUDGMENT,
    };
  },
  "it is finished without terminal metadata": async (scenario, deps, runToken) => {
    await appendJudgment(scenario, deps, runToken, []);
    return { terminalStatus: APPROVED, reason: TERMINAL_REQUIREMENT.REVIEW_METADATA_SUPPLIED };
  },
  "its metadata names no judge": async (scenario, deps, runToken) => {
    await appendJudgment(scenario, deps, runToken, []);
    return {
      terminalStatus: APPROVED,
      metadata: { ...reviewMetadataFor(APPROVED), judges: [] },
      reason: JSON.stringify(REVIEW_PAYLOAD_FIELD.JUDGES),
    };
  },
  "it withdraws a finding its judgment does not hold": async (scenario, deps, runToken) => {
    await appendJudgment(scenario, deps, runToken, []);
    const { judged } = sampleVerifyTestValue(REVIEW_TEST_GENERATOR.findingCase());
    const withdrawn = [sampleVerifyTestValue(REVIEW_TEST_GENERATOR.withdrawal(judged))];
    return {
      terminalStatus: APPROVED,
      metadata: sampleVerifyTestValue(
        REVIEW_TEST_GENERATOR.terminalMetadata({ state: REVIEW_TERMINAL_STATE.APPROVED, withdrawn }),
      ),
      reason: TERMINAL_REQUIREMENT.REVIEW_WITHDRAWN_STANDS_IN_JUDGMENT,
    };
  },
  "a finding of the judgment has no answer": async (scenario, deps, runToken) => {
    const { judged } = sampleVerifyTestValue(REVIEW_TEST_GENERATOR.findingCase());
    await appendJudgment(scenario, deps, runToken, [judged]);
    return {
      terminalStatus: APPROVED,
      metadata: reviewMetadataFor(APPROVED),
      reason: TERMINAL_REQUIREMENT.REVIEW_FINDING_ANSWERED,
    };
  },
  "a finding of the judgment has two answers": async (scenario, deps, runToken) => {
    const recorded = await appendFindingBatch(scenario, deps, runToken);
    const withdrawn = [sampleVerifyTestValue(REVIEW_TEST_GENERATOR.withdrawal(recorded[0].judged))];
    return {
      terminalStatus: REJECTED,
      metadata: sampleVerifyTestValue(
        REVIEW_TEST_GENERATOR.terminalMetadata({
          state: REVIEW_TERMINAL_STATE.CHANGES_REQUESTED,
          findings: recorded.map(({ finding }) => finding),
          withdrawn,
        }),
      ),
      reason: TERMINAL_REQUIREMENT.REVIEW_FINDING_ANSWERED_ONCE,
    };
  },
  "the session of a second look is no later judge": async (scenario, deps, runToken) => {
    await appendFindingBatch(
      scenario,
      deps,
      runToken,
      sampleVerifyTestValue(REVIEW_TEST_GENERATOR.olderFindingBatch()),
    );
    return {
      terminalStatus: APPROVED,
      metadata: reviewMetadataFor(APPROVED),
      reason: TERMINAL_REQUIREMENT.REVIEW_SESSION_IS_A_LATER_JUDGE,
    };
  },
  "the status says otherwise than its findings": async (scenario, deps, runToken) => {
    await appendJudgment(scenario, deps, runToken, []);
    return {
      terminalStatus: REJECTED,
      metadata: reviewMetadataFor(REJECTED),
      reason: TERMINAL_REQUIREMENT.STATUS_MATCHES_EVIDENCE,
    };
  },
  "the envelope state says otherwise than its findings": async (scenario, deps, runToken) => {
    await appendJudgment(scenario, deps, runToken, []);
    return {
      terminalStatus: APPROVED,
      metadata: reviewMetadataFor(REJECTED),
      reason: TERMINAL_REQUIREMENT.METADATA_MATCHES_EVIDENCE,
    };
  },
};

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
    const metadata = reviewMetadataFor(APPROVED);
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
    const metadata = reviewMetadataFor(APPROVED);
    const result = validateTerminal(
      VERIFY_VERIFICATION_TYPE.AUDIT,
      JOURNAL_RUN_STATE_STATUS.APPROVED,
      metadata as unknown as JsonValue,
      [],
    );
    expect(result?.ok).toBe(false);
    expect(result?.ok === false ? result.reason : "").toContain(TERMINAL_REQUIREMENT.NO_METADATA_ACCEPTED);
  });

  it.each(Object.keys(reviewRefusals))("names the requirement a review does not meet when %s", async (condition) => {
    const { scenario, fs, deps, runToken } = await reviewAppendScenario();
    const { terminalStatus, metadata, reason } = await reviewRefusals[condition](scenario, deps, runToken);
    const before = await readVerifyRunEvents(scenario, runToken, fs);

    const finished = await verifyFinishCommand(
      {
        ...verifyFinishOptions(scenario, { run: runToken, terminalStatus }),
        ...(metadata === undefined ? {} : { terminalMetadata: JSON.stringify(metadata) }),
      },
      deps,
    );

    expect(finished.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(finished.output).toContain(reason);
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
