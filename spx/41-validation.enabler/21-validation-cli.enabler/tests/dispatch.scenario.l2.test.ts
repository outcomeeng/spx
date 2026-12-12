import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VALIDATION_COMMAND_OUTPUT } from "@/commands/validation";
import { VALIDATION_EMPTY_CLI_OPERAND, validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { sanitizeCliArgument } from "@/lib/sanitize-cli-argument";
import { validationCliSuccessExitCodeUpperBound } from "@testing/generators/validation/validation";
import {
  createSharedDispatchBoundaryFixture,
  runValidationSubprocess,
  type SharedDispatchBoundaryFixture,
  validationCliEmptyOutput,
} from "@testing/harnesses/validation/cli";
import { HARNESS_TIMEOUT } from "@testing/harnesses/with-validation-env";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

let fixture!: SharedDispatchBoundaryFixture;

beforeAll(async () => {
  fixture = await createSharedDispatchBoundaryFixture();
}, VITEST_TEST_TIMEOUT);

afterAll(async () => {
  await fixture.dispose();
});

describe("spx validation dispatch — real-boundary agreement", () => {
  it("routes the circular subcommand through the packaged executable", async () => {
    const result = await runValidationSubprocess(
      [validationCliDefinition.subcommands.circular.commandName],
      { executablePath: fixture.executablePath, timeout: HARNESS_TIMEOUT },
    );

    expect(result.exitCode).toBeLessThan(validationCliSuccessExitCodeUpperBound());
    expect(result.stdout).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_NONE_FOUND);
    expect(result.stderr).not.toContain(validationCliDefinition.diagnostics.unknownSubcommand.messageLabel);
  }, HARNESS_TIMEOUT);

  it(
    "enforces real filesystem symlink containment for symlinked invocation and escaping symlink ancestors",
    async () => {
      const containedResult = await runValidationSubprocess(
        [validationCliDefinition.subcommands.format.commandName, fixture.inProductOperand],
        { cwd: fixture.symlinkedInvocationDir, timeout: HARNESS_TIMEOUT },
      );

      expect(containedResult.exitCode).toBeLessThan(validationCliSuccessExitCodeUpperBound());
      expect(containedResult.stdout.length).toBeGreaterThan(VALIDATION_EMPTY_CLI_OPERAND.length);
      expect(containedResult.stderr).not.toContain(validationCliDefinition.diagnostics.invalidPathOperand.messageLabel);
      expect(containedResult.stderr).not.toContain(validationCliDefinition.diagnostics.invalidPathOperand.reason);

      const escapedResult = await runValidationSubprocess(
        [validationCliDefinition.subcommands.format.commandName, fixture.escapingSymlinkOperand],
        { cwd: fixture.productDir, timeout: HARNESS_TIMEOUT },
      );

      expect(escapedResult.exitCode).toBe(validationCliDefinition.diagnostics.invalidPathOperand.exitCode);
      expect(escapedResult.stdout).toBe(validationCliEmptyOutput());
      expect(escapedResult.stderr).toContain(validationCliDefinition.diagnostics.invalidPathOperand.messageLabel);
      expect(escapedResult.stderr).toContain(sanitizeCliArgument(fixture.escapingSymlinkOperand));
      expect(escapedResult.stderr).toContain(validationCliDefinition.diagnostics.invalidPathOperand.reason);
    },
    HARNESS_TIMEOUT,
  );
});
