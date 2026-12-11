import { describe, expect, it } from "vitest";

import { compareAsciiStrings } from "@/lib/state-store";
import { CONFIG_TEST_GENERATOR } from "@testing/generators/config/descriptors";
import { withInMemoryConfig } from "@testing/harnesses/config/in-memory-config";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";

describe("resolveConfig — side-effect freedom (property)", () => {
  it("leaves the product directory unchanged across any config drawn over generated descriptors", async () => {
    await assertProperty(
      CONFIG_TEST_GENERATOR.descriptorSet(),
      async ({ config, descriptors }) => {
        await withInMemoryConfig(config, async ({ productDir, tree, resolveConfig }) => {
          const before = (await tree.readDirectory(productDir)).map((entry) => entry.name);
          await resolveConfig(descriptors);
          const after = (await tree.readDirectory(productDir)).map((entry) => entry.name);

          expect(after.sort(compareAsciiStrings)).toEqual(before.sort(compareAsciiStrings));
        });
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("leaves the process environment unchanged across any generated config", async () => {
    await assertProperty(
      CONFIG_TEST_GENERATOR.configEnvironmentCase(),
      async ({ descriptorSet, sentinel }) => {
        process.env[sentinel.key] = sentinel.value;
        try {
          await withInMemoryConfig(descriptorSet.config, async ({ resolveConfig }) => {
            await resolveConfig(descriptorSet.descriptors);
            expect(process.env[sentinel.key]).toBe(sentinel.value);
          });
        } finally {
          delete process.env[sentinel.key];
        }
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("does not mutate process.cwd during resolution across any generated config", async () => {
    await assertProperty(
      CONFIG_TEST_GENERATOR.descriptorSet(),
      async ({ config, descriptors }) => {
        const before = process.cwd();
        await withInMemoryConfig(config, async ({ resolveConfig }) => {
          await resolveConfig(descriptors);
        });
        expect(process.cwd()).toBe(before);
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});
