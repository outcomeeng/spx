import { describe, expect, it } from "vitest";

import { resolveConfigFromReadResult } from "@/config";
import { SPEC_TREE_CONFIG, SPEC_TREE_CONFIG_FIELDS, specTreeConfigDescriptor } from "@/lib/spec-tree";
import { specTreeAbsentSectionConfig, specTreeKindsFieldCases } from "@testing/generators/spec-tree/filename-grammar";
import { readInMemoryProductConfig, withInMemoryTestEnv } from "@testing/harnesses/spec-tree/in-memory-spec-tree";

describe("spec-tree config descriptor", () => {
  it("resolves a spec-tree section with no kinds field when no yaml configures a specTree section", async () => {
    await withInMemoryTestEnv(specTreeAbsentSectionConfig(), async ({ files, productDir }) => {
      const detected = await readInMemoryProductConfig(files, productDir);
      const result = detected.ok ? resolveConfigFromReadResult(detected.value) : detected;

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value[SPEC_TREE_CONFIG.SECTION]).not.toHaveProperty(SPEC_TREE_CONFIG_FIELDS.KINDS);
      }
    });
  });

  it.each(specTreeKindsFieldCases())("fails resolution: $title", async (testCase) => {
    await withInMemoryTestEnv(testCase.config, async ({ files, productDir }) => {
      const detected = await readInMemoryProductConfig(files, productDir);
      const result = detected.ok ? resolveConfigFromReadResult(detected.value, [specTreeConfigDescriptor]) : detected;

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain(`${SPEC_TREE_CONFIG.SECTION}.${SPEC_TREE_CONFIG_FIELDS.KINDS}`);
      }
    });
  });
});
