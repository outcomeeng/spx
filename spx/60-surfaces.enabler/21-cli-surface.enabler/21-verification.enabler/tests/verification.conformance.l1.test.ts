import { join, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { VERIFICATION_SURFACE_RULE } from "@testing/fixtures/verify/verification-surface";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { createInMemoryChangeRunsCliFixture } from "@testing/harnesses/verify/in-memory-cli";
import {
  createAmbiguousRunComparisonCliFixture,
  createEmptyVerifyCliFixture,
} from "@testing/harnesses/verify/verification-cli";

function diagnosticTokens(stderr: string): readonly string[] {
  return stderr.trim().split(/\s+/);
}

describe("verification run compare lookup conformance (L1 in-memory)", () => {
  it("compare-lookup-diagnostic: names the requested --run token, --change value, and searched branch-scope directory when either run is outside the Change", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    expect(Object.keys(fixture.storeBefore).map((path) => path.split(sep)[0])).toContain(
      fixture.otherChangeRun.branchSlug,
    );

    const pairs: readonly [string, string, string][] = [
      [fixture.firstRun.runToken, fixture.otherChangeRun.runToken, fixture.otherChangeRun.runToken],
      [fixture.otherChangeRun.runToken, fixture.secondRun.runToken, fixture.otherChangeRun.runToken],
      [fixture.firstRun.runToken, fixture.prefixSharingChangeRun.runToken, fixture.prefixSharingChangeRun.runToken],
      [fixture.prefixSharingChangeRun.runToken, fixture.secondRun.runToken, fixture.prefixSharingChangeRun.runToken],
      [fixture.firstRun.runToken, fixture.changelessRun.runToken, fixture.changelessRun.runToken],
      [fixture.changelessRun.runToken, fixture.secondRun.runToken, fixture.changelessRun.runToken],
    ];
    for (const [firstToken, secondToken, missingToken] of pairs) {
      const result = await fixture.cli.run([
        VERIFICATION_SURFACE_RULE.rootCommandName,
        VERIFICATION_SURFACE_RULE.runCommandName,
        VERIFICATION_SURFACE_RULE.compareCommandName,
        VERIFICATION_SURFACE_RULE.changeFlag,
        fixture.scenario.change,
        VERIFICATION_SURFACE_RULE.runFlag,
        firstToken,
        VERIFICATION_SURFACE_RULE.runFlag,
        secondToken,
      ]);
      expect(result.exitCode, result.stderr).not.toBe(VERIFICATION_SURFACE_RULE.okExitCode);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(VERIFICATION_SURFACE_RULE.comparisonErrors.runNotInChange);
      const tokens = diagnosticTokens(result.stderr);
      expect(tokens).toContain(`${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.run}${missingToken}`);
      expect(tokens).toContain(`${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.change}${fixture.scenario.change}`);
      expect(tokens).toContain(
        `${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.target}${
          join(fixture.storeRoot, fixture.otherChangeRun.branchSlug)
        }`,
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
      const result = await fixture.cli.run([
        VERIFICATION_SURFACE_RULE.rootCommandName,
        VERIFICATION_SURFACE_RULE.runCommandName,
        VERIFICATION_SURFACE_RULE.compareCommandName,
        VERIFICATION_SURFACE_RULE.changeFlag,
        fixture.change,
        VERIFICATION_SURFACE_RULE.runFlag,
        firstToken,
        VERIFICATION_SURFACE_RULE.runFlag,
        secondToken,
      ]);
      expect(result.exitCode, result.stderr).not.toBe(VERIFICATION_SURFACE_RULE.okExitCode);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(VERIFICATION_SURFACE_RULE.comparisonErrors.runNotInChange);
      const tokens = diagnosticTokens(result.stderr);
      expect(tokens).toContain(`${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.run}${absentToken}`);
      expect(tokens).toContain(`${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.change}${fixture.change}`);
      expect(tokens).toContain(`${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.target}${expectedSearchedTarget}`);
    }
  });

  it("compare-lookup-diagnostic: names the requested --run token, --change value, and branch-scopes root when the store holds no runs", async () => {
    const fixture = await createEmptyVerifyCliFixture();
    const firstToken = sampleGeneratedValue(VERIFY_TEST_GENERATOR.runToken());
    const secondToken = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.runToken().filter((token) => token !== firstToken),
    );
    const result = await fixture.cli.run([
      VERIFICATION_SURFACE_RULE.rootCommandName,
      VERIFICATION_SURFACE_RULE.runCommandName,
      VERIFICATION_SURFACE_RULE.compareCommandName,
      VERIFICATION_SURFACE_RULE.changeFlag,
      fixture.change,
      VERIFICATION_SURFACE_RULE.runFlag,
      firstToken,
      VERIFICATION_SURFACE_RULE.runFlag,
      secondToken,
    ]);
    expect(result.exitCode, result.stderr).not.toBe(VERIFICATION_SURFACE_RULE.okExitCode);
    expect(result.stdout).toHaveLength(0);
    expect(result.stderr).toContain(VERIFICATION_SURFACE_RULE.comparisonErrors.runNotInChange);
    const tokens = diagnosticTokens(result.stderr);
    expect(tokens).toContain(`${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.run}${firstToken}`);
    expect(tokens).toContain(`${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.change}${fixture.change}`);
    expect(tokens).toContain(`${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.target}${fixture.storeRoot}`);
  });

  it("compare-lookup-diagnostic: names the requested --run token, --change value, and searched branch-scope directories when a --run token matches more than one run of the Change", async () => {
    const fixture = await createAmbiguousRunComparisonCliFixture();
    const expectedSearchedTarget = fixture.branchSlugs.map((slug) => join(fixture.storeRoot, slug)).join(",");

    const pairs: readonly [string, string][] = [
      [fixture.ambiguousRunToken, fixture.distinctRunToken],
      [fixture.distinctRunToken, fixture.ambiguousRunToken],
    ];
    for (const [firstToken, secondToken] of pairs) {
      const result = await fixture.cli.run([
        VERIFICATION_SURFACE_RULE.rootCommandName,
        VERIFICATION_SURFACE_RULE.runCommandName,
        VERIFICATION_SURFACE_RULE.compareCommandName,
        VERIFICATION_SURFACE_RULE.changeFlag,
        fixture.change,
        VERIFICATION_SURFACE_RULE.runFlag,
        firstToken,
        VERIFICATION_SURFACE_RULE.runFlag,
        secondToken,
      ]);
      expect(result.exitCode, result.stderr).not.toBe(VERIFICATION_SURFACE_RULE.okExitCode);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(VERIFICATION_SURFACE_RULE.comparisonErrors.runAmbiguous);
      const tokens = diagnosticTokens(result.stderr);
      expect(tokens).toContain(
        `${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.run}${fixture.ambiguousRunToken}`,
      );
      expect(tokens).toContain(`${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.change}${fixture.change}`);
      expect(tokens).toContain(
        `${VERIFICATION_SURFACE_RULE.lookupDiagnosticFields.target}${expectedSearchedTarget}`,
      );
    }
  });
});
