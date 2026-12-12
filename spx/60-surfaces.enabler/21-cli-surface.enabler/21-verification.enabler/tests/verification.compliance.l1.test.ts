import { basename } from "node:path";

import { describe, expect, it } from "vitest";

import { VERIFY_RUN_COMPARISON_ERROR } from "@/commands/verify/change-runs";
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
import { inspectVerificationRunCommandNames } from "@testing/harnesses/verify/harness";
import {
  cliFlagOf,
  createInMemoryVerifyCli,
  createNonGitDependencies,
  type InMemoryVerifyCli,
} from "@testing/harnesses/verify/in-memory-cli";
import { sampleIdempotencyKey } from "@testing/harnesses/verify/payload-run";

async function startJudgedInMemoryReviewRun(
  cli: InMemoryVerifyCli,
  baseCommit: string,
  headCommit: string,
  judgedPaths: readonly string[],
  change?: string,
): Promise<string> {
  const scopeIdentity = `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${headCommit}`;
  const selectors = [
    cliFlagOf(VERIFY_CLI.verificationTypeOption),
    VERIFY_VERIFICATION_TYPE.REVIEW,
    cliFlagOf(VERIFY_CLI.scopeTypeOption),
    VERIFY_SCOPE_TYPE.CHANGESET,
    cliFlagOf(VERIFY_CLI.scopeOption),
    scopeIdentity,
  ];
  const start = await cli.runVerify(
    [VERIFY_CLI.startCommandName],
    [
      ...selectors,
      cliFlagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
      ...(change === undefined ? [] : [cliFlagOf(VERIFY_CLI.changeOption), change]),
    ],
    { input: JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())) },
  );
  expect(start.exitCode, start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
  const report = JSON.parse(start.stdout) as VerifyStartReport;
  const scopeUnit = sampleGeneratedValue(
    VERIFY_TEST_GENERATOR.judgedScopeUnit(VERIFY_VERIFICATION_TYPE.REVIEW, scopeIdentity, judgedPaths),
  );
  const scopeAdd = await cli.runVerify(
    [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName],
    [
      ...selectors,
      cliFlagOf(VERIFY_CLI.runOption),
      report.runToken,
      cliFlagOf(VERIFY_CLI.payloadOption),
      VERIFY_INPUT_SOURCE.STDIN,
      cliFlagOf(VERIFY_CLI.idempotencyKeyOption),
      sampleIdempotencyKey(),
    ],
    { input: JSON.stringify(scopeUnit) },
  );
  expect(scopeAdd.exitCode, scopeAdd.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
  return report.runToken;
}

async function createPopulatedInMemoryChangeRuns() {
  const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
  const comparison = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.runComparison());
  const cli = await createInMemoryVerifyCli();
  const baseCommit = cli.repository.headCommit();
  const firstFiles: Record<string, string> = {};
  for (const file of comparison.files) firstFiles[file.path] = file.content;
  const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
  const firstHead = cli.repository.commit(firstFiles, commitMessage);
  const secondHead = cli.repository.commit(
    { [comparison.revision.path]: comparison.revision.content },
    commitMessage,
  );

  const firstRunToken = await startJudgedInMemoryReviewRun(
    cli,
    baseCommit,
    firstHead,
    comparison.firstJudgedPaths,
    scenario.change,
  );
  const secondRunToken = await startJudgedInMemoryReviewRun(
    cli,
    baseCommit,
    secondHead,
    comparison.secondJudgedPaths,
    scenario.change,
  );
  const otherChangeRunToken = await startJudgedInMemoryReviewRun(
    cli,
    baseCommit,
    secondHead,
    comparison.secondJudgedPaths,
    scenario.otherChange,
  );
  const changelessRunToken = await startJudgedInMemoryReviewRun(
    cli,
    baseCommit,
    secondHead,
    comparison.secondJudgedPaths,
  );

  return {
    cli,
    scenario,
    comparison,
    firstRunToken,
    secondRunToken,
    otherChangeRunToken,
    changelessRunToken,
    storeBefore: await cli.snapshotBranchScopes(),
  };
}

describe("verification command family compliance", () => {
  it("keeps journal mechanics out of the public verification command paths and exposes no top-level verify verb", () => {
    expect(inspectVerificationRunCommandNames().rootCommandNames).not.toContain(
      VERIFICATION_RUN_CLI_SURFACE.forbiddenRootCommandName,
    );
    VERIFICATION_RUN_CLI_SURFACE.forbiddenRunCommandNames.forEach((forbiddenCommandName) => {
      expect(inspectVerificationRunCommandNames().verificationCommandNames).not.toContain(forbiddenCommandName);
    });
  });

  it("list-requires-change: rejects an invocation without --change, naming the option and listing nothing, while the store holds runs", async () => {
    const fixture = await createPopulatedInMemoryChangeRuns();
    expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toContain(
      runFileName(fixture.firstRunToken),
    );
    const list = await fixture.cli.runVerify([VERIFY_CLI.listCommandName], []);
    expect(list.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(list.stdout).toHaveLength(0);
    expect(list.stderr).toContain(VERIFY_CLI.changeOption);
  });

  it("list-read-only: appends no journal event and seals no run: the store's branch scopes are unchanged by a listing", async () => {
    const fixture = await createPopulatedInMemoryChangeRuns();
    const list = await fixture.cli.runVerify([VERIFY_CLI.listCommandName], [
      cliFlagOf(VERIFY_CLI.changeOption),
      fixture.scenario.change,
    ]);
    expect(list.exitCode, list.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toContain(
      runFileName(fixture.firstRunToken),
    );
    expect(await fixture.cli.snapshotBranchScopes()).toEqual(fixture.storeBefore);
  });

  it("compare-same-change: rejects runs outside the named Change or without a head commit, and accepts two runs of the Change", async () => {
    const fixture = await createPopulatedInMemoryChangeRuns();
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
      [fixture.firstRunToken, fixture.otherChangeRunToken, fixture.otherChangeRunToken],
      [fixture.firstRunToken, fixture.changelessRunToken, fixture.changelessRunToken],
      [fixture.otherChangeRunToken, fixture.secondRunToken, fixture.otherChangeRunToken],
      [fixture.changelessRunToken, fixture.secondRunToken, fixture.changelessRunToken],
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

    const sameChange = await runCompare(fixture.firstRunToken, fixture.secondRunToken);
    expect(sameChange.exitCode, sameChange.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
  });

  it("compare-read-only: appends no journal event and seals no run: the store's branch scopes are unchanged by a comparison", async () => {
    const fixture = await createPopulatedInMemoryChangeRuns();
    const compare = await fixture.cli.runVerify([VERIFY_CLI.compareCommandName], [
      cliFlagOf(VERIFY_CLI.changeOption),
      fixture.scenario.change,
      cliFlagOf(VERIFY_CLI.runOption),
      fixture.firstRunToken,
      cliFlagOf(VERIFY_CLI.runOption),
      fixture.secondRunToken,
    ]);
    expect(compare.exitCode, compare.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(Object.keys(fixture.storeBefore).map((path) => basename(path))).toEqual(
      expect.arrayContaining([runFileName(fixture.firstRunToken), runFileName(fixture.secondRunToken)]),
    );
    expect(await fixture.cli.snapshotBranchScopes()).toEqual(fixture.storeBefore);
  });
});
