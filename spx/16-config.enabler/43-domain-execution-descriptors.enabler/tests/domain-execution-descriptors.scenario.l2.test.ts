import { describe, expect, it } from "vitest";

import { CONFIG_FILE_FORMAT, resolveConfig } from "@/config/index";
import { nodeFileTree } from "@/lib/file-system/file-tree";
import { TESTING_SECTION, testingConfigDescriptor } from "@/test/config";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { resolveConfigInTree, writeConfigFile } from "@testing/harnesses/config/in-memory-config";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

describe("Scenario L2: testing config against the real file system", () => {
  it("yields the same typed testing config from the in-memory file tree and from a real spx.config.toml", async () => {
    const { config } = sampleConfigTestValue(CONFIG_TEST_GENERATOR.discriminatingTestingConfig());
    const descriptors = [testingConfigDescriptor];

    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const tree = createInMemoryFileTree();
    await writeConfigFile(tree, productDir, config, CONFIG_FILE_FORMAT.TOML);
    const inMemory = await resolveConfigInTree(tree)(productDir, descriptors);

    const real = await withTempDir(sampleConfigTestValue(CONFIG_TEST_GENERATOR.tempPrefix()), async (realDir) => {
      await writeConfigFile(nodeFileTree, realDir, config, CONFIG_FILE_FORMAT.TOML);
      return resolveConfig(realDir, descriptors);
    });

    expect(inMemory.ok).toBe(true);
    expect(real.ok).toBe(true);
    if (inMemory.ok && real.ok) {
      expect(real.value[TESTING_SECTION]).toEqual(inMemory.value[TESTING_SECTION]);
    }
  });
});
