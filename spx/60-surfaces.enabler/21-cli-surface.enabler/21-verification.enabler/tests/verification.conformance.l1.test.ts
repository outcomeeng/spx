import { join, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { VERIFY_RUN_COMPARISON_ERROR } from "@/commands/verify/change-runs";
import { VERIFY_CLI_EXIT_CODE, VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD } from "@/commands/verify/cli";
import { VERIFY_CLI } from "@/interfaces/cli/verify";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { cliFlagOf, createInMemoryChangeRunsCliFixture } from "@testing/harnesses/verify/in-memory-cli";
import {
  createAmbiguousRunComparisonCliFixture,
  createEmptyVerifyCliFixture,
} from "@testing/harnesses/verify/verification-cli";

describe("verification run compare lookup conformance (L1 in-memory)", () => {
  it("compare-lookup-diagnostic: names the requested --run token, --change value, and searched branch-scope directory when either run is outside the Change", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    expect(Object.keys(fixture.storeBefore).map((path) => path.split(sep)[0])).toContain(
      fixture.otherChangeRun.branchSlug,
    );

    const pairs: readonly [string, string, string][] = [
      [fixture.firstRun.runToken, fixture.otherChangeRun.runToken, fixture.otherChangeRun.runToken],
      [fixture.otherChangeRun.runToken, fixture.secondRun.runToken, fixture.otherChangeRun.runToken],
      [fixture.firstRun.runToken, fixture.changelessRun.runToken, fixture.changelessRun.runToken],
      [fixture.changelessRun.runToken, fixture.secondRun.runToken, fixture.changelessRun.runToken],
    ];
    for (const [firstToken, secondToken, missingToken] of pairs) {
      const result = await fixture.cli.runVerify([VERIFY_CLI.compareCommandName], [
        cliFlagOf(VERIFY_CLI.changeOption),
        fixture.scenario.change,
        cliFlagOf(VERIFY_CLI.runOption),
        firstToken,
        cliFlagOf(VERIFY_CLI.runOption),
        secondToken,
      ]);
      expect(result.exitCode, result.stderr).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
      expect(result.stderr).toContain(`${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.RUN}${missingToken}`);
      expect(result.stderr).toContain(`${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.CHANGE}${fixture.scenario.change}`);
      expect(result.stderr).toContain(
        `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.TARGET}${join(fixture.storeRoot, fixture.otherChangeRun.branchSlug)}`,
      );
    }
  });

  it("compare-lookup-diagnostic: names the requested --run token, --change value, and every searched branch-scope directory when a --run token matches no run in a multi-branch store", async () => {
    const fixture = await createAmbiguousRunComparisonCliFixture();
    const existingTokens = new Set([fixture.ambiguousRunToken, fixture.distinctRunToken]);
    const absentToken = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.runToken().filter((token) => !existingTokens.has(token)),
    );
    const expectedSearchedTarget = fixture.branchSlugs.map((slug) => join(fixture.storeRoot, slug)).join(",");

    const pairs: readonly [string, string][] = [
      [fixture.distinctRunToken, absentToken],
      [absentToken, fixture.distinctRunToken],
    ];
    for (const [firstToken, secondToken] of pairs) {
      const result = await fixture.cli.runVerify([VERIFY_CLI.compareCommandName], [
        cliFlagOf(VERIFY_CLI.changeOption),
        fixture.change,
        cliFlagOf(VERIFY_CLI.runOption),
        firstToken,
        cliFlagOf(VERIFY_CLI.runOption),
        secondToken,
      ]);
      expect(result.exitCode, result.stderr).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
      expect(result.stderr).toContain(`${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.RUN}${absentToken}`);
      expect(result.stderr).toContain(`${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.CHANGE}${fixture.change}`);
      expect(result.stderr).toContain(`${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.TARGET}${expectedSearchedTarget}`);
    }
  });

  it("compare-lookup-diagnostic: names the requested --run token, --change value, and branch-scopes root when the store holds no runs", async () => {
    const fixture = await createEmptyVerifyCliFixture();
    const firstToken = sampleGeneratedValue(VERIFY_TEST_GENERATOR.runToken());
    const secondToken = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.runToken().filter((token) => token !== firstToken),
    );
    const result = await fixture.cli.runVerify([VERIFY_CLI.compareCommandName], [
      cliFlagOf(VERIFY_CLI.changeOption),
      fixture.change,
      cliFlagOf(VERIFY_CLI.runOption),
      firstToken,
      cliFlagOf(VERIFY_CLI.runOption),
      secondToken,
    ]);
    expect(result.exitCode, result.stderr).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(result.stdout).toHaveLength(0);
    expect(result.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_NOT_IN_CHANGE);
    expect(result.stderr).toContain(`${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.RUN}${firstToken}`);
    expect(result.stderr).toContain(`${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.CHANGE}${fixture.change}`);
    expect(result.stderr).toContain(`${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.TARGET}${fixture.storeRoot}`);
  });

  it("compare-lookup-diagnostic: names the requested --run token, --change value, and searched branch-scope directories when a --run token matches more than one run of the Change", async () => {
    const fixture = await createAmbiguousRunComparisonCliFixture();
    const expectedSearchedTarget = fixture.branchSlugs.map((slug) => join(fixture.storeRoot, slug)).join(",");

    const pairs: readonly [string, string][] = [
      [fixture.ambiguousRunToken, fixture.distinctRunToken],
      [fixture.distinctRunToken, fixture.ambiguousRunToken],
    ];
    for (const [firstToken, secondToken] of pairs) {
      const result = await fixture.cli.runVerify([VERIFY_CLI.compareCommandName], [
        cliFlagOf(VERIFY_CLI.changeOption),
        fixture.change,
        cliFlagOf(VERIFY_CLI.runOption),
        firstToken,
        cliFlagOf(VERIFY_CLI.runOption),
        secondToken,
      ]);
      expect(result.exitCode, result.stderr).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(VERIFY_RUN_COMPARISON_ERROR.RUN_AMBIGUOUS);
      expect(result.stderr).toContain(
        `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.RUN}${fixture.ambiguousRunToken}`,
      );
      expect(result.stderr).toContain(`${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.CHANGE}${fixture.change}`);
      expect(result.stderr).toContain(
        `${VERIFY_RUN_NOT_FOUND_DIAGNOSTIC_FIELD.TARGET}${expectedSearchedTarget}`,
      );
    }
  });
});
