import { describe, expect, it } from "vitest";

import { CONFIG_CLI } from "@/interfaces/cli/config";
import {
  arbitraryProductContextCase,
  expectedProductDirFallbackWarning,
  type GeneratedProductContextCase,
  PRODUCT_CONTEXT_MAPPING_COMMANDS,
  type ProductContextMappingCommand,
} from "@testing/generators/config/product-context";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { parseProductContextJsonConfig, productContextTestingConfig } from "@testing/harnesses/product-context/cli";
import {
  IN_MEMORY_PRODUCT_CONTEXT_CLASSIFICATION,
  IN_MEMORY_PRODUCT_CONTEXT_TEST_OPTIONS,
  observeAbsentProductContextInMemory,
  observeConfigProductContextMappingInMemory,
} from "@testing/harnesses/product-context/in-memory";
import { assertProperty } from "@testing/harnesses/property/property";

async function expectConfigProductContextMapping(
  command: ProductContextMappingCommand,
  scenario: GeneratedProductContextCase,
): Promise<void> {
  if (command.directoryOption === undefined) {
    const { processDir, result } = await observeAbsentProductContextInMemory(command.args, scenario);

    expect(result.exitCodes).toEqual([0]);
    expect(result.stdout).toContain(processDir);
    expect(result.stderr).toContain(processDir);
    expect(result.stderr).toContain(expectedProductDirFallbackWarning(processDir));
    return;
  }

  const { productDir, direct, redirected } = await observeConfigProductContextMappingInMemory(command, scenario);

  expect(redirected.exitCodes).toEqual(direct.exitCodes);
  expect(redirected.stderr).toBe(direct.stderr);
  expect(redirected.stderr).toHaveLength(0);
  expect(redirected.exitCodes).toEqual([0]);
  expect(parseProductContextJsonConfig(redirected.stdout, productDir)).toEqual(
    parseProductContextJsonConfig(direct.stdout, productDir),
  );
  expect(productContextTestingConfig(parseProductContextJsonConfig(redirected.stdout, productDir))).toEqual(
    scenario.testing.expected,
  );
}

describe("product context mapping", () => {
  it.each(
    PRODUCT_CONTEXT_MAPPING_COMMANDS.filter((command) =>
      command.domain === CONFIG_CLI.commandName && command.directoryOption === undefined
    ),
  )(
    "maps absent -C product context for $args with non-git fallback warning",
    IN_MEMORY_PRODUCT_CONTEXT_TEST_OPTIONS,
    async (command) => {
      await expectConfigProductContextMapping(
        command,
        sampleGeneratedValue(arbitraryProductContextCase()),
      );
    },
  );

  it.each(
    PRODUCT_CONTEXT_MAPPING_COMMANDS.filter((command) =>
      command.domain === CONFIG_CLI.commandName && command.directoryOption !== undefined
    ),
  )(
    "maps product context for $args across generated cases in memory",
    IN_MEMORY_PRODUCT_CONTEXT_TEST_OPTIONS,
    async (command) => {
      await assertProperty(
        arbitraryProductContextCase(),
        async (scenario) => {
          await expectConfigProductContextMapping(command, scenario);
        },
        IN_MEMORY_PRODUCT_CONTEXT_CLASSIFICATION,
      );
    },
  );
});
