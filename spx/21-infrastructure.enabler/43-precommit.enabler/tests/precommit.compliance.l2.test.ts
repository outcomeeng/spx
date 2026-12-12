import { describe, expect, it } from "vitest";

import { GIT_TEST_OUTPUT } from "@testing/harnesses/git-test-constants";
import {
  inspectCommitBoundaryHooks,
  inspectLifecycleHookGates,
  LEFTHOOK_EXPECTED_COMMANDS,
  LEFTHOOK_EXPECTED_GATES,
  readProductLefthookConfig,
} from "@testing/harnesses/precommit/hook-install";
import { observeGitHarnessGithubActionsEnv } from "@testing/harnesses/precommit/subprocess-env";

describe("Compliance L2: precommit repository hooks and subprocess environment", () => {
  it("verifies repository lefthook.yml avoids commit-boundary validation hooks and routes lifecycle hooks through gates", async () => {
    const config = await readProductLefthookConfig();
    const commitBoundary = inspectCommitBoundaryHooks(config);
    const lifecycle = inspectLifecycleHookGates(config);

    expect(commitBoundary.hasPreCommitSection).toBe(false);
    expect(commitBoundary.prePushValidationFragmentsFound).toEqual([]);
    expect(lifecycle.postMergeCommands).toEqual([LEFTHOOK_EXPECTED_COMMANDS.REBUILD_DIST]);
    expect(lifecycle.postRewriteCommands).toEqual([LEFTHOOK_EXPECTED_COMMANDS.REBUILD_DIST]);
    expect(lifecycle.postCheckoutCommands).toEqual([LEFTHOOK_EXPECTED_COMMANDS.INSTALL_DEPS]);
    expect(lifecycle.postMergeRun).toContain(LEFTHOOK_EXPECTED_GATES.MAIN_CHECKOUT_GATE);
    expect(lifecycle.postRewriteRun).toContain(LEFTHOOK_EXPECTED_GATES.MAIN_CHECKOUT_GATE);
    expect(lifecycle.postCheckoutRun).toContain(LEFTHOOK_EXPECTED_GATES.DEPS_INSTALL_GATE);
    expect(lifecycle.postCheckoutRun).toContain(LEFTHOOK_EXPECTED_GATES.FROZEN_LOCKFILE_INSTALL);
  });

  it("strips GITHUB_ACTIONS from subprocesses run through the precommit git harness", async () => {
    const observedEnv = await observeGitHarnessGithubActionsEnv();

    expect(observedEnv).toBe(GIT_TEST_OUTPUT.MISSING_ENV_VALUE);
  });
});
