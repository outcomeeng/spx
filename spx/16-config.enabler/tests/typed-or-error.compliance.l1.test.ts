import { describe, expect, it } from "vitest";

import { type Config, RESULT_VALUE_KEY } from "@/config/types";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { withInMemoryConfig } from "@testing/harnesses/config/in-memory-config";

describe("resolveConfig — typed-or-error invariant (C4)", () => {
  it("returns ok:true with a fully-typed Config or ok:false with a descriptor-qualified error — never a partial result", async () => {
    const generated = sampleConfigTestValue(CONFIG_TEST_GENERATOR.modeDescriptor());
    const rejectingConfig: Config = { [generated.section]: generated.invalid };

    await withInMemoryConfig(rejectingConfig, async ({ resolveConfig }) => {
      const result = await resolveConfig([generated.descriptor]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(RESULT_VALUE_KEY in result).toBe(false);
        expect(result.error).toContain(generated.section);
      }
    });
  });

  it("on success, the Config contains only descriptor sections — no raw config leakage", async () => {
    const [registered, unregistered] = sampleConfigTestValue(CONFIG_TEST_GENERATOR.tokenDescriptorPair());
    const unregisteredField = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const unregisteredValue = sampleConfigTestValue(CONFIG_TEST_GENERATOR.scalar());
    const projectConfig: Config = {
      [registered.section]: registered.defaults,
      [unregistered.section]: { [unregisteredField]: unregisteredValue },
    };

    await withInMemoryConfig(projectConfig, async ({ resolveConfig }) => {
      const result = await resolveConfig([registered.descriptor]);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(Object.keys(result.value)).toEqual([registered.section]);
      }
    });
  });
});
