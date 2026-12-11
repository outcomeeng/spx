import type { Linter } from "eslint";
import { ESLint } from "eslint";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

import { readTypeScriptExcludeGlobs } from "@/validation/eslint-config-exclusions";
import { LINT_POLICY_MANIFESTS, parseLintPolicyManifest } from "@/validation/lint-policy-constants";
import { MIRROR_RULES } from "@eslint-rules/offline-mirror";
import { MINIMAL_SPEC_TREE_CONFIG } from "@testing/generators/config/config";
import {
  validationConfigSeverityScenarios,
  type ValidationLintDebtManifestEntries,
  validationLintScenarios,
  validationRuleRegistrationCases,
  validationTypeScriptExclusionsScenario,
} from "@testing/generators/validation/ast-enforcement";
import { withTestEnv } from "@testing/harnesses/spec-tree/spec-tree";
import { severityOf } from "@testing/harnesses/validation/rule-tester";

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

function readLintDebtManifestEntries(): ValidationLintDebtManifestEntries {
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

export function registerValidationEslintIntegrationTests(): void {
  const lintDebtManifests = readLintDebtManifestEntries();
  describe("ESLint rules integration", () => {
    let eslint: ESLint;

    beforeAll(() => {
      eslint = createValidationEslint();
    });

    describe("plugin registration", () => {
      for (const testCase of validationRuleRegistrationCases()) {
        it(testCase.title, async () => {
          const config = await eslint.calculateConfigForFile(testCase.filePath);
          for (const ruleId of testCase.ruleIds) expect(config.rules).toHaveProperty(ruleId);
        });
      }
    });

    const configSeverityScenarios = validationConfigSeverityScenarios(lintDebtManifests);
    if (configSeverityScenarios.length > 0) {
      describe("configured severity", () => {
        for (const testCase of configSeverityScenarios) {
          it(testCase.title, async () => {
            const config = await eslint.calculateConfigForFile(testCase.filePath);
            for (const expectation of testCase.expectations) {
              expect(severityOf(config.rules[expectation.ruleId])).toBe(expectation.severity);
            }
          });
        }
      });
    }

    describe("production lint behavior", () => {
      for (const testCase of validationLintScenarios(lintDebtManifests)) {
        it(testCase.title, async () => {
          const result = await lintValidationText(eslint, testCase);
          for (const expectation of testCase.expectations) {
            const messages = messagesForRule(result, expectation.ruleId);
            expect(messages).toHaveLength(expectation.count);
            if (expectation.severity !== undefined) {
              for (const message of messages) expect(message.severity).toBe(expectation.severity);
            }
          }
        });
      }
    });

    describe("TypeScript config exclusions", () => {
      it("fails loudly when the configured TypeScript config cannot be read", () => {
        const testCase = validationTypeScriptExclusionsScenario();
        expect(() => readTypeScriptExcludeGlobs(testCase.missingConfigFile)).toThrow(testCase.missingConfigFile);
      });

      it("reads exclusions through relative TypeScript config extends", async () => {
        const testCase = validationTypeScriptExclusionsScenario();
        await withTestEnv(MINIMAL_SPEC_TREE_CONFIG, async ({ productDir, writeRaw }) => {
          await writeRaw(testCase.baseConfigFile, JSON.stringify(testCase.baseConfig));
          await writeRaw(testCase.childConfigFile, JSON.stringify(testCase.childConfig));
          expect(readTypeScriptExcludeGlobs(join(productDir, testCase.childConfigFile))).toEqual(
            expect.arrayContaining([...testCase.expectedGlobs]),
          );
        });
      });

      it("reads exclusions through package TypeScript config extends", async () => {
        const testCase = validationTypeScriptExclusionsScenario();
        await withTestEnv(MINIMAL_SPEC_TREE_CONFIG, async ({ productDir, writeRaw }) => {
          await writeRaw(testCase.packageConfigFile, JSON.stringify(testCase.packageConfig));
          await writeRaw(testCase.packageManifestFile, JSON.stringify(testCase.packageManifest));
          await writeRaw(testCase.childConfigFile, JSON.stringify(testCase.packageChildConfig));
          expect(readTypeScriptExcludeGlobs(join(productDir, testCase.childConfigFile))).toEqual(
            expect.arrayContaining([...testCase.expectedPackageGlobs]),
          );
        });
      });
    });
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
