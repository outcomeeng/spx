import { basename } from "node:path";

import { describe, expect, it } from "vitest";

import { JOURNAL_CLI_RUN_LIMIT } from "@/commands/journal/cli";
import { VERIFY_CHANGE_RUNS_ERROR, VERIFY_RUN_COMPARISON_ERROR } from "@/commands/verify/change-runs";
import { VERIFY_CLI_EXIT_CODE, type VerifyStartReport } from "@/commands/verify/cli";
import {
  VERIFY_INPUT_SOURCE,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { VERIFICATION_RUN_CLI_SURFACE, VERIFY_CLI } from "@/interfaces/cli/verify";
import { runFileName } from "@/lib/state-store";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { parseRunsWithoutChangeReport } from "@testing/harnesses/verify/change-runs";
import { inspectVerificationRunCommandNames } from "@testing/harnesses/verify/harness";
import {
  cliFlagOf,
  createInMemoryChangeRunsCliFixture,
  createInMemoryVerifyCli,
  createNonGitDependencies,
} from "@testing/harnesses/verify/in-memory-cli";
import {
  createChangelessRunsCliFixture,
  createReadCountingFileSystem,
} from "@testing/harnesses/verify/runs-without-change-cli";

describe("verification command family compliance", () => {
  it("keeps journal mechanics out of the public verification command paths and exposes no top-level verify verb", () => {
    expect(inspectVerificationRunCommandNames().rootCommandNames).not.toContain(
      VERIFICATION_RUN_CLI_SURFACE.forbiddenRootCommandName,
    );
    VERIFICATION_RUN_CLI_SURFACE.forbiddenRunCommandNames.forEach((forbiddenCommandName) => {
      expect(inspectVerificationRunCommandNames().verificationCommandNames).not.toContain(forbiddenCommandName);
    });
  });

  it("list-requires-change: rejects an invocation with neither --change nor --without-change, naming both and listing nothing, while the store holds runs", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toContain(
      runFileName(fixture.firstRun.runToken),
    );
    const list = await fixture.cli.runVerify([VERIFY_CLI.listCommandName], []);
    expect(list.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(list.stdout).toHaveLength(0);
    expect(list.stderr).toContain(VERIFY_CLI.changeOption);
    expect(list.stderr).toContain(VERIFY_CLI.withoutChangeOption);
  });

  it("list-one-selection: rejects --change beside --without-change and --change beside --limit before it reads any run", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const change = [cliFlagOf(VERIFY_CLI.changeOption), fixture.scenario.change];
    const limit = [cliFlagOf(VERIFY_CLI.limitOption), JOURNAL_CLI_RUN_LIMIT.MIN.toString()];
    const rejected: readonly [readonly string[], string][] = [
      [[...change, VERIFY_CLI.withoutChangeOption], VERIFY_CHANGE_RUNS_ERROR.SELECTION_INVALID],
      [[...change, VERIFY_CLI.withoutChangeOption, ...limit], VERIFY_CHANGE_RUNS_ERROR.SELECTION_INVALID],
      [[...change, ...limit], VERIFY_CHANGE_RUNS_ERROR.LIMIT_NEEDS_WITHOUT_CHANGE],
    ];
    for (const [options, error] of rejected) {
      const reads = createReadCountingFileSystem(fixture.cli.fs);
      const list = await fixture.cli.runVerify([VERIFY_CLI.listCommandName], options, { fs: reads.fs });
      expect(list.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(list.stdout).toHaveLength(0);
      expect(list.stderr).toContain(error);
      expect(reads.readCount()).toBe(0);
    }

    for (const options of [change, [VERIFY_CLI.withoutChangeOption], [VERIFY_CLI.withoutChangeOption, ...limit]]) {
      const reads = createReadCountingFileSystem(fixture.cli.fs);
      const list = await fixture.cli.runVerify([VERIFY_CLI.listCommandName], options, { fs: reads.fs });
      expect(list.exitCode, list.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(reads.readCount()).toBeGreaterThan(0);
    }
  });

  it("list-limit: lists 20 runs that name no Change unless --limit names another number, and rejects any other count before it reads any run", async () => {
    const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.listLimit());
    const fixture = await createChangelessRunsCliFixture(scenario.population);
    const accepted: readonly [readonly string[], number][] = [
      [[], 20],
      [[cliFlagOf(VERIFY_CLI.limitOption), scenario.limitBelowDefault.toString()], scenario.limitBelowDefault],
      [[cliFlagOf(VERIFY_CLI.limitOption), scenario.limitAboveDefault.toString()], scenario.limitAboveDefault],
      [[cliFlagOf(VERIFY_CLI.limitOption), scenario.limitBeyondPopulation.toString()], scenario.population],
    ];
    for (const [options, listedRuns] of accepted) {
      const list = await fixture.cli.runVerify(
        [VERIFY_CLI.listCommandName],
        [VERIFY_CLI.withoutChangeOption, ...options],
      );
      expect(list.exitCode, list.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      const { runs, total } = parseRunsWithoutChangeReport(list.stdout);
      expect(total).toBe(scenario.population);
      expect(Object.values(runs).flat()).toHaveLength(listedRuns);
    }

    for (const count of scenario.refusedLimits) {
      const reads = createReadCountingFileSystem(fixture.cli.fs);
      const list = await fixture.cli.runVerify(
        [VERIFY_CLI.listCommandName],
        [VERIFY_CLI.withoutChangeOption, `${cliFlagOf(VERIFY_CLI.limitOption)}=${count}`],
        { fs: reads.fs },
      );
      expect(list.exitCode, count).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(list.stdout).toHaveLength(0);
      expect(list.stderr).toContain(VERIFY_CHANGE_RUNS_ERROR.LIMIT_INVALID);
      expect(reads.readCount()).toBe(0);
    }
  });

  it("list-read-only: appends no journal event and seals no run: the store's branch scopes are unchanged by a listing", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    for (
      const selection of [
        [cliFlagOf(VERIFY_CLI.changeOption), fixture.scenario.change],
        [VERIFY_CLI.withoutChangeOption],
      ]
    ) {
      const list = await fixture.cli.runVerify([VERIFY_CLI.listCommandName], selection);
      expect(list.exitCode, list.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(await fixture.cli.snapshotBranchScopes()).toEqual(fixture.storeBefore);
    }
    expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toEqual(
      expect.arrayContaining([runFileName(fixture.firstRun.runToken), runFileName(fixture.changelessRun.runToken)]),
    );
  });

  it("compare-same-change: rejects runs outside the named Change or without a head commit, and accepts two runs of the Change", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const runCompare = (first: string, second: string) =>
      fixture.cli.runVerify([VERIFY_CLI.compareCommandName], [
        cliFlagOf(VERIFY_CLI.changeOption),
        fixture.scenario.change,
        cliFlagOf(VERIFY_CLI.runOption),
        first,
        cliFlagOf(VERIFY_CLI.runOption),
        second,
      ]);

    const rejectedPairs: readonly [string, string, string][] = [
      [fixture.firstRun.runToken, fixture.otherChangeRun.runToken, fixture.otherChangeRun.runToken],
      [fixture.firstRun.runToken, fixture.changelessRun.runToken, fixture.changelessRun.runToken],
      [fixture.otherChangeRun.runToken, fixture.secondRun.runToken, fixture.otherChangeRun.runToken],
      [fixture.changelessRun.runToken, fixture.secondRun.runToken, fixture.changelessRun.runToken],
    ];
    for (const [first, second, rejectedToken] of rejectedPairs) {
      const result = await runCompare(first, second);
      expect(result.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
      expect(result.stderr).toContain(rejectedToken);
    }

    // Headless run: file-scoped run started outside git (no headCommit) beside a headed run of the same Change.
    const headlessCli = await createInMemoryVerifyCli();
    const nonGit = createNonGitDependencies();
    const headlessStart = await headlessCli.runVerify(
      [VERIFY_CLI.startCommandName],
      [
        cliFlagOf(VERIFY_CLI.verificationTypeOption),
        VERIFY_VERIFICATION_TYPE.REVIEW,
        cliFlagOf(VERIFY_CLI.scopeTypeOption),
        VERIFY_SCOPE_TYPE.FILE,
        cliFlagOf(VERIFY_CLI.scopeOption),
        fixture.scenario.filePath,
        cliFlagOf(VERIFY_CLI.inputOption),
        VERIFY_INPUT_SOURCE.STDIN,
        cliFlagOf(VERIFY_CLI.changeOption),
        fixture.scenario.change,
      ],
      { input: JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())), git: nonGit },
    );
    expect(headlessStart.exitCode, headlessStart.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const headlessSecond = JSON.parse(headlessStart.stdout) as VerifyStartReport;

    const headlessBase = headlessCli.repository.headCommit();
    const headlessCommitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
    const headlessHead = headlessCli.repository.commit(
      { [fixture.scenario.filePath]: headlessCommitMessage },
      headlessCommitMessage,
    );
    const headedStart = await headlessCli.runVerify(
      [VERIFY_CLI.startCommandName],
      [
        cliFlagOf(VERIFY_CLI.verificationTypeOption),
        VERIFY_VERIFICATION_TYPE.REVIEW,
        cliFlagOf(VERIFY_CLI.scopeTypeOption),
        VERIFY_SCOPE_TYPE.CHANGESET,
        cliFlagOf(VERIFY_CLI.scopeOption),
        `${headlessBase}${VERIFY_SCOPE_SEPARATOR}${headlessHead}`,
        cliFlagOf(VERIFY_CLI.inputOption),
        VERIFY_INPUT_SOURCE.STDIN,
        cliFlagOf(VERIFY_CLI.changeOption),
        fixture.scenario.change,
      ],
      { input: JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())) },
    );
    expect(headedStart.exitCode, headedStart.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const headlessFirst = JSON.parse(headedStart.stdout) as VerifyStartReport;

    const headlessStoreBefore = await headlessCli.snapshotBranchScopes();
    const headlessCompare = await headlessCli.runVerify([VERIFY_CLI.compareCommandName], [
      cliFlagOf(VERIFY_CLI.changeOption),
      fixture.scenario.change,
      cliFlagOf(VERIFY_CLI.runOption),
      headlessFirst.runToken,
      cliFlagOf(VERIFY_CLI.runOption),
      headlessSecond.runToken,
    ]);
    expect(headlessCompare.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(headlessCompare.stdout).toHaveLength(0);
    expect(headlessCompare.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.HEAD_COMMIT_ABSENT);
    expect(headlessCompare.stderr).toContain(headlessSecond.runToken);
    expect(Object.keys(headlessStoreBefore).map((path) => basename(path))).toEqual(
      expect.arrayContaining([runFileName(headlessFirst.runToken), runFileName(headlessSecond.runToken)]),
    );
    expect(await headlessCli.snapshotBranchScopes()).toEqual(headlessStoreBefore);

    const sameChange = await runCompare(fixture.firstRun.runToken, fixture.secondRun.runToken);
    expect(sameChange.exitCode, sameChange.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
  });

  it("compare-read-only: appends no journal event and seals no run: the store's branch scopes are unchanged by a comparison", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const compare = await fixture.cli.runVerify([VERIFY_CLI.compareCommandName], [
      cliFlagOf(VERIFY_CLI.changeOption),
      fixture.scenario.change,
      cliFlagOf(VERIFY_CLI.runOption),
      fixture.firstRun.runToken,
      cliFlagOf(VERIFY_CLI.runOption),
      fixture.secondRun.runToken,
    ]);
    expect(compare.exitCode, compare.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toEqual(
      expect.arrayContaining([runFileName(fixture.firstRun.runToken), runFileName(fixture.secondRun.runToken)]),
    );
    expect(await fixture.cli.snapshotBranchScopes()).toEqual(fixture.storeBefore);
  });
});
