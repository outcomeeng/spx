import { describe, expect, it } from "vitest";

import { VALIDATION_EMPTY_CLI_OPERAND, validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { VALIDATION_CLI_GENERATOR } from "@testing/generators/validation/validation";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { createRecordingValidationDomain, runValidationInProcess } from "@testing/harnesses/validation/cli-in-memory";

describe("spx validation dispatch — invariant over non-matching argument strings", () => {
  it("every unknown subcommand string reaches the unknown-subcommand diagnostic path", async () => {
    await assertProperty(
      VALIDATION_CLI_GENERATOR.unknownSubcommand(),
      async (candidate) => {
        const recorder = createRecordingValidationDomain(
          validationCliDefinition.diagnostics.unknownSubcommand.exitCode,
        );
        const result = await runValidationInProcess([candidate], { domain: recorder.domain });

        expect(recorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
        expect(result.exitCode).toBe(validationCliDefinition.diagnostics.unknownSubcommand.exitCode);
        expect(result.stderr).toContain(validationCliDefinition.diagnostics.unknownSubcommand.messageLabel);
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});
