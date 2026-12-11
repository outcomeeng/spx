import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  formatTypeScriptAbsentSkipMessage,
  VALIDATION_COMMAND_OUTPUT,
  VALIDATION_EXIT_CODES,
  VALIDATION_STAGE_DISPLAY_NAMES,
} from "@/commands/validation/messages";
import { VALIDATION_RUNTIME_ANTI_MARKERS } from "@/commands/validation/runtime-diagnostics";
import { SPEC_TREE_CASE_TITLE } from "@testing/generators/spec-tree/spec-tree";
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
  PROJECT_FIXTURES.PYTHON_PROJECT,
  PROJECT_FIXTURES.BARE_PROJECT,
  PROJECT_FIXTURES.TYPESCRIPT_NO_ESLINT,
];

const debtCases = lintPolicyDebtCases();

let workspace: SharedLintBoundaryWorkspace;

beforeAll(async () => {
  workspace = await createSharedLintBoundaryWorkspace(lintBoundaryFixtures, debtCases);
}, VITEST_TEST_TIMEOUT);

afterAll(async () => {
  await workspace.dispose();
});

describe("lint validation subprocess", () => {
  it("reports an ESLint success verdict for a clean TypeScript product with a flat config", async () => {
    const result = await observeLintSubprocessInWorkspace(workspace, PROJECT_FIXTURES.CLEAN_PROJECT);

    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    expect(result.stdout).toContain(VALIDATION_COMMAND_OUTPUT.ESLINT_SUCCESS);
    expect(result.stdout).not.toContain(formatTypeScriptAbsentSkipMessage(VALIDATION_STAGE_DISPLAY_NAMES.ESLINT));
  }, LINT_SUBPROCESS_TIMEOUT);

  it("reports an explicit skip and no npx install prompt for a Python product", async () => {
    const result = await observeLintSubprocessInWorkspace(workspace, PROJECT_FIXTURES.PYTHON_PROJECT);

    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    expect(result.stdout).toContain(formatTypeScriptAbsentSkipMessage(VALIDATION_STAGE_DISPLAY_NAMES.ESLINT));
    expect(`${result.stdout}${result.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
    expect(`${result.stdout}${result.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
  }, LINT_SUBPROCESS_TIMEOUT);

  it("reports an explicit skip and no npx install prompt for a product with no language marker", async () => {
    const result = await observeLintSubprocessInWorkspace(workspace, PROJECT_FIXTURES.BARE_PROJECT);

    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    expect(result.stdout).toContain(formatTypeScriptAbsentSkipMessage(VALIDATION_STAGE_DISPLAY_NAMES.ESLINT));
    expect(`${result.stdout}${result.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
    expect(`${result.stdout}${result.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
  }, LINT_SUBPROCESS_TIMEOUT);

  it(
    "reports a missing config error and no npx install prompt for a TypeScript product without an ESLint flat config",
    async () => {
      const result = await observeLintSubprocessInWorkspace(workspace, PROJECT_FIXTURES.TYPESCRIPT_NO_ESLINT);

      expect(result.exitCode).not.toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(`${result.stdout}${result.stderr}`).toContain(VALIDATION_COMMAND_OUTPUT.ESLINT_MISSING_CONFIG);
      expect(`${result.stdout}${result.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
      expect(`${result.stdout}${result.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
    },
    LINT_SUBPROCESS_TIMEOUT,
  );
});

describe("repository lint-debt manifest policy real-process boundaries", () => {
  it.each(debtCases)(
    `keeps nested Git commands inside the fixture under hook Git variables, ${SPEC_TREE_CASE_TITLE}`,
    async (debtCase) => {
      const observation = await observePolicyUnderHookGitVariablesInWorkspace(workspace, debtCase.line);

      expect(observation.policy.ok).toBe(true);
      expect(observation.outerBranch).toBe(VALIDATION_LINT_POLICY_DATA.outerRepoBranch);
      expect(observation.outerUserEmail).toBe(VALIDATION_LINT_POLICY_DATA.outerRepoUserEmail);
      expect(observation.outerUserName).toBe(VALIDATION_LINT_POLICY_DATA.outerRepoUserName);
    },
    LINT_SUBPROCESS_TIMEOUT,
  );

  it.each(debtCases)(
    `never runs the policy while loading eslint.config.ts, ${SPEC_TREE_CASE_TITLE}`,
    async (debtCase) => {
      const stdout = await observeEslintConfigLoadInWorkspace(workspace, debtCase.line);

      expect(stdout).toContain(VALIDATION_LINT_POLICY_DATA.configLoadSuccessMarker);
    },
    LINT_SUBPROCESS_TIMEOUT,
  );
});
