import { describe, expect, it } from "vitest";

import {
  CONFIG_FILE_FORMAT,
  CONFIG_FILENAMES,
  configFileForFormat,
  type ConfigFileFormat,
  serializeConfigFileSectionsWithSetIn,
} from "@/config/index";
import type { Config, ConfigDescriptor } from "@/config/types";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { resolveConfigInTree, writeConfigFile } from "@testing/harnesses/config/in-memory-config";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

function equivalentSet() {
  return sampleConfigTestValue(CONFIG_TEST_GENERATOR.descriptorSet());
}

async function resolveFormatInMemory(
  format: ConfigFileFormat,
  config: Config,
  descriptors: readonly ConfigDescriptor<unknown>[],
) {
  const tree = createInMemoryFileTree();
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  await writeConfigFile(tree, productDir, config, format);
  return resolveConfigInTree(tree)(productDir, descriptors);
}

describe("resolveConfig — format equivalence", () => {
  it("spx.config.json produces the same typed Config as the default config format with equivalent content", async () => {
    const { config, descriptors } = equivalentSet();

    const defaultResult = await resolveFormatInMemory(CONFIG_FILE_FORMAT.YAML, config, descriptors);
    const jsonResult = await resolveFormatInMemory(CONFIG_FILE_FORMAT.JSON, config, descriptors);

    expect(defaultResult.ok).toBe(true);
    expect(jsonResult.ok).toBe(true);
    if (defaultResult.ok && jsonResult.ok) {
      expect(jsonResult.value).toEqual(defaultResult.value);
    }
  });

  it("spx.config.toml produces the same typed Config as the default config format with equivalent content", async () => {
    const { config, descriptors } = equivalentSet();

    const defaultResult = await resolveFormatInMemory(CONFIG_FILE_FORMAT.YAML, config, descriptors);
    const tomlResult = await resolveFormatInMemory(CONFIG_FILE_FORMAT.TOML, config, descriptors);

    expect(defaultResult.ok).toBe(true);
    expect(tomlResult.ok).toBe(true);
    if (defaultResult.ok && tomlResult.ok) {
      expect(tomlResult.value).toEqual(defaultResult.value);
    }
  });

  it("all three formats produce identical typed Configs for the same key-value structure", async () => {
    const { config, descriptors } = equivalentSet();
    const results: unknown[] = [];

    for (const format of [CONFIG_FILE_FORMAT.YAML, CONFIG_FILE_FORMAT.JSON, CONFIG_FILE_FORMAT.TOML]) {
      const r = await resolveFormatInMemory(format, config, descriptors);
      expect(r.ok).toBe(true);
      if (r.ok) results.push(r.value);
    }

    expect(results).toHaveLength(Object.keys(CONFIG_FILENAMES).length);
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  });

  it("rejects config mutation requests without a section path", () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const result = serializeConfigFileSectionsWithSetIn(
      configFileForFormat(productDir),
      [],
      {},
    );

    expect(result.ok).toBe(false);
  });
});
