import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VALIDATION_COMMAND_OUTPUT, VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { runValidationSubprocess } from "@testing/harnesses/validation/cli";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { HARNESS_TIMEOUT, PROJECT_FIXTURES, setupValidationFixture } from "@testing/harnesses/with-validation-env";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

interface SharedCircularBoundaryFixtures {
  readonly cleanProjectDir: string;
  readonly circularProjectDir: string;
}

let fixtures!: SharedCircularBoundaryFixtures;
let workspaceRoot: string | undefined;

beforeAll(async () => {
  const root = await createTempDir("spx-circular-deps-boundary-");
  workspaceRoot = root;
  try {
    const [cleanProjectDir, circularProjectDir] = await Promise.all([
      setupValidationFixture(PROJECT_FIXTURES.CLEAN_PROJECT, join(root, PROJECT_FIXTURES.CLEAN_PROJECT)),
      setupValidationFixture(PROJECT_FIXTURES.WITH_CIRCULAR_DEPS, join(root, PROJECT_FIXTURES.WITH_CIRCULAR_DEPS)),
    ]);
    fixtures = { cleanProjectDir, circularProjectDir };
  } catch (error) {
    workspaceRoot = undefined;
    await removeTempDir(root);
    throw error;
  }
}, VITEST_TEST_TIMEOUT);

afterAll(async () => {
  if (workspaceRoot !== undefined) {
    await removeTempDir(workspaceRoot);
  }
});

describe("spx validation circular — real-boundary scenarios", () => {
  it(
    "packaged CLI routes validation circular to dependency-cruiser and exits zero on a clean project",
    { timeout: HARNESS_TIMEOUT },
    async () => {
      const result = await runValidationSubprocess(
        [validationCliDefinition.subcommands.circular.commandName],
        { cwd: fixtures.cleanProjectDir },
      );

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.stdout).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_NONE_FOUND);
      expect(result.stdout).not.toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_FOUND);
    },
  );

  it(
    "packaged CLI reports real circular dependencies and exits non-zero",
    { timeout: HARNESS_TIMEOUT },
    async () => {
      const result = await runValidationSubprocess(
        [validationCliDefinition.subcommands.circular.commandName],
        { cwd: fixtures.circularProjectDir },
      );

      expect(result.exitCode).not.toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.stderr).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_FOUND);
      expect(result.stderr).toContain(VALIDATION_PIPELINE_DATA.circularOutput.DETAIL_A_TO_B);
    },
  );
});
