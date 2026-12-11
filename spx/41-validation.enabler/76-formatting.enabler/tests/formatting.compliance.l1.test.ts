import { describe, expect, it } from "vitest";

import { allCommand } from "@/commands/validation/all";
import { FORMATTING_COMMAND_OUTPUT } from "@/commands/validation/formatting";
import { formattingValidationLanguage } from "@/validation/languages/formatting";
import { VALIDATION_STAGE_PARTICIPATION } from "@/validation/languages/types";
import { FORMATTING_VALIDATION_DATA } from "@testing/generators/validation/formatting";
import { registerFormattingComplianceEvidence } from "@testing/harnesses/validation/formatting";

registerFormattingComplianceEvidence();

describe("formatting full-pipeline participation override", () => {
  it("runs by default and skips when the descriptor override flag is supplied", async () => {
    const formattingStage = formattingValidationLanguage.stages[0];
    const override = formattingStage.participation.override;
    let executionCount = 0;
    const observableStage = {
      ...formattingStage,
      run: async () => {
        executionCount += 1;
        return {
          exitCode: FORMATTING_VALIDATION_DATA.passExitCode,
          output: FORMATTING_COMMAND_OUTPUT.NO_ISSUES,
        };
      },
    };

    const defaultResult = await allCommand({
      cwd: "/in-memory-formatting-participation",
      validationStages: [observableStage],
    });
    const skippedResult = await allCommand({
      cwd: "/in-memory-formatting-participation",
      validationStages: [observableStage],
      participationOverrides: [override.flag],
    });

    expect(formattingStage.participation.default).toBe(VALIDATION_STAGE_PARTICIPATION.RUN);
    expect(defaultResult.exitCode).toBe(FORMATTING_VALIDATION_DATA.passExitCode);
    expect(skippedResult.exitCode).toBe(FORMATTING_VALIDATION_DATA.passExitCode);
    expect(skippedResult.output).toContain(override.flag);
    expect(executionCount).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
  });
});
