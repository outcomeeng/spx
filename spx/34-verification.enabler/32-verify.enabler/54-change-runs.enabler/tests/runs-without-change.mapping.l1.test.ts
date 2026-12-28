import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  VERIFY_DRIVE_MODE,
  VERIFY_FINDING_DISPOSITION,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { parseRunsWithoutChangeReport, withInMemoryChangeRunsRepository } from "@testing/harnesses/verify/change-runs";

describe("Runs without a Change listing mapping", () => {
  it("run-without-change-fields: maps each case to exactly the fields it lists, with the branch scope and the commit the run recorded, whatever the checkout of the listing stands on", async () => {
    const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
    const { files, revision } = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.runComparison());
    const { defects, filedOrStale } = sampleVerifyTestValue(
      VERIFY_TEST_GENERATOR.mixedDispositionReviewFindingBatches(),
    );
    await withInMemoryChangeRunsRepository(scenario, async (repository) => {
      // Every run starts on a later commit than its changeset scope ends at, and the listing runs on a later
      // one still and on another branch, so each recorded value differs from what the checkout would supply.
      const startCommit = await repository.commitFiles(files);
      const cases = [
        {
          name: "changeset",
          branch: scenario.firstBranch,
          verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
          scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
          driveMode: VERIFY_DRIVE_MODE.SPX,
          findings: [...defects, ...filedOrStale],
          terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
          sidecar: true,
          headCommit: repository.headCommit,
        },
        {
          name: "file",
          branch: scenario.secondBranch,
          verificationType: VERIFY_VERIFICATION_TYPE.TEST,
          scopeType: VERIFY_SCOPE_TYPE.FILE,
          driveMode: VERIFY_DRIVE_MODE.CALLER,
          findings: [],
          terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
          sidecar: true,
          headCommit: startCommit,
        },
        {
          name: "no-sidecar",
          branch: scenario.worktreeBranch,
          verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
          scopeType: VERIFY_SCOPE_TYPE.FILE,
          driveMode: VERIFY_DRIVE_MODE.CALLER,
          findings: filedOrStale,
          terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
          sidecar: false,
          headCommit: startCommit,
        },
        {
          name: "no-commit",
          verificationType: VERIFY_VERIFICATION_TYPE.AUDIT,
          scopeType: VERIFY_SCOPE_TYPE.FILE,
          driveMode: VERIFY_DRIVE_MODE.CALLER,
          findings: [],
          terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
          sidecar: true,
        },
        {
          name: "not-sealed",
          branch: scenario.renamedBranch,
          verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
          scopeType: VERIFY_SCOPE_TYPE.FILE,
          driveMode: VERIFY_DRIVE_MODE.SPX,
          findings: defects,
          sidecar: true,
          headCommit: startCommit,
        },
      ];
      const expected = [];
      for (const { name, branch, findings, terminalStatus, sidecar, headCommit, ...request } of cases) {
        if (branch !== undefined) await repository.checkoutNewBranch(branch);
        const run = await repository.startRun({ ...request, outsideGit: headCommit === undefined });
        await repository.appendFindings(run, findings);
        if (terminalStatus !== undefined) await repository.finish(run, terminalStatus);
        if (!sidecar) await repository.removeRecordedInput(run);
        expected.push({
          name,
          entry: {
            runToken: run.runToken,
            branchSlug: run.branchSlug,
            verificationType: request.verificationType,
            driveMode: request.driveMode,
            sealed: terminalStatus !== undefined,
            findingCount: findings.length,
            findingCounts: {
              total: findings.length,
              ...Object.fromEntries(
                Object.values(VERIFY_FINDING_DISPOSITION).map((disposition) => [
                  disposition,
                  findings.filter((entry) =>
                    VERIFY_FINDING_DISPOSITION[entry.finding.finding.disposition] === disposition
                  ).length,
                ]),
              ),
            },
            ...(terminalStatus === undefined ? {} : { terminalStatus }),
            ...(sidecar ? { scopeType: run.scopeType, scope: run.scope } : {}),
            ...(headCommit === undefined ? {} : { headCommit }),
          },
        });
      }
      expect(new Set(expected.map(({ entry }) => entry.branchSlug)).size).toBe(cases.length);
      await repository.checkoutNewBranch(scenario.worktreeDirectory);
      const listingCommit = await repository.commitFiles([revision]);
      expect(new Set([repository.headCommit, startCommit, listingCommit]).size).toBe(3);

      const listed = await repository.listRunsWithoutChange();

      expect(listed.exitCode, listed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      const { runs } = parseRunsWithoutChangeReport(listed.output);
      expect(Object.values(runs).flat()).toHaveLength(cases.length);
      for (const { name, entry } of expected) {
        expect(runs[entry.verificationType].find((run) => run.runToken === entry.runToken), name).toStrictEqual(entry);
      }
    });
  });
});
