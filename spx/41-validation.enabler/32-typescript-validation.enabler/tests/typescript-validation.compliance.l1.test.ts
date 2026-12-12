import { describe, expect, it } from "vitest";

import { allCommand } from "@/commands/validation/all";
import { formatValidationStageSkipOutput, VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { VALIDATION_STAGE_PARTICIPATION, type ValidationStage } from "@/validation/languages/types";
import { typescriptValidationLanguage } from "@/validation/languages/typescript";
import { IN_MEMORY_VALIDATION_PRODUCT_DIR } from "@testing/harnesses/validation/cli-in-memory";

describe("TypeScript descriptor participation compliance", () => {
  for (const registeredStage of typescriptValidationLanguage.stages) {
    it(`${registeredStage.name} follows a descriptor default changed to skip`, async () => {
      let executionCount = 0;
      const stage: ValidationStage = {
        ...registeredStage,
        participation: {
          ...registeredStage.participation,
          default: VALIDATION_STAGE_PARTICIPATION.SKIP,
          skipReason: registeredStage.name,
        },
        run: async () => {
          executionCount += 1;
          return { exitCode: VALIDATION_EXIT_CODES.SUCCESS, output: registeredStage.name };
        },
      };

      const defaultResult = await allCommand({
        cwd: IN_MEMORY_VALIDATION_PRODUCT_DIR,
        validationStages: [stage],
      });
      const overrideResult = await allCommand({
        cwd: IN_MEMORY_VALIDATION_PRODUCT_DIR,
        validationStages: [stage],
        participationOverrides: [stage.participation.override.flag],
      });

      expect(defaultResult.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(defaultResult.output).toContain(
        formatValidationStageSkipOutput(registeredStage.name, registeredStage.name),
      );
      expect(overrideResult.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(overrideResult.output).not.toContain(
        formatValidationStageSkipOutput(registeredStage.name, registeredStage.name),
      );
      expect(executionCount).toBe(1);
    });
  }
});
