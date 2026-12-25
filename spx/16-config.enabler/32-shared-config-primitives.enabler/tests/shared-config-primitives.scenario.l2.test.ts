import { describe, expect, it } from "vitest";

import { resolveConfig } from "@/config/index";
import { productionRegistry } from "@/config/registry";
import { VALIDATION_PATHS_SUBSECTION, VALIDATION_SECTION } from "@/validation/config/descriptor";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { resolveConfigInTree, writeConfigFile } from "@testing/harnesses/config/in-memory-config";
import { withTestEnv } from "@testing/harnesses/spec-tree/spec-tree";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

describe("Scenario L2: path filter config against the real file system", () => {
  it("exposes the same validation filter from the in-memory file tree and from a real product directory", async () => {
    const sections = {
      [VALIDATION_SECTION]: {
        [VALIDATION_PATHS_SUBSECTION]: sampleConfigTestValue(CONFIG_TEST_GENERATOR.pathFilter()),
      },
    };
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const tree = createInMemoryFileTree();
    await writeConfigFile(tree, productDir, sections);
    const inMemory = await resolveConfigInTree(tree)(productDir, productionRegistry);

    const real = await withTestEnv(sections, async (env) => resolveConfig(env.productDir, productionRegistry));

    expect(inMemory.ok).toBe(true);
    expect(real.ok).toBe(true);
    if (inMemory.ok && real.ok) {
      expect(real.value[VALIDATION_SECTION]).toEqual(inMemory.value[VALIDATION_SECTION]);
    }
  });
});
