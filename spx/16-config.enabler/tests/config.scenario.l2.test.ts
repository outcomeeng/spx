import { describe, expect, it } from "vitest";

import { resolveConfig } from "@/config/index";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { withInMemoryConfig } from "@testing/harnesses/config/in-memory-config";
import { withTestEnv } from "@testing/harnesses/spec-tree/spec-tree";

describe("Scenario L2: config resolution against the real file system", () => {
  it("yields the same typed Config from the in-memory file tree and a temporary directory on the real file system", async () => {
    const { config, descriptors } = sampleConfigTestValue(CONFIG_TEST_GENERATOR.descriptorSet());

    const inMemory = await withInMemoryConfig(
      config,
      ({ resolveConfig: resolveInMemory }) => resolveInMemory(descriptors),
    );
    const real = await withTestEnv(config, ({ productDir }) => resolveConfig(productDir, descriptors));

    expect(inMemory.ok).toBe(true);
    expect(real.ok).toBe(true);
    if (inMemory.ok && real.ok) {
      expect(real.value).toEqual(inMemory.value);
    }
  });
});
