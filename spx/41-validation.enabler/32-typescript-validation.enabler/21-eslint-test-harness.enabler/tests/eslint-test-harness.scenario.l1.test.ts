import { builtinRules } from "eslint/use-at-your-own-risk";
import { describe, expect, it } from "vitest";

import noBareStringUnions from "@eslint-rules/no-bare-string-unions";
import noDeepRelativeImports from "@eslint-rules/no-deep-relative-imports";
import {
  astBareStringUnionRun,
  astDeepRelativeImportRun,
  astRestrictedSyntaxRuns,
  runWithWrongCase,
  UNEXPECTED_REPORT_MESSAGE,
} from "@testing/generators/validation/ast-enforcement";
import {
  createValidationRuleTester,
  installValidationRuleTesterHooks,
  runValidationBuiltinRuleTester,
  runValidationRuleTester,
  runValidationRuleTesterWith,
  runValidationRuleTesterWithoutParser,
  validationBuiltinRule,
} from "@testing/harnesses/validation/rule-tester";

installValidationRuleTesterHooks();

describe("eslint rule-tester harness — runners", () => {
  it("drives parser-backed rules through fresh and explicit testers", () => {
    const run = { ...astBareStringUnionRun(), rule: noBareStringUnions };
    expect(() => runValidationRuleTester(run)).not.toThrow();
    expect(() => runValidationRuleTesterWith(createValidationRuleTester(), run)).not.toThrow();
  });

  it("drives a parser-free rule through the parser-free tester", () => {
    expect(() =>
      runValidationRuleTesterWithoutParser({
        ...astDeepRelativeImportRun(),
        rule: noDeepRelativeImports,
      })
    ).not.toThrow();
  });

  it("drives resolved builtin rule runs through the builtin tester", () => {
    const runs = astRestrictedSyntaxRuns();
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs) expect(() => runValidationBuiltinRuleTester(run)).not.toThrow();
  });

  it("throws from the fresh, the explicit and the parser-free tester when one case is wrong", () => {
    const parsed = runWithWrongCase({ ...astBareStringUnionRun(), rule: noBareStringUnions });
    const parserFree = runWithWrongCase({ ...astDeepRelativeImportRun(), rule: noDeepRelativeImports });
    expect(() => runValidationRuleTester(parsed)).toThrow(UNEXPECTED_REPORT_MESSAGE);
    expect(() => runValidationRuleTesterWith(createValidationRuleTester(), parsed)).toThrow(UNEXPECTED_REPORT_MESSAGE);
    expect(() => runValidationRuleTesterWithoutParser(parserFree)).toThrow(UNEXPECTED_REPORT_MESSAGE);
  });

  it("throws from the builtin tester when one case of a run is wrong", () => {
    for (const run of astRestrictedSyntaxRuns()) {
      expect(() => runValidationBuiltinRuleTester(runWithWrongCase(run))).toThrow(UNEXPECTED_REPORT_MESSAGE);
    }
  });
});

describe("eslint rule-tester harness — builtin resolution", () => {
  it("resolves registered builtins and rejects unregistered names", () => {
    const firstRun = astRestrictedSyntaxRuns().at(0);
    if (firstRun === undefined) throw new Error("restricted syntax runs are empty");
    expect(validationBuiltinRule(firstRun.ruleName)).toBe(builtinRules.get(firstRun.ruleName));
    expect(() => validationBuiltinRule(`${firstRun.ruleName}.unregistered`)).toThrow();
  });
});
