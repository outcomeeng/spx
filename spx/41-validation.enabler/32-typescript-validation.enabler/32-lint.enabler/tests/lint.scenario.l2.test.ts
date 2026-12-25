import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  formatTypeScriptAbsentSkipMessage,
  VALIDATION_COMMAND_OUTPUT,
  VALIDATION_EXIT_CODES,
  VALIDATION_STAGE_DISPLAY_NAMES,
} from "@/commands/validation/messages";
import { lintPolicyDebtCases, VALIDATION_LINT_POLICY_DATA } from "@testing/generators/validation/lint-policy";
import {
  createSharedLintBoundaryWorkspace,
  LINT_SUBPROCESS_TIMEOUT,
  observeEslintConfigLoadInWorkspace,
  observeLintSubprocessInWorkspace,
  observePolicyUnderHookGitVariablesInWorkspace,
  type SharedLintBoundaryWorkspace,
} from "@testing/harnesses/validation/lint-pipeline";
import { type FixtureName, PROJECT_FIXTURES } from "@testing/harnesses/with-validation-env";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

const lintBoundaryFixtures: readonly FixtureName[] = [
  PROJECT_FIXTURES.CLEAN_PROJECT,
];

const representativeDebtCase = lintPolicyDebtCases()[0];

let workspace: SharedLintBoundaryWorkspace;

beforeAll(async () => {
  workspace = await createSharedLintBoundaryWorkspace(lintBoundaryFixtures, [representativeDebtCase]);
}, VITEST_TEST_TIMEOUT);

afterAll(async () => {
  await workspace.dispose();
});

describe("lint validation real-boundary agreement", () => {
  it("reports an ESLint success verdict for a clean TypeScript product with a flat config", async () => {
    const result = await observeLintSubprocessInWorkspace(workspace, PROJECT_FIXTURES.CLEAN_PROJECT);

    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    expect(result.stdout).toContain(VALIDATION_COMMAND_OUTPUT.ESLINT_SUCCESS);
    expect(result.stdout).not.toContain(formatTypeScriptAbsentSkipMessage(VALIDATION_STAGE_DISPLAY_NAMES.ESLINT));
  }, LINT_SUBPROCESS_TIMEOUT);

  it("isolates hook Git variables and skips policy execution while loading eslint.config.ts", async () => {
    const [hookObservation, configLoadStdout] = await Promise.all([
      observePolicyUnderHookGitVariablesInWorkspace(workspace, representativeDebtCase.line),
      observeEslintConfigLoadInWorkspace(workspace, representativeDebtCase.line),
    ]);

    expect(hookObservation.policy.ok).toBe(true);
    expect(hookObservation.outerBranch).toBe(VALIDATION_LINT_POLICY_DATA.outerRepoBranch);
    expect(hookObservation.outerUserEmail).toBe(VALIDATION_LINT_POLICY_DATA.outerRepoUserEmail);
    expect(hookObservation.outerUserName).toBe(VALIDATION_LINT_POLICY_DATA.outerRepoUserName);
    expect(configLoadStdout).toContain(VALIDATION_LINT_POLICY_DATA.configLoadSuccessMarker);
  }, LINT_SUBPROCESS_TIMEOUT);
});
