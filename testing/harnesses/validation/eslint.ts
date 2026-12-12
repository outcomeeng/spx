import type { Linter } from "eslint";
import { ESLint } from "eslint";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { LINT_POLICY_MANIFESTS, parseLintPolicyManifest } from "@/validation/lint-policy-constants";
import { MIRROR_RULES } from "@eslint-rules/offline-mirror";
import type { ValidationLintDebtManifestEntries } from "@testing/generators/validation/ast-enforcement";

// The validation harness lints virtual text through `lintText`, which cannot
// satisfy the type-aware project service the production mirror enables. Disable
// the mirror for the harness instance so the syntactic custom rules under test
// still run; type-aware enforcement is covered by the code-quality node tests.
const SYNTACTIC_MIRROR_OVERRIDE: Linter.Config = {
  languageOptions: { parserOptions: { projectService: false } },
  rules: Object.fromEntries(
    Object.keys(MIRROR_RULES).map((rule): [string, Linter.RuleEntry] => [
      rule,
      "off",
    ]),
  ),
};

const REPO_ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../..");

export function readLintDebtManifestEntries(): ValidationLintDebtManifestEntries {
  const readManifest = (
    manifest: (typeof LINT_POLICY_MANIFESTS)[keyof typeof LINT_POLICY_MANIFESTS],
  ): readonly string[] =>
    parseLintPolicyManifest(
      readFileSync(join(REPO_ROOT, manifest.file), "utf-8"),
      manifest.file,
      manifest.key,
    );

  return {
    testLintDebtNodes: readManifest(LINT_POLICY_MANIFESTS.TEST_LINT_DEBT_NODES),
    testOwnedConstantDebtNodes: readManifest(LINT_POLICY_MANIFESTS.TEST_OWNED_CONSTANT_DEBT_NODES),
  };
}

export interface ValidationLintTextCase {
  readonly code: string;
  readonly filePath: string;
  readonly ruleId: string;
}

export function createValidationEslint(): ESLint {
  return new ESLint({
    cwd: process.cwd(),
    overrideConfig: [SYNTACTIC_MIRROR_OVERRIDE],
  });
}

export async function lintValidationText(
  eslint: ESLint,
  testCase: Omit<ValidationLintTextCase, "ruleId">,
): Promise<ESLint.LintResult> {
  const result = (await eslint.lintText(testCase.code, { filePath: testCase.filePath })).at(0);
  if (result === undefined) {
    throw new Error(testCase.filePath);
  }
  return result;
}

export function messagesForRule(
  result: ESLint.LintResult,
  ruleId: string,
): Array<ESLint.LintResult["messages"][number]> {
  return result.messages.filter((message) => message.ruleId === ruleId);
}
