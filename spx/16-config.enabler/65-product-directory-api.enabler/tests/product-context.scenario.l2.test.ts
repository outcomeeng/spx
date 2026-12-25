import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CONFIG_CLI } from "@/interfaces/cli/config";
import { SPX_GLOBAL_OPTIONS } from "@/interfaces/cli/product-context";
import { arbitraryProductContextCase } from "@testing/generators/config/product-context";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  parseProductContextJsonConfig,
  productContextTestingConfig,
  runProductContextCli,
} from "@testing/harnesses/product-context/cli";
import {
  createRealProductContextFixture,
  type RealProductContextFixture,
} from "@testing/harnesses/product-context/compliance";
import { observeDirtyCallerProductContextInMemory } from "@testing/harnesses/product-context/in-memory";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("Scenario L2: product context against real worktrees", () => {
  const scenario = sampleGeneratedValue(arbitraryProductContextCase());
  let fixture: RealProductContextFixture;

  beforeAll(async () => {
    fixture = await createRealProductContextFixture(scenario);
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    await fixture?.cleanup();
  });

  it(
    "prints the same resolved Config for -C target from an unrelated dirty worktree in memory and on disk",
    async () => {
      const inMemory = await observeDirtyCallerProductContextInMemory(scenario);
      const real = await runProductContextCli(
        [
          SPX_GLOBAL_OPTIONS.directory.short,
          fixture.productDir,
          CONFIG_CLI.commandName,
          CONFIG_CLI.commands.show,
          CONFIG_CLI.flags.json,
        ],
        { processCwd: fixture.callerDir },
      );

      expect(inMemory.result.exitCodes).toEqual([0]);
      expect(real.exitCodes).toEqual([0]);
      expect(inMemory.result.stderr).toHaveLength(0);
      expect(real.stderr).toHaveLength(0);
      expect(
        productContextTestingConfig(parseProductContextJsonConfig(real.stdout, fixture.productDir)),
      ).toEqual(
        productContextTestingConfig(parseProductContextJsonConfig(inMemory.result.stdout, inMemory.productDir)),
      );
    },
  );
});
