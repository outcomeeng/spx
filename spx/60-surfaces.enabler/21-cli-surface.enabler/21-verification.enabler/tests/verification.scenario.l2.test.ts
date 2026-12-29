import type { ESLint } from "eslint";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { compareAsciiStrings } from "@/lib/state-store";
import { SPEC_TREE_BOUNDARY_MESSAGE } from "@eslint-rules/spec-tree-boundary";
import { VERIFICATION_HANDLER_BOUNDARY_FIXTURE } from "@testing/fixtures/verify/verification-handler-boundary";
import { VERIFICATION_SURFACE_RULE } from "@testing/fixtures/verify/verification-surface";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  type BuiltVerificationRunsFixture,
  createBuiltVerificationRunsFixture,
} from "@testing/harnesses/verify/built-cli";
import { parseChangeRunsReport, parseRunComparisonReport } from "@testing/harnesses/verify/change-runs";
import {
  createProductVerificationEslint,
  observeVerificationLintErrors,
} from "@testing/harnesses/verify/lint-boundary";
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

describe("verification handler and spec-tree import boundaries against real eslint.config.ts", () => {
  let eslint: ESLint;

  beforeAll(() => {
    eslint = createProductVerificationEslint();
  });

  it("no-top-level-verb: rejects verification-handler imports from any other CLI descriptor or command module while allowing src/interfaces/cli/verify.ts and the handler folders", async () => {
    const stem = sampleGeneratedValue(arbitraryDomainLiteral());
    const otherCliPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.cliDirPrefix}${stem}.ts`;
    const binScriptPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.binDirPrefix}${stem}.js`;
    const repoScriptPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.scriptsDirPrefix}${stem}.ts`;
    const otherCommandRootPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.commandsDirPrefix}${stem}.ts`;
    const otherCommandNestedPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.commandsDirPrefix}${stem}/${stem}.ts`;
    const verifyHandlerPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.verifyCommandsDirPrefix}${stem}.ts`;
    const execHandlerPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.verificationExecDirPrefix}${stem}.ts`;

    const rejectedImportCases: readonly (readonly [string, string])[] = [
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.verifyHandlerAliasImport, otherCliPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.verificationExecBarrelImport, otherCliPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.verificationExecSubmoduleImport, otherCliPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.dotSegmentVerifyImport, otherCliPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.dotDotSegmentVerifyImport, otherCliPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.typeOnlyVerifyImport, otherCliPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.reExportNamedVerify, otherCliPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.reExportAllVerificationExec, otherCliPath],
      [
        VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.cliEntryRelativeVerifyImport,
        VERIFICATION_HANDLER_BOUNDARY_FIXTURE.cliEntryPath,
      ],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.verifyHandlerAliasImport, binScriptPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.verifyHandlerAliasImport, repoScriptPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.verifyHandlerAliasImport, otherCommandRootPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.verifyHandlerAliasImport, otherCommandNestedPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.relativeSiblingVerifyImport, otherCommandNestedPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.relativeDotSiblingVerifyImport, otherCommandNestedPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.relativeSiblingVerificationExecImport, otherCommandNestedPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.relativeDirectVerifyImport, otherCommandRootPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.relativeDirectVerificationExecImport, otherCommandRootPath],
    ];
    for (const [sourceText, productPath] of rejectedImportCases) {
      const errors = await observeVerificationLintErrors(eslint, sourceText, productPath);
      expect(errors.map((error) => error.ruleId)).toEqual([VERIFICATION_HANDLER_BOUNDARY_FIXTURE.ruleId]);
    }

    const rejectedDynamicCases: readonly (readonly [string, string])[] = [
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.dynamicVerifyImport, otherCliPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.tsImportTypeVerify, otherCliPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.dynamicRelativeVerifyImport, otherCommandNestedPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.tsImportTypeRelativeVerify, otherCommandNestedPath],
    ];
    for (const [sourceText, productPath] of rejectedDynamicCases) {
      const errors = await observeVerificationLintErrors(eslint, sourceText, productPath);
      expect(errors.map((error) => error.ruleId)).toEqual([VERIFICATION_HANDLER_BOUNDARY_FIXTURE.syntaxRuleId]);
    }

    const allowedCases: readonly (readonly [string, string])[] = [
      [
        VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.bothVerifyAndExecImports,
        VERIFICATION_HANDLER_BOUNDARY_FIXTURE.allowedCliDescriptorPath,
      ],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.bothVerifyAndExecImports, verifyHandlerPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.relativeSiblingVerificationExecImport, verifyHandlerPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.bothVerifyAndExecImports, execHandlerPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.relativeSiblingVerifyImport, execHandlerPath],
      [
        VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.cliRegistryRelativeDescriptorImport,
        VERIFICATION_HANDLER_BOUNDARY_FIXTURE.cliRegistryPath,
      ],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.publicDomainAndSpecTreeImport, otherCliPath],
    ];
    for (const [sourceText, productPath] of allowedCases) {
      expect(await observeVerificationLintErrors(eslint, sourceText, productPath)).toEqual([]);
    }
  });

  it("no-top-level-verb: preserves the spec-tree internal import boundary and syntax rules on every scope covered by the verification-handler boundary", async () => {
    const stem = sampleGeneratedValue(arbitraryDomainLiteral());
    const otherCliPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.cliDirPrefix}${stem}.ts`;
    const otherCommandRootPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.commandsDirPrefix}${stem}.ts`;
    const otherCommandNestedPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.commandsDirPrefix}${stem}/${stem}.ts`;
    const verifyHandlerPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.verifyCommandsDirPrefix}${stem}.ts`;
    const execHandlerPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.verificationExecDirPrefix}${stem}.ts`;
    const libRootPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.libDirPrefix}${stem}.ts`;
    const libNestedPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.libDirPrefix}${stem}/${stem}.ts`;
    const specTreeInternalPath = `${VERIFICATION_HANDLER_BOUNDARY_FIXTURE.specTreeLibraryDirPrefix}${stem}.ts`;

    const bothViolations = await observeVerificationLintErrors(
      eslint,
      VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.bothBoundariesViolated,
      otherCliPath,
    );
    expect(bothViolations.map(({ ruleId, line }) => ({ ruleId, line }))).toEqual([
      { ruleId: VERIFICATION_HANDLER_BOUNDARY_FIXTURE.ruleId, line: 1 },
      { ruleId: VERIFICATION_HANDLER_BOUNDARY_FIXTURE.ruleId, line: 2 },
    ]);
    expect(bothViolations[0]?.message).not.toContain(SPEC_TREE_BOUNDARY_MESSAGE);
    expect(bothViolations[1]?.message).toContain(SPEC_TREE_BOUNDARY_MESSAGE);

    const preservedSpecTreeCases: readonly (readonly [string, string])[] = [
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.specTreeInternalAliasImport, otherCliPath],
      [
        VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.specTreeInternalAliasImport,
        VERIFICATION_HANDLER_BOUNDARY_FIXTURE.allowedCliDescriptorPath,
      ],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.specTreeInternalAliasImport, verifyHandlerPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.specTreeInternalAliasImport, execHandlerPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.specTreeInternalAliasImport, otherCommandRootPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.specTreeInternalAliasImport, otherCommandNestedPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.specTreeRelativeDirectImport, libRootPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.specTreeRelativeSiblingImport, libNestedPath],
    ];
    for (const [sourceText, productPath] of preservedSpecTreeCases) {
      const errors = await observeVerificationLintErrors(eslint, sourceText, productPath);
      expect(errors.map((error) => error.ruleId)).toEqual([VERIFICATION_HANDLER_BOUNDARY_FIXTURE.ruleId]);
      expect(errors[0]?.message).toContain(SPEC_TREE_BOUNDARY_MESSAGE);
    }

    const libHandlerViolations: readonly (readonly [string, string])[] = [
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.verifyHandlerAliasImport, libRootPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.verifyHandlerAliasImport, libNestedPath],
      [VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.verifyHandlerAliasImport, specTreeInternalPath],
    ];
    for (const [sourceText, productPath] of libHandlerViolations) {
      const errors = await observeVerificationLintErrors(eslint, sourceText, productPath);
      expect(errors.map((error) => error.ruleId)).toEqual([VERIFICATION_HANDLER_BOUNDARY_FIXTURE.ruleId]);
      expect(errors[0]?.message).not.toContain(SPEC_TREE_BOUNDARY_MESSAGE);
    }

    const enumErrors = await observeVerificationLintErrors(
      eslint,
      VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.enumSyntaxViolation,
      otherCliPath,
    );
    expect(enumErrors.map((error) => error.ruleId)).toEqual([VERIFICATION_HANDLER_BOUNDARY_FIXTURE.syntaxRuleId]);

    expect(
      await observeVerificationLintErrors(
        eslint,
        VERIFICATION_HANDLER_BOUNDARY_FIXTURE.sources.specTreeInternalAliasImport,
        specTreeInternalPath,
      ),
    ).toEqual([]);
  });
});
