import { describe, expect, it } from "vitest";

import { compareAsciiStrings } from "@/lib/state-store";

import {
  CONFIG_FILE_FORMAT,
  CONFIG_FILE_FORMAT_ORDER,
  type ConfigFileFormat,
  serializeConfigFileSections,
} from "@/config/index";
import { testingConfigDescriptor } from "@/test/config";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { resolveConfigInTree, writeRawConfigFile } from "@testing/harnesses/config/in-memory-config";
import type { Config } from "@testing/harnesses/spec-tree/spec-tree";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

function serializeConfig(format: ConfigFileFormat, config: Config): string {
  const serialized = serializeConfigFileSections(format, config);
  if (!serialized.ok) {
    throw new Error(serialized.error);
  }
  return serialized.value;
}

describe("testing config descriptor format mapping", () => {
  it("resolves equivalent testing sections from JSON, YAML, and TOML config files", async () => {
    const generated = sampleConfigTestValue(CONFIG_TEST_GENERATOR.testingConfig());
    const results: Partial<Record<ConfigFileFormat, unknown>> = {};

    for (const format of CONFIG_FILE_FORMAT_ORDER) {
      const tree = createInMemoryFileTree();
      const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
      await writeRawConfigFile(tree, productDir, serializeConfig(format, generated.config), format);
      const result = await resolveConfigInTree(tree)(productDir, [testingConfigDescriptor]);
      expect(result.ok).toBe(true);
      if (result.ok) results[format] = result.value;
    }

    expect(Object.keys(results).sort(compareAsciiStrings)).toEqual(
      [...CONFIG_FILE_FORMAT_ORDER].sort(compareAsciiStrings),
    );
    expect(results[CONFIG_FILE_FORMAT.JSON]).toEqual(results[CONFIG_FILE_FORMAT.YAML]);
    expect(results[CONFIG_FILE_FORMAT.TOML]).toEqual(results[CONFIG_FILE_FORMAT.YAML]);
  });
});
