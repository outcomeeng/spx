import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { NO_PROBLEMS_MESSAGE } from "@/commands/validation/literal";
import { VALIDATION_COMMAND_OUTPUT, VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { VALIDATION_RUNTIME_ANTI_MARKERS } from "@/commands/validation/runtime-diagnostics";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { typescriptValidationLanguage } from "@/validation/languages/typescript";
import { runValidationSubprocess } from "@testing/harnesses/validation/cli";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { HARNESS_TIMEOUT, PROJECT_FIXTURES, setupValidationFixture } from "@testing/harnesses/with-validation-env";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

interface SharedTypeScriptBoundaryFixtures {
  readonly cleanProjectDir: string;
  readonly typeErrorProjectDir: string;
}

let fixtures!: SharedTypeScriptBoundaryFixtures;
let workspaceRoot: string | undefined;

beforeAll(async () => {
  const root = await createTempDir("spx-ts-validation-boundary-");
  workspaceRoot = root;
  try {
    const [cleanProjectDir, typeErrorProjectDir] = await Promise.all([
      setupValidationFixture(PROJECT_FIXTURES.CLEAN_PROJECT, join(root, PROJECT_FIXTURES.CLEAN_PROJECT)),
      setupValidationFixture(PROJECT_FIXTURES.WITH_TYPE_ERRORS, join(root, PROJECT_FIXTURES.WITH_TYPE_ERRORS)),
    ]);
    fixtures = { cleanProjectDir, typeErrorProjectDir };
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

describe("TypeScript validation pipeline real-boundary scenarios", () => {
  it(
    "clean TypeScript product runs every registered TypeScript stage and exits zero",
    async () => {
      const result = await runValidationSubprocess(
        [validationCliDefinition.subcommands.all.commandName],
        { cwd: fixtures.cleanProjectDir, timeout: HARNESS_TIMEOUT },
      );

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.stdout).toContain(VALIDATION_COMMAND_OUTPUT.ESLINT_SUCCESS);
      expect(result.stdout).toContain(VALIDATION_COMMAND_OUTPUT.KNIP_DISABLED);
      expect(result.stdout).toContain(VALIDATION_COMMAND_OUTPUT.TYPESCRIPT_SUCCESS);
      expect(result.stdout).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_NONE_FOUND);
      expect(result.stdout).toContain(NO_PROBLEMS_MESSAGE);
      for (const stage of typescriptValidationLanguage.stages) {
        expect(result.stdout).toContain(stage.name);
      }
      const combinedOutput = `${result.stdout}${result.stderr}`;
      for (const antiMarker of Object.values(VALIDATION_RUNTIME_ANTI_MARKERS)) {
        expect(combinedOutput).not.toContain(antiMarker);
      }
    },
    HARNESS_TIMEOUT,
  );

  it(
    "failing TypeScript product reports every registered TypeScript stage and exits non-zero",
    async () => {
      const result = await runValidationSubprocess(
        [validationCliDefinition.subcommands.all.commandName],
        { cwd: fixtures.typeErrorProjectDir, timeout: HARNESS_TIMEOUT },
      );

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
      for (const stage of typescriptValidationLanguage.stages) {
        expect(result.stdout).toContain(stage.name);
      }
      const combinedOutput = `${result.stdout}${result.stderr}`;
      for (const antiMarker of Object.values(VALIDATION_RUNTIME_ANTI_MARKERS)) {
        expect(combinedOutput).not.toContain(antiMarker);
      }
    },
    HARNESS_TIMEOUT,
  );
});
