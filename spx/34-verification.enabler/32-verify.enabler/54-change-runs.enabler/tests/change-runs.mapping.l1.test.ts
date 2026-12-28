import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_DRIVE_MODE, VERIFY_SCOPE_TYPE, VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { VERIFY_CHANGESET_EVIDENCE_TYPES } from "@testing/generators/verify/verify";
import {
  parseChangeRunsReport,
  type StartedChangeRun,
  withInMemoryChangeRunsRepository,
} from "@testing/harnesses/verify/change-runs";

/** The counts a run of `verificationType` that recorded no finding lists. */
function noFindingCounts(verificationType: string): Readonly<Record<string, number>> {
  return verificationType === VERIFY_VERIFICATION_TYPE.REVIEW
    ? { blocks: 0, older: 0, total: 0 }
    : { blocking: 0, debt: 0, filed: 0, stale: 0, total: 0 };
}

describe("Change runs listing mapping", () => {
  it("maps every verification type, scope type, and drive mode a run starts with, open or finished, to a listed run carrying its selectors, drive mode, sealed state, terminal status, and per-disposition finding counts", async () => {
    const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
    const terminalCases = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.leastTerminalCases(scenario.change));
    await withInMemoryChangeRunsRepository(scenario, async (repository) => {
      await repository.checkoutNewBranch(scenario.firstBranch);
      const started: { readonly run: StartedChangeRun; readonly terminalStatus?: string }[] = [];
      for (const verificationType of Object.values(VERIFY_VERIFICATION_TYPE)) {
        for (const scopeType of Object.values(VERIFY_SCOPE_TYPE)) {
          for (const driveMode of Object.values(VERIFY_DRIVE_MODE)) {
            const request = { verificationType, scopeType, driveMode, change: scenario.change };
            started.push({ run: await repository.startRun(request) });
            const sealing = VERIFY_CHANGESET_EVIDENCE_TYPES.find((candidate) => candidate === verificationType);
            if (sealing === undefined) continue;
            const finished = await repository.startRun(request);
            const terminalCase = terminalCases[sealing];
            await repository.finish(finished, terminalCase);
            started.push({ run: finished, terminalStatus: terminalCase.terminalStatus });
          }
        }
      }

      const listed = await repository.listChangeRuns(scenario.change);

      expect(listed.exitCode, listed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      const report = parseChangeRunsReport(listed.output);
      expect(Object.values(report.runs).flat()).toHaveLength(started.length);
      for (const { run, terminalStatus } of started) {
        const entry = report.runs[run.verificationType].find((listedRun) => listedRun.runToken === run.runToken);
        expect(entry).toEqual(expect.objectContaining({
          runToken: run.runToken,
          verificationType: run.verificationType,
          scopeType: run.scopeType,
          scope: run.scope,
          driveMode: run.driveMode,
          sealed: terminalStatus !== undefined,
        }));
        expect(entry?.terminalStatus).toBe(terminalStatus);
        expect(entry?.headCommit).toBe(
          run.scopeType === VERIFY_SCOPE_TYPE.CHANGESET ? repository.headCommit : undefined,
        );
        expect(entry?.findingCounts).toEqual(noFindingCounts(run.verificationType));
      }
    });
  });
});
