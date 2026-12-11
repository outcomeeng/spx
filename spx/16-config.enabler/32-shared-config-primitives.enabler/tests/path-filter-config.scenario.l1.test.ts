import { describe, expect, it } from "vitest";

import { PATH_FILTER_CONFIG_FIELDS } from "@/config/primitives/path-filter";
import { productionRegistry } from "@/config/registry";
import { VALIDATION_PATHS_SUBSECTION, VALIDATION_SECTION, type ValidationConfig } from "@/validation/config/descriptor";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { resolveConfigInTree, writeConfigFile } from "@testing/harnesses/config/in-memory-config";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

describe("path filter config resolution", () => {
  it("resolves validation path filters from a product config file through the production registry", async () => {
    const filter = sampleConfigTestValue(CONFIG_TEST_GENERATOR.pathFilter());
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const tree = createInMemoryFileTree();
    await writeConfigFile(tree, productDir, {
      [VALIDATION_SECTION]: {
        [VALIDATION_PATHS_SUBSECTION]: filter,
      },
    });

    const result = await resolveConfigInTree(tree)(productDir, productionRegistry);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toHaveProperty(VALIDATION_SECTION);
      const validation = result.value[VALIDATION_SECTION] as ValidationConfig;
      expect(validation.paths[PATH_FILTER_CONFIG_FIELDS.INCLUDE]).toEqual(
        filter[PATH_FILTER_CONFIG_FIELDS.INCLUDE],
      );
      expect(validation.paths[PATH_FILTER_CONFIG_FIELDS.EXCLUDE]).toEqual(
        filter[PATH_FILTER_CONFIG_FIELDS.EXCLUDE],
      );
    }
  });
});
