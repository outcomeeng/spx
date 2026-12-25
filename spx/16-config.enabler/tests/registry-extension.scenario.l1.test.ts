import { describe, expect, it } from "vitest";

import type { Config } from "@/config/types";
import {
  CONFIG_TEST_FIELDS,
  CONFIG_TEST_GENERATOR,
  sampleConfigTestValue,
} from "@testing/generators/config/descriptors";
import { withInMemoryConfig } from "@testing/harnesses/config/in-memory-config";

describe("resolveConfig — registry extension", () => {
  it("exposes a newly registered descriptor's section alongside existing ones, with no change to other descriptors", async () => {
    const existing = sampleConfigTestValue(CONFIG_TEST_GENERATOR.tokenDescriptorPair());
    const generated = sampleConfigTestValue(CONFIG_TEST_GENERATOR.modeDescriptor());
    const projectConfig: Config = {};

    await withInMemoryConfig(projectConfig, async ({ resolveConfig }) => {
      const result = await resolveConfig([
        ...existing.map((entry) => entry.descriptor),
        generated.descriptor,
      ]);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value[generated.section]).toEqual(generated.defaults);
        for (const entry of existing) {
          expect(result.value[entry.section]).toEqual(entry.defaults);
        }
      }
    });
  });

  it("merges config content for the new descriptor without touching other descriptors' sections", async () => {
    const existing = sampleConfigTestValue(CONFIG_TEST_GENERATOR.tokenDescriptorPair());
    const generated = sampleConfigTestValue(CONFIG_TEST_GENERATOR.modeDescriptor());
    const projectConfig: Config = { [generated.section]: generated.override };

    await withInMemoryConfig(projectConfig, async ({ resolveConfig }) => {
      const result = await resolveConfig([
        ...existing.map((entry) => entry.descriptor),
        generated.descriptor,
      ]);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value[generated.section]).toEqual(generated.override);
        for (const entry of existing) {
          expect(result.value[entry.section]).toEqual(entry.defaults);
        }
      }
    });
  });

  it("propagates validator errors for a newly added descriptor with descriptor-qualified context", async () => {
    const existing = sampleConfigTestValue(CONFIG_TEST_GENERATOR.tokenDescriptorPair());
    const generated = sampleConfigTestValue(CONFIG_TEST_GENERATOR.modeDescriptor());
    const projectConfig: Config = { [generated.section]: generated.invalid };

    await withInMemoryConfig(projectConfig, async ({ resolveConfig }) => {
      const result = await resolveConfig([
        ...existing.map((entry) => entry.descriptor),
        generated.descriptor,
      ]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain(generated.section);
        expect(result.error).toContain(CONFIG_TEST_FIELDS.MODE);
      }
    });
  });
});
