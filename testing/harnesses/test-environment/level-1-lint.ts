/**
 * Harness that runs the level-1 lint rule through ESLint's rule tester over a scenario whose
 * `testing/` modules the rule reads from memory.
 *
 * @module harnesses/test-environment/level-1-lint
 */

import { RuleTester } from "eslint";
import tseslint from "typescript-eslint";
import { describe, it } from "vitest";

import {
  createLevel1InMemoryRule,
  level1ReachVia,
  LEVEL_1_IN_MEMORY_RULE_NAME,
  LEVEL_1_OUTSIDE_MEMORY_MESSAGE_ID,
} from "@eslint-rules/level-1-in-memory";
import type { Level1LintCase, Level1LintScenario } from "@testing/generators/test-environment/level-1-lint";

const RULE_TESTER_ECMA_VERSION = 2022;
const MODULE_SOURCE_TYPE = "module";

/** Registers one rule-tester case for each valid and invalid case of the scenario. */
export function runLevel1LintRuleTester(scenario: Level1LintScenario): void {
  RuleTester.describe = describe;
  RuleTester.it = it;
  const tester = new RuleTester({
    languageOptions: {
      ecmaVersion: RULE_TESTER_ECMA_VERSION,
      sourceType: MODULE_SOURCE_TYPE,
      parser: tseslint.parser,
    },
  });
  const rule = createLevel1InMemoryRule((path) => scenario.modules.get(path), { productDir: scenario.productDir });
  tester.run(LEVEL_1_IN_MEMORY_RULE_NAME, rule, {
    valid: scenario.valid.map(({ name, filename, code }) => ({ name, filename, code })),
    invalid: scenario.invalid.map(({ name, filename, code, reach }) => ({
      name,
      filename,
      code,
      errors: [{ messageId: LEVEL_1_OUTSIDE_MEMORY_MESSAGE_ID, data: expectedData(reach) }],
    })),
  });
}

function expectedData(reach: Level1LintCase["reach"]): Record<string, string> | undefined {
  return reach === undefined
    ? undefined
    : { boundary: reach.boundary, source: reach.source, via: level1ReachVia(reach.via) };
}
