import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { VERIFY_RUN_COMPARISON_ERROR } from "@/commands/verify/change-runs";
import {
  VERIFY_CLI_EXIT_CODE,
  VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD,
  type VerifyStartReport,
} from "@/commands/verify/cli";
import {
  VERIFY_INPUT_SOURCE,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { VERIFY_CLI } from "@/interfaces/cli/verify";
import { branchScopesDir } from "@/lib/state-store";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { cliFlagOf, createInMemoryVerifyCli, type InMemoryVerifyCli } from "@testing/harnesses/verify/in-memory-cli";
import { sampleIdempotencyKey } from "@testing/harnesses/verify/payload-run";

async function startJudgedInMemoryReviewRun(
  cli: InMemoryVerifyCli,
  baseCommit: string,
  headCommit: string,
  judgedPaths: readonly string[],
  change?: string,
): Promise<{ readonly runToken: string; readonly branchSlug: string }> {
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
  const [branchSlug] = relative(branchScopesDir(cli.productDir), report.locator.storageNamespace).split(sep);
  return { runToken: report.runToken, branchSlug };
}

describe("verification run compare lookup conformance (L1 in-memory)", () => {
  it("compare-lookup-diagnostic: names the requested --run token, --change value, and searched branch-scope directory when either run is not in the Change", async () => {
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

    const firstRun = await startJudgedInMemoryReviewRun(
      cli,
      baseCommit,
      firstHead,
      comparison.firstJudgedPaths,
      scenario.change,
    );
    const secondRun = await startJudgedInMemoryReviewRun(
      cli,
      baseCommit,
      secondHead,
      comparison.secondJudgedPaths,
      scenario.change,
    );
    const otherChangeRun = await startJudgedInMemoryReviewRun(
      cli,
      baseCommit,
      secondHead,
      comparison.secondJudgedPaths,
      scenario.otherChange,
    );

    const storeRoot = branchScopesDir(cli.productDir);
    const storeBefore = await cli.snapshotBranchScopes();
    expect(Object.keys(storeBefore).map((path) => path.split(sep)[0])).toContain(otherChangeRun.branchSlug);

    const secondNotInChange = await cli.runVerify([VERIFY_CLI.compareCommandName], [
      cliFlagOf(VERIFY_CLI.changeOption),
      scenario.change,
      cliFlagOf(VERIFY_CLI.runOption),
      firstRun.runToken,
      cliFlagOf(VERIFY_CLI.runOption),
      otherChangeRun.runToken,
    ]);
    expect(secondNotInChange.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(secondNotInChange.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
    expect(secondNotInChange.stderr).toContain(
      `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.RUN}${otherChangeRun.runToken}`,
    );
    expect(secondNotInChange.stderr).toContain(
      `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.CHANGE}${scenario.change}`,
    );
    expect(secondNotInChange.stderr).toContain(
      `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.TARGET}${join(storeRoot, otherChangeRun.branchSlug)}`,
    );

    const firstNotInChange = await cli.runVerify([VERIFY_CLI.compareCommandName], [
      cliFlagOf(VERIFY_CLI.changeOption),
      scenario.change,
      cliFlagOf(VERIFY_CLI.runOption),
      otherChangeRun.runToken,
      cliFlagOf(VERIFY_CLI.runOption),
      secondRun.runToken,
    ]);
    expect(firstNotInChange.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(firstNotInChange.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
    expect(firstNotInChange.stderr).toContain(
      `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.RUN}${otherChangeRun.runToken}`,
    );
    expect(firstNotInChange.stderr).toContain(
      `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.CHANGE}${scenario.change}`,
    );
    expect(firstNotInChange.stderr).toContain(
      `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.TARGET}${join(storeRoot, otherChangeRun.branchSlug)}`,
    );
  });
});
