import { collectHarnessTestCases, describe, expect, it } from "@testing/harnesses/vitest-registration";

import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { VALIDATION_CLI_GENERATOR } from "@testing/generators/validation/validation";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { expectValidationDispatchFailureInvokesNoHandler } from "@testing/harnesses/validation/cli";

async function expectUnknownSubcommandRejected(candidate: string): Promise<void> {
  const result = await expectValidationDispatchFailureInvokesNoHandler([candidate]);

  expect(result.exitCode).toBe(validationCliDefinition.diagnostics.unknownSubcommand.exitCode);
  expect(result.stderr).toContain(validationCliDefinition.diagnostics.unknownSubcommand.messageLabel);
}

export function registerValidationCliPropertyTests(): void {
  describe("spx validation dispatch — invariant over non-matching argument strings", () => {
    it("every unknown subcommand string reaches the unknown-subcommand diagnostic path", async () => {
      await assertProperty(
        VALIDATION_CLI_GENERATOR.unknownSubcommand(),
        expectUnknownSubcommandRejected,
        { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
      );
    });
  });
}

export const validationCliPropertyCases = collectHarnessTestCases(registerValidationCliPropertyTests);
