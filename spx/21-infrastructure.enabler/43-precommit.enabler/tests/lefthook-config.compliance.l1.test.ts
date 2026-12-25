import { describe, expect, it } from "vitest";

import {
  createSampleCompliantLefthookYaml,
  createSamplePreCommitLefthookYaml,
  createSampleSonarCommitBoundaryLefthookYaml,
  createSampleValidationPrePushLefthookYaml,
  inspectCommitBoundaryHooks,
  inspectLifecycleHookGates,
  LEFTHOOK_EXPECTED_COMMANDS,
  LEFTHOOK_EXPECTED_GATES,
  parseLefthookConfig,
} from "@testing/harnesses/precommit/lefthook-config-rules";

describe("Compliance L1: lefthook configuration hook-rule evaluation", () => {
  it("accepts a lifecycle-only configuration routed through main-checkout and deps-install gates", () => {
    const config = parseLefthookConfig(createSampleCompliantLefthookYaml());
    const commitBoundary = inspectCommitBoundaryHooks(config);
    const lifecycle = inspectLifecycleHookGates(config);

    expect(commitBoundary.hasPreCommitSection).toBe(false);
    expect(commitBoundary.prePushValidationFragmentsFound).toEqual([]);
    expect(commitBoundary.sonarCloudCommitBoundaryFragmentsFound).toEqual([]);
    expect(lifecycle.postMergeCommands).toEqual([LEFTHOOK_EXPECTED_COMMANDS.REBUILD_DIST]);
    expect(lifecycle.postRewriteCommands).toEqual([LEFTHOOK_EXPECTED_COMMANDS.REBUILD_DIST]);
    expect(lifecycle.postCheckoutCommands).toEqual([LEFTHOOK_EXPECTED_COMMANDS.INSTALL_DEPS]);
    expect(lifecycle.postMergeRun).toContain(LEFTHOOK_EXPECTED_GATES.MAIN_CHECKOUT_GATE);
    expect(lifecycle.postRewriteRun).toContain(LEFTHOOK_EXPECTED_GATES.MAIN_CHECKOUT_GATE);
    expect(lifecycle.postCheckoutRun).toContain(LEFTHOOK_EXPECTED_GATES.DEPS_INSTALL_GATE);
    expect(lifecycle.postCheckoutRun).toContain(LEFTHOOK_EXPECTED_GATES.FROZEN_LOCKFILE_INSTALL);
  });

  it("flags a configuration that declares a pre-commit hook section", () => {
    const config = parseLefthookConfig(createSamplePreCommitLefthookYaml());
    const commitBoundary = inspectCommitBoundaryHooks(config);

    expect(commitBoundary.hasPreCommitSection).toBe(true);
  });

  it("flags a configuration whose pre-push hook runs full build or validation commands", () => {
    const config = parseLefthookConfig(createSampleValidationPrePushLefthookYaml());
    const commitBoundary = inspectCommitBoundaryHooks(config);

    expect(commitBoundary.prePushValidationFragmentsFound.length).toBeGreaterThan(0);
  });

  it("flags a configuration whose commit-boundary hook references SonarCloud synchronization", () => {
    const config = parseLefthookConfig(createSampleSonarCommitBoundaryLefthookYaml());
    const commitBoundary = inspectCommitBoundaryHooks(config);

    expect(commitBoundary.sonarCloudCommitBoundaryFragmentsFound.length).toBeGreaterThan(0);
  });

  it("reports missing lifecycle hook gates when post-merge, post-rewrite, or post-checkout hooks are absent", () => {
    const config = parseLefthookConfig(createSamplePreCommitLefthookYaml());
    const lifecycle = inspectLifecycleHookGates(config);

    expect(lifecycle.postMergeCommands).toEqual([]);
    expect(lifecycle.postRewriteCommands).toEqual([]);
    expect(lifecycle.postCheckoutCommands).toEqual([]);
    expect(lifecycle.postMergeRun).toBeUndefined();
    expect(lifecycle.postRewriteRun).toBeUndefined();
    expect(lifecycle.postCheckoutRun).toBeUndefined();
  });
});
