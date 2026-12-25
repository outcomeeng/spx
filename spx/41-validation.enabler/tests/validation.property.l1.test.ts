import { describe, expect, it } from "vitest";

import {
  arbitraryValidationAdditiveStageScenario,
  arbitraryValidationStableVerdictScenario,
  VALIDATION_PIPELINE_DATA,
} from "@testing/generators/validation/validation";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import {
  executeStableVerdictRun,
  observeAdditiveStagePipeline,
} from "@testing/harnesses/validation/pipeline-in-memory";

describe("in-memory validation pipeline properties", () => {
  it("produces stable stage verdicts and exit code across repeated runs", async () => {
    await assertProperty(
      arbitraryValidationStableVerdictScenario(),
      async (generatedScenario) => {
        const first = await executeStableVerdictRun(generatedScenario);
        const second = await executeStableVerdictRun(generatedScenario);

        expect(second.result).toEqual(first.result);
        expect(second.executedStageVerdicts).toEqual(first.executedStageVerdicts);
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("preserves every registered stage verdict when a conforming stage is added at any position", async () => {
    await assertProperty(
      arbitraryValidationAdditiveStageScenario(),
      async ({ addedStageName, insertionIndex, stageFailures }) => {
        const observation = await observeAdditiveStagePipeline({
          addedStageName,
          insertionIndex,
          stageFailures,
        });

        for (let index = 0; index < observation.stageCount; index += 1) {
          const baseStep = index + 1;
          const extendedStep = index < insertionIndex ? baseStep : baseStep + 1;
          const expectedOutcome = stageFailures[index]
            ? VALIDATION_PIPELINE_DATA.outcome.fail
            : VALIDATION_PIPELINE_DATA.outcome.pass;
          expect(observation.baseOutcomes.get(baseStep)).toBe(expectedOutcome);
          expect(observation.extendedOutcomes.get(extendedStep)).toBe(expectedOutcome);
        }
        expect(observation.extendedOutcomes.get(insertionIndex + 1)).toBe(
          VALIDATION_PIPELINE_DATA.outcome.pass,
        );
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});
