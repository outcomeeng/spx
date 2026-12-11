import { describe, expect, it } from "vitest";

import { createIgnoreSourceReader } from "@/lib/file-inclusion/ignore-source";
import { GIT_TRACKING_LAYER, gitTrackingPredicate } from "@/lib/file-inclusion/predicates/git-tracking";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import {
  createScriptedWorktreeIgnoreSource,
  ignoredPattern,
  readerConfig,
  submodulePath,
  trackedFilePath,
  untrackedFilePath,
} from "@testing/harnesses/file-inclusion/ignore-source";

describe("git-tracking predicate — scenarios", () => {
  it("reports matched false for git-tracked and untracked-not-ignored paths", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const tracked = trackedFilePath();
    const untracked = untrackedFilePath();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      tracked: [tracked],
      untracked: [untracked],
    });
    const reader = createIgnoreSourceReader(productDir, readerConfig(), deps);

    expect(gitTrackingPredicate(tracked, { reader })).toEqual({ matched: false, layer: GIT_TRACKING_LAYER });
    expect(gitTrackingPredicate(untracked, { reader })).toEqual({ matched: false, layer: GIT_TRACKING_LAYER });
  });

  it("reports matched true for gitignored paths missing from the git included set", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const ignored = ignoredPattern();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      gitignored: [ignored],
    });
    const reader = createIgnoreSourceReader(productDir, readerConfig(), deps);

    expect(gitTrackingPredicate(ignored, { reader })).toEqual({ matched: true, layer: GIT_TRACKING_LAYER });
  });

  it("reports matched true for paths inside submodule directories", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const submodule = submodulePath();
    const submoduleContent = trackedFilePath();
    const { deps } = createScriptedWorktreeIgnoreSource({
      productDir,
      tracked: [submodule],
    });
    const reader = createIgnoreSourceReader(productDir, readerConfig(), deps);

    expect(gitTrackingPredicate(`${submodule}/${submoduleContent}`, { reader })).toEqual({
      matched: true,
      layer: GIT_TRACKING_LAYER,
    });
  });
});
