import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { compareAsciiStrings } from "@/lib/state-store";
import { VERIFICATION_SURFACE_RULE } from "@testing/fixtures/verify/verification-surface";
import {
  type BuiltVerificationRunsFixture,
  createBuiltVerificationRunsFixture,
} from "@testing/harnesses/verify/built-cli";
import { parseChangeRunsReport, parseRunComparisonReport } from "@testing/harnesses/verify/change-runs";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("verification run list and compare through the built executable", () => {
  let fixture: BuiltVerificationRunsFixture;

  beforeAll(async () => {
    fixture = await createBuiltVerificationRunsFixture();
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    await fixture?.dispose();
  });

  it("list-includes-run: reports the Change's listing as JSON, holding exactly the runs recorded for that Change under their verification type and excluding another Change's run", async () => {
    const list = await fixture.runListForChange();
    expect(list.exitCode, list.stderr).toBe(VERIFICATION_SURFACE_RULE.okExitCode);
    const report = parseChangeRunsReport(list.stdout);
    expect(report.change).toBe(fixture.scenario.change);
    expect(Object.keys(report.runs).sort(compareAsciiStrings)).toEqual(VERIFICATION_SURFACE_RULE.verificationTypes);
    const reviewTokens = report.runs.review.map((run) => run.runToken).sort(compareAsciiStrings);
    const expectedTokens = [fixture.firstRun.runToken, fixture.secondRun.runToken].sort(compareAsciiStrings);
    expect(reviewTokens).toEqual(expectedTokens);
    expect(reviewTokens).not.toContain(fixture.otherChangeRun.runToken);
    expect(report.runs.audit).toEqual([]);
    expect(report.runs.probe).toEqual([]);
    expect(report.runs.test).toEqual([]);
  });

  it("compare-reports-change: reports as JSON the one file both runs judged whose content differs between their head commits as changed, and every other file both judged as unchanged", async () => {
    const compare = await fixture.runCompare(fixture.firstRun.runToken, fixture.secondRun.runToken);
    expect(compare.exitCode, compare.stderr).toBe(VERIFICATION_SURFACE_RULE.okExitCode);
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
            ? VERIFICATION_SURFACE_RULE.comparisonPathStatus.changed
            : VERIFICATION_SURFACE_RULE.comparisonPathStatus.unchanged,
        ]),
      ),
    );
  });
});
