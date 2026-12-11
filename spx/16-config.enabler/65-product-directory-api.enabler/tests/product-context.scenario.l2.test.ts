import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { TYPESCRIPT_VALIDATION_MESSAGES } from "@/commands/validation/typescript";
import { CONFIG_CLI } from "@/interfaces/cli/config";
import { SPX_GLOBAL_OPTIONS } from "@/interfaces/cli/product-context";
import { SESSION_CLI } from "@/interfaces/cli/session";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import {
  arbitraryProductContextCase,
  PRODUCT_CONTEXT_MAPPING_COMMANDS,
} from "@testing/generators/config/product-context";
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
import {
  IN_MEMORY_PRODUCT_CONTEXT_TEST_OPTIONS,
  observeDirtyCallerProductContextInMemory,
} from "@testing/harnesses/product-context/in-memory";

describe("Scenario L2: product context against real worktrees", () => {
  const scenario = sampleGeneratedValue(arbitraryProductContextCase());
  let fixture: RealProductContextFixture;

  beforeAll(async () => {
    fixture = await createRealProductContextFixture(scenario);
  });

  afterAll(async () => {
    await fixture?.cleanup();
  });

  it(
    "prints the same resolved Config for -C target from an unrelated dirty worktree in memory and on disk",
    IN_MEMORY_PRODUCT_CONTEXT_TEST_OPTIONS,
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

  it(
    "maps validation typescript --scope full identically with -C and from the target worktree",
    IN_MEMORY_PRODUCT_CONTEXT_TEST_OPTIONS,
    async () => {
      const command = PRODUCT_CONTEXT_MAPPING_COMMANDS.find((entry) =>
        entry.domain === validationCliDefinition.domain.commandName && entry.directoryOption !== undefined
      )!;
      const direct = await runProductContextCli(command.args, { processCwd: fixture.nestedProductDir });
      const redirected = await runProductContextCli(
        [command.directoryOption!, fixture.nestedProductDir, ...command.args],
        { processCwd: fixture.callerDir },
      );

      expect(redirected).toEqual(direct);
      expect(redirected.stderr).toHaveLength(0);
      expect(redirected.stdout).toContain(TYPESCRIPT_VALIDATION_MESSAGES.SUCCESS);
    },
  );

  it(
    "maps session list --json identically with -C and from the target worktree",
    IN_MEMORY_PRODUCT_CONTEXT_TEST_OPTIONS,
    async () => {
      const command = PRODUCT_CONTEXT_MAPPING_COMMANDS.find((entry) =>
        entry.domain === SESSION_CLI.commandName && entry.directoryOption !== undefined
      )!;
      const direct = await runProductContextCli(command.args, { processCwd: fixture.nestedProductDir });
      const redirected = await runProductContextCli(
        [command.directoryOption!, fixture.nestedProductDir, ...command.args],
        { processCwd: fixture.callerDir },
      );

      expect(redirected).toEqual(direct);
      expect(redirected.exitCodes).toEqual([]);
      expect(redirected.stderr).toHaveLength(0);
      expect(redirected.stdout).toContain(scenario.sessionId);
    },
  );
});
