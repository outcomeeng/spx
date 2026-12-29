/**
 * Level 2 ESLint harness for verifying the verification-handler and spec-tree
 * import boundaries against the product's real `eslint.config.ts`.
 *
 * @module testing/harnesses/verify/lint-boundary
 */

import type { Linter } from "eslint";
import { ESLint } from "eslint";
import { resolve } from "node:path";

import { MIRROR_RULES } from "@eslint-rules/offline-mirror";
import { PRODUCT_ROOT } from "@testing/harnesses/constants";

const ESLINT_ERROR_SEVERITY: Linter.Severity = 2;

// `lintText` evaluates synthetic snippets at product paths outside the TypeScript
// project service's file set, so type-aware mirror rules are disabled on this
// instance while every syntactic rule in `eslint.config.ts` — including the
// composed `no-restricted-imports` boundaries — runs unchanged.
const SYNTACTIC_PRODUCT_OVERRIDE: Linter.Config = {
  languageOptions: { parserOptions: { projectService: false } },
  rules: Object.fromEntries(
    Object.keys(MIRROR_RULES).map((rule): [string, Linter.RuleEntry] => [rule, "off"]),
  ),
};

/** One error-severity ESLint diagnostic observed when linting a synthetic snippet. */
export interface VerificationLintErrorObservation {
  readonly ruleId: string | null;
  readonly line: number;
  readonly message: string;
}

/** Create one ESLint instance backed by the product's real `eslint.config.ts`. */
export function createProductVerificationEslint(): ESLint {
  return new ESLint({ cwd: PRODUCT_ROOT, overrideConfig: [SYNTACTIC_PRODUCT_OVERRIDE] });
}

/**
 * Lint `sourceText` with the real-config `ESLint` instance as though it lived at
 * `productPath` and return every error-severity diagnostic.
 */
export async function observeVerificationLintErrors(
  eslint: ESLint,
  sourceText: string,
  productPath: string,
): Promise<readonly VerificationLintErrorObservation[]> {
  const result = (await eslint.lintText(sourceText, {
    filePath: resolve(PRODUCT_ROOT, productPath),
  })).at(0);
  if (result === undefined) throw new Error(productPath);
  return result.messages
    .filter((message) => message.fatal === true || message.severity === ESLINT_ERROR_SEVERITY)
    .map(({ ruleId, line, message }) => ({ ruleId, line, message }));
}
