import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE, verifyAppendScopeCommand } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { REVIEW_TERMINAL_STATE } from "@/domains/verify/review-payload";
import {
  VERIFY_APPEND_EVENT_FIELD,
  VERIFY_APPEND_EVENT_TYPE,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
  type VerifyAppendEventType,
} from "@/domains/verify/verify";
import type { JournalEvent } from "@/lib/agent-run-journal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { withInMemoryChangeRunsRepository } from "@testing/harnesses/verify/change-runs";
import {
  appendFindingBatch,
  appendJudgment,
  finishWithEnvelope,
  readRunReports,
  reviewAppendScenario,
  verifyAppendOptions,
} from "@testing/harnesses/verify/harness";

/** The payloads of one evidence kind a projection's journal holds, in append order. */
function payloadsOf(events: readonly JournalEvent[], eventType: VerifyAppendEventType): readonly unknown[] {
  return events
    .filter((event) => event.type === eventType)
    .map((event) => (event.data as Readonly<Record<string, unknown>>)[VERIFY_APPEND_EVENT_FIELD.PAYLOAD]);
}

describe("review finding projection", () => {
  it("maps a finding of each course into the rendered projection with every field and piece as it was given", async () => {
    const { scenario, deps, runToken } = await reviewAppendScenario();
    const batch = await appendFindingBatch(
      scenario,
      deps,
      runToken,
      sampleVerifyTestValue(REVIEW_TEST_GENERATOR.findingBatchOfEachCourse()),
    );

    const { render } = await readRunReports(scenario, deps, runToken);

    const findings = batch.map(({ finding }) => finding);
    expect(render.findingCount).toBe(findings.length);
    expect(payloadsOf(render.events, VERIFY_APPEND_EVENT_TYPE.FINDING)).toEqual(findings);
  });

  it("maps pieces of every form, wording of the record included, in a run whose judgment names its Change", async () => {
    const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
    const recorded = sampleVerifyTestValue(REVIEW_TEST_GENERATOR.findingCaseOfEveryForm());
    await withInMemoryChangeRunsRepository(scenario, async (repository) => {
      const run = await repository.startRun({
        verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
        scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
        change: scenario.change,
      });
      await repository.appendFindings(run, [{
        ...recorded,
        idempotencyKey: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey()),
      }]);

      const render = await repository.render(run);

      expect(payloadsOf(render.events, VERIFY_APPEND_EVENT_TYPE.FINDING)).toEqual([recorded.finding]);
      expect(payloadsOf(render.events, VERIFY_APPEND_EVENT_TYPE.SCOPE)).toEqual([{
        findings: [recorded.judged],
        change: { reference: scenario.change, bodySha256: expect.stringMatching(/^[0-9a-f]{64}$/) },
      }]);
    });
  });
});

describe("review judgment and withdrawal projection", () => {
  it("maps the reason why the judgment names no Change into the rendered projection", async () => {
    const { scenario, deps, runToken } = await reviewAppendScenario();
    const { judged } = sampleVerifyTestValue(REVIEW_TEST_GENERATOR.findingCase());
    const judgment = sampleVerifyTestValue(REVIEW_TEST_GENERATOR.judgment([judged]));
    const appended = await verifyAppendScopeCommand(
      verifyAppendOptions(scenario, {
        run: runToken,
        payload: JSON.stringify(judgment),
        idempotencyKey: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey()),
      }),
      deps,
    );
    expect(appended.exitCode, appended.output).toBe(VERIFY_CLI_EXIT_CODE.OK);

    const { render } = await readRunReports(scenario, deps, runToken);

    expect(payloadsOf(render.events, VERIFY_APPEND_EVENT_TYPE.SCOPE)).toEqual([judgment]);
  });

  it("maps the judges in order and each withdrawn finding with its reason and session into status and render", async () => {
    const { scenario, deps, runToken } = await reviewAppendScenario();
    const batch = sampleVerifyTestValue(
      REVIEW_TEST_GENERATOR.olderFindingBatch().filter((entries) => entries.length > 1),
    );
    await appendJudgment(scenario, deps, runToken, batch.map(({ judged }) => judged));
    const withdrawn = batch.map(({ judged }, index) => ({
      finding: judged,
      reason: `${judged.summary}-reason`,
      session: `${judged.body}-${index.toString()}`,
    }));
    const metadata = sampleVerifyTestValue(
      REVIEW_TEST_GENERATOR.terminalMetadata({ state: REVIEW_TERMINAL_STATE.APPROVED, withdrawn }),
    );

    const finished = await finishWithEnvelope(
      scenario,
      deps,
      runToken,
      JOURNAL_RUN_STATE_STATUS.APPROVED,
      metadata,
    );

    expect(finished.exitCode, finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const { status, render } = await readRunReports(scenario, deps, runToken);
    for (const report of [status, render]) {
      expect(report.terminalMetadata).toMatchObject({ judges: metadata.judges, withdrawn });
      expect(report.findingCount).toBe(0);
    }
  });
});
