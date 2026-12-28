import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE, verifyRenderCommand } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { REVIEW_FINDING_OUTCOME } from "@/domains/verify/review-payload";
import { REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { sampleVerifyTestValue } from "@testing/generators/verify/verify";
import {
  appendFindingBatch,
  finishRun,
  parseRenderReport,
  readVerifyRunEvents,
  reviewAppendScenario,
  verifyRenderOptions,
} from "@testing/harnesses/verify/harness";

describe("verify render scenario", () => {
  it("renders the sealed run's journal projection with the authoritative finding count and appends no event", async () => {
    const { scenario, fs, deps, runToken } = await reviewAppendScenario();
    const findings = await appendFindingBatch(scenario, deps, runToken);
    const terminalStatus = JOURNAL_RUN_STATE_STATUS.REJECTED;
    await finishRun(scenario, deps, runToken, terminalStatus);
    const eventsBeforeRender = await readVerifyRunEvents(scenario, runToken, fs);

    const rendered = await verifyRenderCommand(verifyRenderOptions(scenario, runToken), deps);

    expect(rendered.exitCode, rendered.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const report = parseRenderReport(rendered.output);
    expect(report.runToken).toBe(runToken);
    expect(report.sealed).toBe(true);
    expect(report.terminalStatus).toBe(terminalStatus);
    expect(report.findingCount).toBe(findings.length);
    expect(report.events).toHaveLength(eventsBeforeRender.length);
    expect(await readVerifyRunEvents(scenario, runToken, fs)).toHaveLength(eventsBeforeRender.length);
  });

  it("counts and lists the findings that block apart from the older ones, and appends no event", async () => {
    const { scenario, fs, deps, runToken } = await reviewAppendScenario();
    const batch = await appendFindingBatch(
      scenario,
      deps,
      runToken,
      sampleVerifyTestValue(REVIEW_TEST_GENERATOR.mixedFindingBatch()),
    );
    await finishRun(scenario, deps, runToken, JOURNAL_RUN_STATE_STATUS.REJECTED);
    const eventsBeforeRender = await readVerifyRunEvents(scenario, runToken, fs);

    const rendered = await verifyRenderCommand(verifyRenderOptions(scenario, runToken), deps);

    expect(rendered.exitCode, rendered.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const report = parseRenderReport(rendered.output);
    const recordedAs = (outcome: string) =>
      batch.map(({ finding }) => finding).filter(({ finding }) => finding.outcome === outcome);
    const blocks = recordedAs(REVIEW_FINDING_OUTCOME.BLOCKS);
    const older = recordedAs(REVIEW_FINDING_OUTCOME.OLDER);
    expect(report.findingCounts).toEqual({ blocks: blocks.length, older: older.length, total: batch.length });
    expect(
      Object.fromEntries(
        Object.entries(report.findings).map(([group, listed]) => [group, listed.map(({ payload }) => payload)]),
      ),
    ).toEqual({ blocks, older });
    expect(await readVerifyRunEvents(scenario, runToken, fs)).toHaveLength(eventsBeforeRender.length);
  });
});
