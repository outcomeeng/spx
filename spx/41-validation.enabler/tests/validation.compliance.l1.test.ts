import { describe, expect, it } from "vitest";

import { allCommand } from "@/commands/validation";
import {
  formatValidationNoProblemsMessage,
  formatValidationProblemsFoundMessage,
} from "@/commands/validation/messages";
import { ALL_VALIDATION_JSON_FIELD, type AllValidationJsonOutput } from "@/commands/validation/types";
import { VALIDATION_STAGE_PARTICIPATION, type ValidationStage } from "@/validation/languages/types";
import { validationPipelineStages } from "@/validation/registry";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import {
  controlledValidationStages,
  extractStepCompletionLines,
  extractStepLineMarkers,
  IN_MEMORY_VALIDATION_ROOT,
  VALIDATION_STEP_LINE_PATTERNS,
} from "@testing/harnesses/validation/pipeline-in-memory";

describe("validation pipeline compliance", () => {
  it("runs all configured steps regardless of earlier failures without short-circuiting", async () => {
    const executedStageNames: string[] = [];
    const stages = validationPipelineStages.map((stage, index): ValidationStage => ({
      ...stage,
      failsPipeline: true,
      run: async () => {
        executedStageNames.push(stage.name);
        if (index === 0) {
          return {
            exitCode: VALIDATION_PIPELINE_DATA.exitCodes.FAILURE,
            output: formatValidationProblemsFoundMessage(stage.name, { count: 1 }),
          };
        }
        return {
          exitCode: VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
          output: formatValidationNoProblemsMessage(stage.name),
        };
      },
    }));

    const result = await allCommand({ cwd: IN_MEMORY_VALIDATION_ROOT }, { stages });
    const markers = extractStepLineMarkers(result.output);

    expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.FAILURE);
    expect(executedStageNames).toEqual(validationPipelineStages.map((stage) => stage.name));
    expect(markers.map((marker) => marker.stepNumber)).toEqual(VALIDATION_PIPELINE_DATA.expectedStepNumbers);
    expect(markers.map((marker) => marker.totalSteps)).toEqual(
      VALIDATION_PIPELINE_DATA.expectedStepNumbers.map(() => VALIDATION_PIPELINE_DATA.totalSteps),
    );
  });

  it("exits non-zero when any participating failsPipeline stage returns non-zero and preserves JSON diagnostics", async () => {
    for (const failingStage of validationPipelineStages.filter((stage) => stage.failsPipeline)) {
      const stages = validationPipelineStages.map((stage): ValidationStage => ({
        ...stage,
        run: async (context) => {
          if (stage.name === failingStage.name) {
            context.outputStreams?.stdout.write(`${stage.name} diagnostic`);
            return {
              exitCode: VALIDATION_PIPELINE_DATA.exitCodes.FAILURE,
              output: formatValidationProblemsFoundMessage(stage.name, { count: 1 }),
            };
          }
          return {
            exitCode: VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
            output: formatValidationNoProblemsMessage(stage.name),
          };
        },
      }));

      const quietResult = await allCommand({ cwd: IN_MEMORY_VALIDATION_ROOT, quiet: true }, { stages });
      expect(quietResult.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.FAILURE);

      const jsonResult = await allCommand({ cwd: IN_MEMORY_VALIDATION_ROOT, quiet: true, json: true }, { stages });
      const parsed = JSON.parse(jsonResult.output) as AllValidationJsonOutput;
      expect(jsonResult.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.FAILURE);
      expect(parsed.success).toBe(false);
      expect(parsed.steps).toContainEqual(expect.objectContaining({
        [ALL_VALIDATION_JSON_FIELD.NAME]: failingStage.name,
        [ALL_VALIDATION_JSON_FIELD.EXIT_CODE]: VALIDATION_PIPELINE_DATA.exitCodes.FAILURE,
        [ALL_VALIDATION_JSON_FIELD.STDOUT]: expect.stringContaining(failingStage.name),
      }));
    }
  });

  it("uses canonical problem vocabulary on every non-skipped step completion line", async () => {
    const stages = validationPipelineStages.map((stage, index): ValidationStage => ({
      ...stage,
      run: async () => ({
        exitCode: index === 0 ? VALIDATION_PIPELINE_DATA.exitCodes.FAILURE : VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
        output: index === 0
          ? formatValidationProblemsFoundMessage(stage.name, { count: 1 })
          : formatValidationNoProblemsMessage(stage.name),
      }),
    }));

    const result = await allCommand({ cwd: IN_MEMORY_VALIDATION_ROOT }, { stages });
    const completionLines = extractStepCompletionLines(result.output);

    expect(completionLines).toHaveLength(VALIDATION_PIPELINE_DATA.totalSteps);
    for (const line of completionLines) {
      if (VALIDATION_STEP_LINE_PATTERNS.skippedStep.test(line)) continue;
      expect(line).toMatch(VALIDATION_STEP_LINE_PATTERNS.canonicalProblemWord);
    }
  });

  it("annotates every step line with its own duration across passing, failing, and skipped outcomes", async () => {
    const cleanResult = await allCommand(
      { cwd: IN_MEMORY_VALIDATION_ROOT },
      { stages: controlledValidationStages() },
    );
    const cleanLines = cleanResult.output
      .split(VALIDATION_PIPELINE_DATA.outputLineSeparator)
      .filter((line) => [...line.matchAll(VALIDATION_PIPELINE_DATA.stepLinePattern)].length > 0);

    expect(cleanLines).toHaveLength(VALIDATION_PIPELINE_DATA.totalSteps);
    for (const line of cleanLines) {
      expect(line).toMatch(VALIDATION_PIPELINE_DATA.stepDurationPattern);
    }

    const mixedVerdictStages = validationPipelineStages.map((stage): ValidationStage => {
      if (stage.name === VALIDATION_PIPELINE_DATA.stageNames.KNIP) {
        return {
          ...stage,
          participation: {
            ...stage.participation,
            default: VALIDATION_STAGE_PARTICIPATION.SKIP,
            skipReason: stage.name,
          },
        };
      }
      return {
        ...stage,
        run: async () => ({
          exitCode: stage.name === VALIDATION_PIPELINE_DATA.stageNames.TYPESCRIPT
            ? VALIDATION_PIPELINE_DATA.exitCodes.FAILURE
            : VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
          output: stage.name === VALIDATION_PIPELINE_DATA.stageNames.TYPESCRIPT
            ? formatValidationProblemsFoundMessage(stage.name, { count: 1 })
            : formatValidationNoProblemsMessage(stage.name),
        }),
      };
    });
    const mixedResult = await allCommand({ cwd: IN_MEMORY_VALIDATION_ROOT }, { stages: mixedVerdictStages });
    const mixedLines = mixedResult.output
      .split(VALIDATION_PIPELINE_DATA.outputLineSeparator)
      .filter((line) => [...line.matchAll(VALIDATION_PIPELINE_DATA.stepLinePattern)].length > 0);

    expect(mixedLines).toHaveLength(mixedVerdictStages.length);
    for (const line of mixedLines) {
      expect(line).toMatch(VALIDATION_PIPELINE_DATA.stepDurationPattern);
    }
  });
});
