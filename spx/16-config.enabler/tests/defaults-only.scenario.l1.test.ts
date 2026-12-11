import { describe, expect, it } from "vitest";

import type { Config } from "@/config/types";
import { compareAsciiStrings } from "@/lib/state-store";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { resolveConfigInTree, withInMemoryConfig } from "@testing/harnesses/config/in-memory-config";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

function emptyConfig(): Config {
  return sampleConfigTestValue(CONFIG_TEST_GENERATOR.emptyConfig());
}

describe("resolveConfig — no product config file", () => {
  it("resolves every registered descriptor to its declared defaults when the file is absent", async () => {
    const { descriptors } = sampleConfigTestValue(CONFIG_TEST_GENERATOR.descriptorSet());
    const tree = createInMemoryFileTree();
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    tree.writeDirectory(productDir);

    const result = await resolveConfigInTree(tree)(productDir, descriptors);

    expect(result.ok).toBe(true);
    if (result.ok) {
      for (const descriptor of descriptors) {
        expect(result.value[descriptor.section]).toEqual(descriptor.defaults);
      }
    }
  });

  it("returns a Config containing every descriptor's section keyed by its section name", async () => {
    const { descriptors } = sampleConfigTestValue(CONFIG_TEST_GENERATOR.descriptorSet());
    const tree = createInMemoryFileTree();
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    tree.writeDirectory(productDir);

    const result = await resolveConfigInTree(tree)(productDir, descriptors);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.value).sort(compareAsciiStrings)).toEqual(
        descriptors.map((descriptor) => descriptor.section).sort(compareAsciiStrings),
      );
    }
  });

  it("treats an empty product config file the same as an absent file — defaults apply uniformly", async () => {
    const { descriptors } = sampleConfigTestValue(CONFIG_TEST_GENERATOR.descriptorSet());

    await withInMemoryConfig(emptyConfig(), async ({ resolveConfig }) => {
      const result = await resolveConfig(descriptors);

      expect(result.ok).toBe(true);
      if (result.ok) {
        for (const descriptor of descriptors) {
          expect(result.value[descriptor.section]).toEqual(descriptor.defaults);
        }
      }
    });
  });
});
