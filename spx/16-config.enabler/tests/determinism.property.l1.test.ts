import { describe, expect, it } from "vitest";

import { CONFIG_TEST_GENERATOR } from "@testing/generators/config/descriptors";
import { withInMemoryConfig } from "@testing/harnesses/config/in-memory-config";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";

describe("resolveConfig — determinism", () => {
  it("produces the same resolved Config on every load against any config drawn over generated descriptors", async () => {
    await assertProperty(
      CONFIG_TEST_GENERATOR.descriptorSet(),
      async ({ config, descriptors }) => {
        await withInMemoryConfig(config, async ({ resolveConfig }) => {
          const first = await resolveConfig(descriptors);
          const second = await resolveConfig(descriptors);

          expect(first).toEqual(second);
        });
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("is deterministic across distinct product roots when the config content is identical", async () => {
    await assertProperty(
      CONFIG_TEST_GENERATOR.descriptorSet(),
      async ({ config, descriptors }) => {
        let firstValue: unknown;
        let secondValue: unknown;

        await withInMemoryConfig(config, async ({ resolveConfig }) => {
          const result = await resolveConfig(descriptors);
          expect(result.ok).toBe(true);
          if (result.ok) firstValue = result.value;
        });

        await withInMemoryConfig(config, async ({ resolveConfig }) => {
          const result = await resolveConfig(descriptors);
          expect(result.ok).toBe(true);
          if (result.ok) secondValue = result.value;
        });

        expect(firstValue).toEqual(secondValue);
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});
