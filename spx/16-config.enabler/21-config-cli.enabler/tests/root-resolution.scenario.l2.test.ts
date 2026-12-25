import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { CONFIG_EFFECT_SENTINEL_PROBE_EFFECTS, observeHandlerEffects } from "@testing/harnesses/config/effect-boundary";
import { resolveProductDirThrough, worktreeRootState } from "@testing/harnesses/config/root-resolution";
import { observeRealWorktreeRoot } from "@testing/harnesses/config/root-resolution-boundary";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

describe("Scenario L2: product root resolution against real git", () => {
  it("names the worktree root from a subdirectory with the recording git runner and with real git", async () => {
    const segments = [
      sampleConfigTestValue(CONFIG_TEST_GENERATOR.key()),
      sampleConfigTestValue(CONFIG_TEST_GENERATOR.key()),
    ] as const;

    const root = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const subdirectory = join(root, ...segments);
    createInMemoryFileTree().writeDirectory(subdirectory);
    const recorded = resolveProductDirThrough(createRecordingGitRunner(worktreeRootState(root)), subdirectory);

    const real = await observeRealWorktreeRoot(segments);

    expect(recorded.productDir).toBe(root);
    expect(real.resolvedProductDir).toBe(real.worktreeRoot);
  });
});

describe("Scenario L2: config handlers against the real file system and subprocesses", () => {
  it("attempts no file write, starts no subprocess and leaves process.env unchanged in every handler", async () => {
    const { changedEnvironmentKeys, handlerAttemptedEffects, handlerErrors, probeAttemptedEffects } =
      await observeHandlerEffects();

    expect(probeAttemptedEffects).toEqual(CONFIG_EFFECT_SENTINEL_PROBE_EFFECTS);
    expect(handlerAttemptedEffects).toEqual([]);
    expect(changedEnvironmentKeys).toEqual([]);
    expect(handlerErrors).toEqual([]);
  });
});
