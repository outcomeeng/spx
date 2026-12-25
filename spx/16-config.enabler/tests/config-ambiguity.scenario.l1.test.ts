import { describe, expect, it } from "vitest";

import { CONFIG_FILE_FORMAT, CONFIG_FILENAMES } from "@/config/index";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { resolveConfigInTree, writeConfigFile } from "@testing/harnesses/config/in-memory-config";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

function descriptorUnderTest() {
  return sampleConfigTestValue(CONFIG_TEST_GENERATOR.tokenDescriptor()).descriptor;
}

describe("resolveConfig — ambiguity error", () => {
  it("returns an error naming both files when json and yaml are both present at productDir", async () => {
    const tree = createInMemoryFileTree();
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const empty = sampleConfigTestValue(CONFIG_TEST_GENERATOR.emptyConfig());
    await writeConfigFile(tree, productDir, empty, CONFIG_FILE_FORMAT.YAML);
    await writeConfigFile(tree, productDir, empty, CONFIG_FILE_FORMAT.JSON);

    const result = await resolveConfigInTree(tree)(productDir, [descriptorUnderTest()]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(CONFIG_FILENAMES.json);
      expect(result.error).toContain(CONFIG_FILENAMES.yaml);
    }
  });

  it("returns an error naming both files when yaml and toml are both present at productDir", async () => {
    const tree = createInMemoryFileTree();
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const empty = sampleConfigTestValue(CONFIG_TEST_GENERATOR.emptyConfig());
    await writeConfigFile(tree, productDir, empty, CONFIG_FILE_FORMAT.YAML);
    await writeConfigFile(tree, productDir, empty, CONFIG_FILE_FORMAT.TOML);

    const result = await resolveConfigInTree(tree)(productDir, [descriptorUnderTest()]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(CONFIG_FILENAMES.yaml);
      expect(result.error).toContain(CONFIG_FILENAMES.toml);
    }
  });

  it("returns an error naming both files when json and toml are both present at productDir", async () => {
    const tree = createInMemoryFileTree();
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const empty = sampleConfigTestValue(CONFIG_TEST_GENERATOR.emptyConfig());
    await writeConfigFile(tree, productDir, empty, CONFIG_FILE_FORMAT.JSON);
    await writeConfigFile(tree, productDir, empty, CONFIG_FILE_FORMAT.TOML);

    const result = await resolveConfigInTree(tree)(productDir, [descriptorUnderTest()]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(CONFIG_FILENAMES.json);
      expect(result.error).toContain(CONFIG_FILENAMES.toml);
    }
  });

  it("names all three files in the error when json, yaml, and toml are all present at productDir", async () => {
    const tree = createInMemoryFileTree();
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const empty = sampleConfigTestValue(CONFIG_TEST_GENERATOR.emptyConfig());
    await writeConfigFile(tree, productDir, empty, CONFIG_FILE_FORMAT.YAML);
    await writeConfigFile(tree, productDir, empty, CONFIG_FILE_FORMAT.JSON);
    await writeConfigFile(tree, productDir, empty, CONFIG_FILE_FORMAT.TOML);

    const result = await resolveConfigInTree(tree)(productDir, [descriptorUnderTest()]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(CONFIG_FILENAMES.json);
      expect(result.error).toContain(CONFIG_FILENAMES.yaml);
      expect(result.error).toContain(CONFIG_FILENAMES.toml);
    }
  });
});
