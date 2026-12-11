import { expect } from "vitest";

import { allCommand } from "@/commands/validation";
import { formatValidationNoProblemsMessage } from "@/commands/validation/messages";
import type { ValidationCommandResult } from "@/commands/validation/types";
import { deriveValidationAllOverrideCliOptions } from "@/interfaces/cli/validation";
import {
  validationAllBuiltInCliOptions,
  validationCliDefinition,
  validationCommonCliOptions,
} from "@/interfaces/cli/validation-contract";
import { VALIDATION_STAGE_PARTICIPATION, type ValidationStage } from "@/validation/languages/types";
import { validationPipelineStages } from "@/validation/registry";
import {
  arbitraryValidationAdditiveStageScenario,
  arbitraryValidationStableVerdictScenario,
  VALIDATION_PIPELINE_DATA,
  type ValidationStableVerdictScenario,
  type ValidationStepOutcome,
} from "@testing/generators/validation/validation";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { collectHarnessTestCases, describe, it } from "@testing/harnesses/vitest-registration";

const IN_MEMORY_VALIDATION_ROOT = "/in-memory-validation-root";
const OVERRIDE_METADATA_TEST_STAGE_NAME = "Override metadata test";
const OVERRIDE_METADATA_TEST_FLAG = "--override-metadata-test";
const OVERRIDE_METADATA_TEST_DESCRIPTION = "Override metadata test flag";
const OVERRIDE_METADATA_TEST_REASON = "override-metadata-test";
const UNSUPPORTED_OVERRIDE_METADATA_FLAGS = [
  "--no-override-metadata-test",
  "--override-metadata-test <value>",
  "--override-metadata-test, -o",
  "--overrideMetadataTest",
] as const;
const COLLIDING_OVERRIDE_METADATA_TEST_FLAG = "--overrideMetadata-test";

function validationParticipationPolicy(stageName: string): ValidationStage["participation"] {
  const stage = validationPipelineStages.find((candidate) => candidate.name === stageName);
  if (stage === undefined) throw new Error(`validation registry has no ${stageName} stage`);
  return stage.participation;
}

function extractStepOutcomes(stdout: string): Map<number, ValidationStepOutcome> {
  const outcomes = new Map<number, ValidationStepOutcome>();
  for (const line of stdout.split(VALIDATION_PIPELINE_DATA.outputLineSeparator)) {
    const match = [...line.matchAll(VALIDATION_PIPELINE_DATA.stepLinePattern)].at(0);
    if (!match) continue;
    const step = Number(match[1]);
    if (line.includes("✓")) {
      outcomes.set(step, VALIDATION_PIPELINE_DATA.outcome.pass);
    } else if (line.includes("⏭") || line.startsWith("Skipping") || line.includes("skipped")) {
      outcomes.set(step, VALIDATION_PIPELINE_DATA.outcome.skip);
    } else {
      outcomes.set(step, VALIDATION_PIPELINE_DATA.outcome.fail);
    }
  }
  return outcomes;
}

interface StableVerdictRun {
  readonly result: ValidationCommandResult;
  readonly executedStageVerdicts: readonly ValidationCommandResult[];
}

async function executeStableVerdictRun(scenario: ValidationStableVerdictScenario): Promise<StableVerdictRun> {
  const executedStageVerdicts: ValidationCommandResult[] = [];
  const validationStages = validationPipelineStages.map(
    (stage, index): ValidationStage => ({
      name: stage.name,
      failsPipeline: true,
      participation: stage.participation,
      run: () => {
        const result = {
          exitCode: scenario.stageFailures[index]
            ? VALIDATION_PIPELINE_DATA.exitCodes.FAILURE
            : VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
          output: scenario.stageFailures[index]
            ? stage.name
            : formatValidationNoProblemsMessage(stage.name),
        };
        executedStageVerdicts.push(result);
        return Promise.resolve(result);
      },
    }),
  );
  const result = await allCommand(
    { cwd: IN_MEMORY_VALIDATION_ROOT, ...scenario.commandOptions, validationStages },
    { now: () => 0 },
  );
  return { result, executedStageVerdicts };
}

function validationOverrideMetadataTestStage(flag: string): ValidationStage {
  return {
    name: OVERRIDE_METADATA_TEST_STAGE_NAME,
    failsPipeline: true,
    participation: {
      default: VALIDATION_STAGE_PARTICIPATION.RUN,
      override: {
        flag: flag as `--${string}`,
        description: OVERRIDE_METADATA_TEST_DESCRIPTION,
      },
      skipReason: OVERRIDE_METADATA_TEST_REASON,
    },
    run: () => Promise.resolve({ exitCode: VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS, output: "" }),
  };
}

export function expectValidationAllOverrideMetadataRejectsUnsupportedFlags(): void {
  for (const flag of UNSUPPORTED_OVERRIDE_METADATA_FLAGS) {
    expect(() => deriveValidationAllOverrideCliOptions([validationOverrideMetadataTestStage(flag)])).toThrow();
  }
  expect(() =>
    deriveValidationAllOverrideCliOptions([
      validationOverrideMetadataTestStage(OVERRIDE_METADATA_TEST_FLAG),
      validationOverrideMetadataTestStage(COLLIDING_OVERRIDE_METADATA_TEST_FLAG),
    ])
  ).toThrow();
  for (
    const flag of [
      validationAllBuiltInCliOptions.fix.flag,
      validationCommonCliOptions.scope.flag,
      validationCommonCliOptions.quiet.flag,
      validationCommonCliOptions.json.flag,
      validationCliDefinition.commanderHelpOperands.longFlag,
    ]
  ) {
    expect(() => deriveValidationAllOverrideCliOptions([validationOverrideMetadataTestStage(flag)])).toThrow();
  }
  expect(() =>
    deriveValidationAllOverrideCliOptions([{
      ...validationOverrideMetadataTestStage(OVERRIDE_METADATA_TEST_FLAG),
      participation: {
        ...validationOverrideMetadataTestStage(OVERRIDE_METADATA_TEST_FLAG).participation,
        skipReason: "",
      },
    }])
  ).toThrow();
}

export const validationPipelinePropertyCases = collectHarnessTestCases(() => {
  describe("validation pipeline properties", () => {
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
          const existingStages = validationPipelineStages.map((stage, index): ValidationStage => ({
            ...stage,
            failsPipeline: true,
            run: () =>
              Promise.resolve({
                exitCode: stageFailures[index]
                  ? VALIDATION_PIPELINE_DATA.exitCodes.FAILURE
                  : VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
                output: stageFailures[index]
                  ? stage.name
                  : formatValidationNoProblemsMessage(stage.name),
              }),
          }));
          const base = await allCommand(
            { cwd: IN_MEMORY_VALIDATION_ROOT },
            { stages: existingStages },
          );
          const addedStage: ValidationStage = {
            name: addedStageName,
            failsPipeline: true,
            participation: validationParticipationPolicy(VALIDATION_PIPELINE_DATA.stageNames.TYPESCRIPT),
            run: () =>
              Promise.resolve({
                exitCode: VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
                output: formatValidationNoProblemsMessage(addedStageName),
              }),
          };
          const extendedStages = [
            ...existingStages.slice(0, insertionIndex),
            addedStage,
            ...existingStages.slice(insertionIndex),
          ];
          const extended = await allCommand(
            { cwd: IN_MEMORY_VALIDATION_ROOT },
            { stages: extendedStages },
          );

          const baseOutcomes = extractStepOutcomes(base.output);
          const extendedOutcomes = extractStepOutcomes(extended.output);
          for (const [index] of existingStages.entries()) {
            const baseStep = index + 1;
            const extendedStep = index < insertionIndex ? baseStep : baseStep + 1;
            const expectedOutcome = stageFailures[index]
              ? VALIDATION_PIPELINE_DATA.outcome.fail
              : VALIDATION_PIPELINE_DATA.outcome.pass;
            expect(baseOutcomes.get(baseStep)).toBe(expectedOutcome);
            expect(extendedOutcomes.get(extendedStep)).toBe(expectedOutcome);
          }
          expect(extendedOutcomes.get(insertionIndex + 1)).toBe(VALIDATION_PIPELINE_DATA.outcome.pass);
        },
        { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
      );
    });
  });
});
