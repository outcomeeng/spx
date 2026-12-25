import { describe, expect, it } from "vitest";

import { CONFIG_FILE_FORMAT, CONFIG_FILE_FORMAT_ORDER, type ConfigFileFormat } from "@/config/index";
import type { Config } from "@/config/types";
import { harnessEnvironmentConfigDescriptor } from "@/domains/agent-environment/config";
import { HARNESS_ENVIRONMENT_SECTION } from "@/lib/harness-environment-section";
import { compareAsciiStrings } from "@/lib/state-store";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { serializeConfig } from "@testing/harnesses/agent-environment/config";
import { resolveConfigInTree, writeRawConfigFile } from "@testing/harnesses/config/in-memory-config";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

function runHarnessEnvironmentDescriptorMappingTests(): void {
  describe("harness environment descriptor format mapping", () => {
    it("resolves equivalent harness environment sections from JSON, YAML, and TOML config files", async () => {
      const generated = sampleConfigTestValue(CONFIG_TEST_GENERATOR.harnessEnvironmentConfig());
      const results: Partial<Record<ConfigFileFormat, Config>> = {};

      for (const format of CONFIG_FILE_FORMAT_ORDER) {
        const tree = createInMemoryFileTree();
        const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
        await writeRawConfigFile(tree, productDir, serializeConfig(format, generated.config), format);
        const result = await resolveConfigInTree(tree)(productDir, [harnessEnvironmentConfigDescriptor]);
        expect(result.ok).toBe(true);
        if (result.ok) results[format] = result.value;
      }

      expect(Object.keys(results).sort(compareAsciiStrings)).toEqual(
        [...CONFIG_FILE_FORMAT_ORDER].sort(compareAsciiStrings),
      );
      expect(results[CONFIG_FILE_FORMAT.JSON]?.[HARNESS_ENVIRONMENT_SECTION]).toEqual(generated.expected);
      expect(results[CONFIG_FILE_FORMAT.YAML]?.[HARNESS_ENVIRONMENT_SECTION]).toEqual(generated.expected);
      expect(results[CONFIG_FILE_FORMAT.TOML]?.[HARNESS_ENVIRONMENT_SECTION]).toEqual(generated.expected);
      expect(results[CONFIG_FILE_FORMAT.JSON]).toEqual(results[CONFIG_FILE_FORMAT.YAML]);
      expect(results[CONFIG_FILE_FORMAT.TOML]).toEqual(results[CONFIG_FILE_FORMAT.YAML]);
    });
  });
}

runHarnessEnvironmentDescriptorMappingTests();
