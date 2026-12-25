import { describe } from "vitest";

import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryLevel1LintScenario } from "@testing/generators/test-environment/level-1-lint";
import { runLevel1LintRuleTester } from "@testing/harnesses/test-environment/level-1-lint";

describe("level-1 lint rule", () => {
  runLevel1LintRuleTester(sampleGeneratedValue(arbitraryLevel1LintScenario()));
});
