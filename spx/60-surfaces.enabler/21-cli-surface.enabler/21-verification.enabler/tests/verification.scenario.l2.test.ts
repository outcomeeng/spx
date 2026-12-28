import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_RUN_COMPARISON_STATUS } from "@/domains/verify/change-runs";
import {
  type BuiltVerificationRunsFixture,
  createBuiltVerificationRunsFixture,
} from "@testing/harnesses/verify/built-cli";
import {
  parseChangeRunsReport,
  parseRunComparisonReport,
  parseRunsWithoutChangeReport,
} from "@testing/harnesses/verify/change-runs";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("verification run list and compare through the built executable", () => {
  let fixture: BuiltVerificationRunsFixture;

  beforeAll(async () => {
    fixture = await createBuiltVerificationRunsFixture();
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    await fixture?.dispose();
  });

  it("list-includes-run: reports the Change's listing as JSON, including the runs recorded for that Change", async () => {
    const list = await fixture.runListForChange();
    expect(list.exitCode, list.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const report = parseChangeRunsReport(list.stdout);
    expect(report.change).toBe(fixture.scenario.change);
    const listedTokens = Object.values(report.runs)
      .flat()
      .map((run) => run.runToken);
    expect(listedTokens).toContain(fixture.firstRun.runToken);
    expect(listedTokens).toContain(fixture.secondRun.runToken);
  });

  it("list-without-change: reports as JSON a listing that includes the run started without a Change and not the runs started with one", async () => {
    const list = await fixture.runListWithoutChange();
    expect(list.exitCode, list.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const report = parseRunsWithoutChangeReport(list.stdout);
    expect(Object.values(report.runs).flat().map((run) => run.runToken)).toEqual([fixture.changelessRun.runToken]);
    expect(report.total).toBe(1);
  });

  it("compare-reports-change: reports as JSON the one file both runs judged whose content differs between their head commits as changed, and every other file both judged as unchanged", async () => {
    const compare = await fixture.runCompare(fixture.firstRun.runToken, fixture.secondRun.runToken);
    expect(compare.exitCode, compare.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const report = parseRunComparisonReport(compare.stdout);
    expect(report.change).toBe(fixture.scenario.change);
    expect(report.first).toEqual(
      expect.objectContaining({ runToken: fixture.firstRun.runToken, headCommit: fixture.firstHead }),
    );
    expect(report.second).toEqual(
      expect.objectContaining({ runToken: fixture.secondRun.runToken, headCommit: fixture.secondHead }),
    );
    expect(report.paths).toHaveLength(fixture.comparison.commonPaths.length);
    expect(new Map(report.paths.map(({ path, status }) => [path, status]))).toEqual(
      new Map(
        fixture.comparison.commonPaths.map((path) => [
          path,
          path === fixture.comparison.changedPath
            ? VERIFY_RUN_COMPARISON_STATUS.CHANGED
            : VERIFY_RUN_COMPARISON_STATUS.UNCHANGED,
        ]),
      ),
    );
  });
});
