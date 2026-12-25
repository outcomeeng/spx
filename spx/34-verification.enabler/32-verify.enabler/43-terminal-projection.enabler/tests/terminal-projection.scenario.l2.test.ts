import { describe, expect, it } from "vitest";

import {
  VERIFY_CLI_EXIT_CODE,
  verifyFinishCommand,
  verifyRenderCommand,
  type VerifyRenderReport,
  type VerifyStatusReport,
} from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { type FindingWithKey, sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { withInMemoryPayloadDirectoryRepository } from "@testing/harnesses/verify/in-memory-payload-directory";
import { isDirectory, withPayloadDirectoryRepository } from "@testing/harnesses/verify/payload-directory";
import { branchKeyOf, payloadDirectoryOf, type PayloadRunLifecycle } from "@testing/harnesses/verify/payload-run";

/** What `status` and `render` report of one finished run, without the run token, branch key, times and paths that differ per repository. */
function terminalReadingOf(status: VerifyStatusReport, render: VerifyRenderReport) {
  const { runToken: _statusToken, branchSlug: _statusKey, ...statusFields } = status;
  const { runToken: _renderToken, branchSlug: _renderKey, events, ...renderFields } = render;
  return { status: statusFields, render: { ...renderFields, eventTypes: events.map((event) => event.type) } };
}

type TerminalReading = ReturnType<typeof terminalReadingOf>;

/**
 * Start a review run, record a scope unit and `findings`, finish it rejected, and read it back through
 * `status` and `render`; returns the readings and the run's payload directory.
 */
async function finishAndRead(
  lifecycle: PayloadRunLifecycle,
  findings: readonly FindingWithKey[],
): Promise<{ readonly reading: TerminalReading; readonly payloadDirectory: string }> {
  const run = await lifecycle.startRun();
  expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  const scoped = await lifecycle.addScopeUnit(run);
  expect(scoped.exitCode, scoped.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  for (const entry of findings) {
    const found = await lifecycle.addFinding(run, entry);
    expect(found.exitCode, found.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  }
  const finished = await verifyFinishCommand(
    { ...run.selectors, terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED },
    lifecycle.deps(),
  );
  expect(finished.exitCode, finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  const status = await lifecycle.status(run);
  const rendered = await verifyRenderCommand(run.selectors, lifecycle.deps());
  expect(status.exitCode, status.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  expect(rendered.exitCode, rendered.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  const statusReport = JSON.parse(status.output) as VerifyStatusReport;
  const renderReport = JSON.parse(rendered.output) as VerifyRenderReport;
  expect(statusReport.branchSlug).toBe(branchKeyOf(run));
  expect(renderReport.branchSlug).toBe(branchKeyOf(run));
  return {
    reading: terminalReadingOf(statusReport, renderReport),
    payloadDirectory: payloadDirectoryOf(run),
  };
}

describe("Scenario: terminal projection at the real boundary", () => {
  it("reports the same terminal status, finding counts and rendered projection in memory and in a real repository, and removes the sealed run's payload directory from the real file system", async () => {
    const findings = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewFindingBatch());

    const inMemory = await withInMemoryPayloadDirectoryRepository(async (payloads) =>
      (await finishAndRead(payloads, findings)).reading
    );
    const real = await withPayloadDirectoryRepository(async (payloads) => {
      const { reading, payloadDirectory } = await finishAndRead(payloads, findings);
      return { reading, payloadDirectoryRemains: await isDirectory(payloadDirectory) };
    });

    expect(real.reading).toEqual(inMemory);
    expect(real.reading.status.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.REJECTED);
    expect(real.reading.status.findingCount).toBe(findings.length);
    expect(real.payloadDirectoryRemains).toBe(false);
  });
});
