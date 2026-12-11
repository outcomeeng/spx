import { basename, join, sep } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VERIFY_RUN_COMPARISON_ERROR } from "@/commands/verify/change-runs";
import { VERIFY_CLI_EXIT_CODE, VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD } from "@/commands/verify/cli";
import { VERIFY_RUN_COMPARISON_STATUS } from "@/domains/verify/change-runs";
import { VERIFY_CLI } from "@/interfaces/cli/verify";
import { runFileName } from "@/lib/state-store";
import { CLI_TIMEOUTS_MS } from "@testing/harnesses/constants";
import {
  type BuiltVerificationRunsFixture,
  createBuiltVerificationRunsFixture,
} from "@testing/harnesses/verify/built-cli";
import { parseChangeRunsReport, parseRunComparisonReport } from "@testing/harnesses/verify/change-runs";

describe("verification run list and compare through the built executable", () => {
  let fixture: BuiltVerificationRunsFixture;

  beforeAll(async () => {
    fixture = await createBuiltVerificationRunsFixture();
  }, CLI_TIMEOUTS_MS.E2E_BATCH);

  afterAll(async () => {
    await fixture?.dispose();
  });

  it(
    "list-includes-run: reports the Change's listing as JSON, including the runs recorded for that Change",
    async () => {
      const { list } = await fixture.runListForChange();
      expect(list.exitCode, list.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      const report = parseChangeRunsReport(list.stdout);
      expect(report.change).toBe(fixture.scenario.change);
      const listedTokens = Object.values(report.runs)
        .flat()
        .map((run) => run.runToken);
      expect(listedTokens).toContain(fixture.firstRun.runToken);
      expect(listedTokens).toContain(fixture.secondRun.runToken);
    },
    CLI_TIMEOUTS_MS.E2E_BATCH,
  );

  it(
    "list-requires-change: rejects an invocation without --change, naming the option and listing nothing, while the store holds runs",
    async () => {
      expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toContain(
        runFileName(fixture.firstRun.runToken),
      );
      const { list } = await fixture.runListWithoutChange();
      expect(list.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(list.stdout).toHaveLength(0);
      expect(list.stderr).toContain(VERIFY_CLI.changeOption);
    },
    CLI_TIMEOUTS_MS.E2E_BATCH,
  );

  it(
    "list-read-only: appends no journal event and seals no run: the store's branch scopes are unchanged by a listing",
    async () => {
      const { list, storeAfterList } = await fixture.runListForChange();
      expect(list.exitCode, list.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toContain(
        runFileName(fixture.firstRun.runToken),
      );
      expect(storeAfterList).toEqual(fixture.storeBefore);
    },
    CLI_TIMEOUTS_MS.E2E_BATCH,
  );

  it(
    "compare-reports-change: reports as JSON the one file both runs judged whose content differs between their head commits as changed, and every other file both judged as unchanged",
    async () => {
      const { compare } = await fixture.runCompare(fixture.firstRun.runToken, fixture.secondRun.runToken);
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
    },
    CLI_TIMEOUTS_MS.E2E_BATCH,
  );

  it(
    "compare-same-change: rejects runs outside the named Change or without a head commit, and accepts two runs of the Change",
    async () => {
      const secondOther = await fixture.runCompare(fixture.firstRun.runToken, fixture.otherChangeRun.runToken);
      expect(secondOther.compare.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(secondOther.compare.stdout).toHaveLength(0);
      expect(secondOther.compare.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
      expect(secondOther.compare.stderr).toContain(fixture.otherChangeRun.runToken);

      const secondChangeless = await fixture.runCompare(fixture.firstRun.runToken, fixture.changelessRun.runToken);
      expect(secondChangeless.compare.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(secondChangeless.compare.stdout).toHaveLength(0);
      expect(secondChangeless.compare.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
      expect(secondChangeless.compare.stderr).toContain(fixture.changelessRun.runToken);

      const firstOther = await fixture.runCompare(fixture.otherChangeRun.runToken, fixture.secondRun.runToken);
      expect(firstOther.compare.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(firstOther.compare.stdout).toHaveLength(0);
      expect(firstOther.compare.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
      expect(firstOther.compare.stderr).toContain(fixture.otherChangeRun.runToken);

      const firstChangeless = await fixture.runCompare(fixture.changelessRun.runToken, fixture.secondRun.runToken);
      expect(firstChangeless.compare.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(firstChangeless.compare.stdout).toHaveLength(0);
      expect(firstChangeless.compare.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
      expect(firstChangeless.compare.stderr).toContain(fixture.changelessRun.runToken);

      const headless = await fixture.runCompareWithHeadless();
      expect(headless.compare.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(headless.compare.stdout).toHaveLength(0);
      expect(headless.compare.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.HEAD_COMMIT_ABSENT);
      expect(headless.compare.stderr).toContain(headless.secondRun.runToken);
      expect(Object.keys(headless.storeBeforeCompare).map((path) => basename(path))).toEqual(
        expect.arrayContaining([
          runFileName(headless.firstRun.runToken),
          runFileName(headless.secondRun.runToken),
        ]),
      );
      expect(headless.storeAfterCompare).toEqual(headless.storeBeforeCompare);

      const sameChange = await fixture.runCompare(fixture.firstRun.runToken, fixture.secondRun.runToken);
      expect(sameChange.compare.exitCode, sameChange.compare.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    },
    CLI_TIMEOUTS_MS.E2E_BATCH,
  );

  it(
    "compare-lookup-diagnostic: names the requested --run token, --change value, and searched branch-scope directory when either run is not in the Change",
    async () => {
      const secondNotInChange = await fixture.runCompare(fixture.firstRun.runToken, fixture.otherChangeRun.runToken);
      expect(secondNotInChange.compare.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(secondNotInChange.compare.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
      expect(secondNotInChange.compare.stderr).toContain(
        `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.RUN}${fixture.otherChangeRun.runToken}`,
      );
      expect(secondNotInChange.compare.stderr).toContain(
        `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.CHANGE}${fixture.scenario.change}`,
      );
      expect(Object.keys(fixture.storeBefore).map((path) => path.split(sep)[0])).toContain(
        fixture.otherChangeRun.branchSlug,
      );
      expect(secondNotInChange.compare.stderr).toContain(
        `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.TARGET}${join(fixture.storeRoot, fixture.otherChangeRun.branchSlug)}`,
      );

      const firstNotInChange = await fixture.runCompare(fixture.otherChangeRun.runToken, fixture.secondRun.runToken);
      expect(firstNotInChange.compare.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(firstNotInChange.compare.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
      expect(firstNotInChange.compare.stderr).toContain(
        `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.RUN}${fixture.otherChangeRun.runToken}`,
      );
      expect(firstNotInChange.compare.stderr).toContain(
        `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.CHANGE}${fixture.scenario.change}`,
      );
      expect(firstNotInChange.compare.stderr).toContain(
        `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.TARGET}${join(fixture.storeRoot, fixture.otherChangeRun.branchSlug)}`,
      );
    },
    CLI_TIMEOUTS_MS.E2E_BATCH,
  );

  it(
    "compare-read-only: appends no journal event and seals no run: the store's branch scopes are unchanged by a comparison",
    async () => {
      const { compare, storeAfterCompare } = await fixture.runCompare(
        fixture.firstRun.runToken,
        fixture.secondRun.runToken,
      );
      expect(compare.exitCode, compare.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toEqual(
        expect.arrayContaining([
          runFileName(fixture.firstRun.runToken),
          runFileName(fixture.secondRun.runToken),
        ]),
      );
      expect(storeAfterCompare).toEqual(fixture.storeBefore);
    },
    CLI_TIMEOUTS_MS.E2E_BATCH,
  );
});
