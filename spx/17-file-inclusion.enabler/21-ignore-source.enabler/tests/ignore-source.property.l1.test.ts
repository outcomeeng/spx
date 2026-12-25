import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createIgnoreSourceReader } from "@/lib/file-inclusion/ignore-source";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import {
  createScriptedWorktreeIgnoreSource,
  ignoredPattern,
  PROPERTY_NUM_RUNS,
  readerConfig,
  trackedFilePath,
} from "@testing/harnesses/file-inclusion/ignore-source";

describe("ignore-source — properties", () => {
  it("reader membership is deterministic across readers constructed from the same worktree state", () => {
    fc.assert(
      fc.property(fc.boolean(), (noIgnore) => {
        const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
        const tracked = trackedFilePath();
        const ignored = ignoredPattern();
        const { deps } = createScriptedWorktreeIgnoreSource({
          productDir,
          tracked: [tracked],
          gitignored: [ignored],
        });

        const first = createIgnoreSourceReader(productDir, readerConfig({ noIgnore }), deps);
        const second = createIgnoreSourceReader(productDir, readerConfig({ noIgnore }), deps);

        expect(first.isInIncludedSet(tracked)).toBe(second.isInIncludedSet(tracked));
        expect(first.isInIncludedSet(ignored)).toBe(second.isInIncludedSet(ignored));
      }),
      { numRuns: PROPERTY_NUM_RUNS },
    );
  });

  it("reader membership is a construction-time snapshot", () => {
    fc.assert(
      fc.property(fc.boolean(), (startIgnored) => {
        const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
        const path = ignoredPattern();
        const initial = createScriptedWorktreeIgnoreSource({
          productDir,
          ...(startIgnored ? { gitignored: [path] } : { untracked: [path] }),
        });
        const updated = createScriptedWorktreeIgnoreSource({
          productDir,
          ...(startIgnored ? { untracked: [path] } : { gitignored: [path] }),
        });

        const reader = createIgnoreSourceReader(productDir, readerConfig(), initial.deps);
        const callsAtConstruction = initial.git.received.length;

        expect(reader.isInIncludedSet(path)).toBe(!startIgnored);
        expect(initial.git.received.length).toBe(callsAtConstruction);
        expect(createIgnoreSourceReader(productDir, readerConfig(), updated.deps).isInIncludedSet(path)).toBe(
          startIgnored,
        );
      }),
      { numRuns: PROPERTY_NUM_RUNS },
    );
  });
});
