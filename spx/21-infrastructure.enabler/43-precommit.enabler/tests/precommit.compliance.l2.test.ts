import {
  assertLefthookConfigAvoidsCommitBoundaryValidationHooks,
  assertLefthookConfigRoutesLifecycleHooksThroughGates,
} from "@testing/harnesses/precommit/hook-install";
import { assertGitHarnessStripsGithubActionsReporterEnv } from "@testing/harnesses/precommit/subprocess-env";
import { describe, expect, it } from "vitest";

describe("Compliance L2: precommit repository hooks and subprocess environment", () => {
  it("declares no product pre-commit hook or validation-heavy pre-push hook", async () => {
    await expect(assertLefthookConfigAvoidsCommitBoundaryValidationHooks()).resolves.toBeUndefined();
  });

  it("routes checkout, merge, and rewrite hooks through their tested gates", async () => {
    await expect(assertLefthookConfigRoutesLifecycleHooksThroughGates()).resolves.toBeUndefined();
  });

  it("strips GITHUB_ACTIONS from subprocesses run through the precommit git harness", async () => {
    await expect(assertGitHarnessStripsGithubActionsReporterEnv()).resolves.toBeUndefined();
  });
});
