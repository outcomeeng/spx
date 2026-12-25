import { describe, expect, it } from "vitest";

import { resolveConfig } from "@/config/index";
import { METHODOLOGY_SECTION, methodologyConfigDescriptor } from "@/config/methodology";
import { generatedMigratingMethodologySection } from "@testing/generators/config/descriptors";
import { withInMemoryConfig } from "@testing/harnesses/config/in-memory-config";
import { withTestEnv } from "@testing/harnesses/spec-tree/spec-tree";

describe("Scenario L2: methodology config against the real file system", () => {
  it("resolves the same methodology source, version and migration source from memory and from a real product directory", async () => {
    const sections = { [METHODOLOGY_SECTION]: generatedMigratingMethodologySection() };
    const descriptors = [methodologyConfigDescriptor];

    const inMemory = await withInMemoryConfig(sections, ({ resolveConfig: resolve }) => resolve(descriptors));
    const real = await withTestEnv(sections, ({ productDir }) => resolveConfig(productDir, descriptors));

    expect(inMemory.ok).toBe(true);
    expect(real.ok).toBe(true);
    if (inMemory.ok && real.ok) {
      expect(real.value[METHODOLOGY_SECTION]).toEqual(inMemory.value[METHODOLOGY_SECTION]);
    }
  });
});
