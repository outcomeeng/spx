import { describe, expect, it } from "vitest";

import { createValidationDomain } from "@/interfaces/cli/validation";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import type { ValidationStage } from "@/validation/languages/types";
import { validationPipelineStages } from "@/validation/registry";
import { VALIDATION_SCOPES } from "@/validation/types";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import {
  createInMemoryCanonicalPathResolver,
  createInMemoryValidationDomain,
  IN_MEMORY_VALIDATION_PRODUCT_DIR,
  runValidationInProcess,
  sampleValidationSourceDirectoryPath,
  sampleValidationSourceFilePath,
  validationProductionScopeOperands,
} from "@testing/harnesses/validation/cli-in-memory";
import {
  controlledValidationStages,
  createValidationDeferred,
  extractStepLineMarkers,
  type ObservedValidationStageContext,
  validationParticipationPolicy,
} from "@testing/harnesses/validation/pipeline-in-memory";

const inMemoryProductContext = {
  processCwd: () => IN_MEMORY_VALIDATION_PRODUCT_DIR,
  resolveProductDir: () => ({ productDir: IN_MEMORY_VALIDATION_PRODUCT_DIR, isGitRepo: true }),
};

describe("validation pipeline in-memory scenarios", () => {
  it("forwards production scope through CLI dispatch to allCommand and every participating stage", async () => {
    const observedContexts: ObservedValidationStageContext[] = [];
    const stages = controlledValidationStages(observedContexts);
    const recorder = createInMemoryValidationDomain({
      succeed: true,
      validationStages: stages,
    });

    const result = await runValidationInProcess(
      [validationCliDefinition.subcommands.all.commandName, ...validationProductionScopeOperands()],
      { domain: recorder.domain, ...inMemoryProductContext },
    );

    expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
    expect(recorder.calls).toHaveLength(1);
    expect(recorder.calls[0]?.commandName).toBe(validationCliDefinition.subcommands.all.commandName);
    expect(recorder.calls[0]?.options.scope).toBe(VALIDATION_SCOPES.PRODUCTION);
    expect(observedContexts).toHaveLength(validationPipelineStages.length);
    expect(observedContexts.every(({ context }) => context.scope === VALIDATION_SCOPES.PRODUCTION)).toBe(true);
    expect(extractStepLineMarkers(result.stdout).map((marker) => marker.stepNumber)).toEqual(
      VALIDATION_PIPELINE_DATA.expectedStepNumbers,
    );
  });

  it("forwards positional file and directory operands through CLI dispatch to allCommand and every stage", async () => {
    const filePath = sampleValidationSourceFilePath();
    const fileContexts: ObservedValidationStageContext[] = [];
    const fileRecorder = createInMemoryValidationDomain({
      succeed: true,
      validationStages: controlledValidationStages(fileContexts),
    });

    const fileResult = await runValidationInProcess(
      [validationCliDefinition.subcommands.all.commandName, filePath],
      { domain: fileRecorder.domain, ...inMemoryProductContext },
    );

    expect(fileResult.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
    expect(fileRecorder.calls).toHaveLength(1);
    expect(fileRecorder.calls[0]?.options.files).toEqual([filePath]);
    expect(fileRecorder.calls[0]?.options.scope).toBe(VALIDATION_SCOPES.FULL);
    expect(fileContexts).toHaveLength(validationPipelineStages.length);
    expect(fileContexts.every(({ context }) => context.files?.join(",") === filePath)).toBe(true);

    const directoryPath = sampleValidationSourceDirectoryPath();
    const directoryContexts: ObservedValidationStageContext[] = [];
    const directoryRecorder = createInMemoryValidationDomain({
      succeed: true,
      validationStages: controlledValidationStages(directoryContexts),
    });

    const directoryResult = await runValidationInProcess(
      [validationCliDefinition.subcommands.all.commandName, directoryPath],
      { domain: directoryRecorder.domain, ...inMemoryProductContext },
    );

    expect(directoryResult.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
    expect(directoryRecorder.calls).toHaveLength(1);
    expect(directoryRecorder.calls[0]?.options.files).toEqual([directoryPath]);
    expect(directoryRecorder.calls[0]?.options.scope).toBe(VALIDATION_SCOPES.FULL);
    expect(directoryContexts).toHaveLength(validationPipelineStages.length);
    expect(directoryContexts.every(({ context }) => context.files?.join(",") === directoryPath)).toBe(true);
  });

  it("streams stage results to stdout as each stage completes in execution order", async () => {
    const secondStageStarted = createValidationDeferred();
    const releaseSecondStage = createValidationDeferred();
    const streamedOutput: string[] = [];
    const stages: readonly ValidationStage[] = [
      {
        name: VALIDATION_PIPELINE_DATA.stageNames.ESLINT,
        failsPipeline: true,
        participation: validationParticipationPolicy(VALIDATION_PIPELINE_DATA.stageNames.ESLINT),
        run: async () => ({
          exitCode: VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
          output: VALIDATION_PIPELINE_DATA.stageNames.ESLINT,
        }),
      },
      {
        name: VALIDATION_PIPELINE_DATA.stageNames.TYPESCRIPT,
        failsPipeline: true,
        participation: validationParticipationPolicy(VALIDATION_PIPELINE_DATA.stageNames.TYPESCRIPT),
        run: async () => {
          secondStageStarted.resolve();
          await releaseSecondStage.promise;
          return {
            exitCode: VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
            output: VALIDATION_PIPELINE_DATA.stageNames.TYPESCRIPT,
          };
        },
      },
    ];

    const domain = createValidationDomain({
      validationStages: stages,
      resolveCanonicalPath: createInMemoryCanonicalPathResolver({
        [IN_MEMORY_VALIDATION_PRODUCT_DIR]: IN_MEMORY_VALIDATION_PRODUCT_DIR,
      }),
    });
    const run = runValidationInProcess(
      [validationCliDefinition.subcommands.all.commandName],
      {
        domain,
        ...inMemoryProductContext,
        writeStdout: (output) => streamedOutput.push(output),
      },
    );
    await secondStageStarted.promise;
    try {
      expect(streamedOutput).toHaveLength(1);
      expect(streamedOutput[0]).toContain(VALIDATION_PIPELINE_DATA.stageNames.ESLINT);
    } finally {
      releaseSecondStage.resolve();
    }

    const result = await run;
    expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
    expect(result.stdout.indexOf(VALIDATION_PIPELINE_DATA.stageNames.ESLINT)).toBeLessThan(
      result.stdout.indexOf(VALIDATION_PIPELINE_DATA.stageNames.TYPESCRIPT),
    );

    const fullResult = await runValidationInProcess(
      [validationCliDefinition.subcommands.all.commandName],
      {
        domain: createValidationDomain({
          validationStages: controlledValidationStages(),
          resolveCanonicalPath: createInMemoryCanonicalPathResolver({
            [IN_MEMORY_VALIDATION_PRODUCT_DIR]: IN_MEMORY_VALIDATION_PRODUCT_DIR,
          }),
        }),
        ...inMemoryProductContext,
      },
    );
    const markers = extractStepLineMarkers(fullResult.stdout);
    expect(markers.map((marker) => marker.stepNumber)).toEqual(VALIDATION_PIPELINE_DATA.expectedStepNumbers);
    expect(markers.map((marker) => marker.totalSteps)).toEqual(
      VALIDATION_PIPELINE_DATA.expectedStepNumbers.map(() => VALIDATION_PIPELINE_DATA.totalSteps),
    );
  });
});
