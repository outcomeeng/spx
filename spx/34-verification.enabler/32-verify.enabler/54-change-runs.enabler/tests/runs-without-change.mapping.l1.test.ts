import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { VERIFY_SCOPE_TYPE, VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { parseRunsWithoutChangeReport, withInMemoryChangeRunsRepository } from "@testing/harnesses/verify/change-runs";

describe("Runs without a Change listing mapping", () => {
  it("run-without-change-fields: maps each case to exactly the fields it lists, with the branch scope and the commit the run recorded", async () => {
    const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
    const { revision } = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.runComparison());
    await withInMemoryChangeRunsRepository(scenario, async (repository) => {
      // The checkout stands on a later commit than the changeset scope ends at, so the two commits tell
      // the recorded head commit of a changeset run from the commit of its checkout.
      const checkedOutCommit = await repository.commitFiles([revision]);
      expect(checkedOutCommit).not.toBe(repository.headCommit);
      await repository.checkoutNewBranch(scenario.firstBranch);

      const cases = [
        {
          name: "changeset",
          scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
          sidecar: true,
          sealed: true,
          headCommit: repository.headCommit,
        },
        { name: "file", scopeType: VERIFY_SCOPE_TYPE.FILE, sidecar: true, sealed: true, headCommit: checkedOutCommit },
        {
          name: "no-sidecar",
          scopeType: VERIFY_SCOPE_TYPE.FILE,
          sidecar: false,
          sealed: true,
          headCommit: checkedOutCommit,
        },
        { name: "no-commit", scopeType: VERIFY_SCOPE_TYPE.FILE, sidecar: true, sealed: true, headCommit: undefined },
        {
          name: "not-sealed",
          scopeType: VERIFY_SCOPE_TYPE.FILE,
          sidecar: true,
          sealed: false,
          headCommit: checkedOutCommit,
        },
      ];
      for (const { name, scopeType, sidecar, sealed, headCommit } of cases) {
        const run = await repository.startRun({
          verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
          scopeType,
          outsideGit: headCommit === undefined,
        });
        if (sealed) await repository.finish(run, JOURNAL_RUN_STATE_STATUS.APPROVED);
        const status = await repository.status(run);
        if (!sidecar) await repository.removeRecordedInput(run);

        const listed = await repository.listRunsWithoutChange();

        expect(listed.exitCode, listed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        const entry = parseRunsWithoutChangeReport(listed.output).runs[VERIFY_VERIFICATION_TYPE.REVIEW]
          .find((candidate) => candidate.runToken === run.runToken);
        expect(entry, name).toStrictEqual({
          runToken: run.runToken,
          verificationType: run.verificationType,
          driveMode: run.driveMode,
          sealed,
          findingCount: status.findingCount,
          findingCounts: status.findingCounts,
          branchSlug: run.branchSlug,
          ...(sealed ? { terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED } : {}),
          ...(sidecar ? { scopeType: run.scopeType, scope: run.scope } : {}),
          ...(headCommit === undefined ? {} : { headCommit }),
        });
      }
    });
  });
});
