import { allCommand } from "@/commands/validation";
import { formatValidationNoProblemsMessage } from "@/commands/validation/messages";
import type { ValidationCommandResult } from "@/commands/validation/types";
import {
  VALIDATION_STAGE_PARTICIPATION,
  type ValidationStage,
  type ValidationStageContext,
} from "@/validation/languages/types";
import { validationPipelineStages } from "@/validation/registry";
import {
  VALIDATION_PIPELINE_DATA,
  type ValidationStableVerdictScenario,
  type ValidationStepOutcome,
} from "@testing/generators/validation/validation";

export const IN_MEMORY_VALIDATION_ROOT = "/in-memory-validation-root";
const OVERRIDE_METADATA_TEST_STAGE_NAME = "Override metadata test";
const OVERRIDE_METADATA_TEST_DESCRIPTION = "Override metadata test flag";
const OVERRIDE_METADATA_TEST_REASON = "override-metadata-test";

export const OVERRIDE_METADATA_TEST_FLAG = "--override-metadata-test";
export const COLLIDING_OVERRIDE_METADATA_TEST_FLAG = "--overrideMetadata-test";
export const UNSUPPORTED_OVERRIDE_METADATA_FLAGS = [
  "--no-override-metadata-test",
  "--override-metadata-test <value>",
  "--override-metadata-test, -o",
  "--overrideMetadataTest",
] as const;

export interface ValidationPipelineDeferred {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

export interface ObservedValidationStageContext {
  readonly name: string;
  readonly context: ValidationStageContext;
}

export function createValidationDeferred(): ValidationPipelineDeferred {
  let resolvePromise: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });
  if (resolvePromise === undefined) throw new Error("validation deferred resolver was not initialized");
  return { promise, resolve: resolvePromise };
}

export function validationParticipationPolicy(stageName: string): ValidationStage["participation"] {
  const stage = validationPipelineStages.find((candidate) => candidate.name === stageName);
  if (stage === undefined) throw new Error(`validation registry has no ${stageName} stage`);
  return stage.participation;
}

export function controlledValidationStages(
  observedContexts: ObservedValidationStageContext[] = [],
): ValidationStage[] {
  return validationPipelineStages.map((stage): ValidationStage => ({
    ...stage,
    run: async (context) => {
      observedContexts.push({ name: stage.name, context });
      return {
        exitCode: VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
        output: formatValidationNoProblemsMessage(stage.name),
      };
    },
  }));
}

export function extractStepOutcomes(stdout: string): Map<number, ValidationStepOutcome> {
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

export interface StepLineMarker {
  readonly stepNumber: number;
  readonly totalSteps: number;
}

export const VALIDATION_STEP_LINE_PATTERNS = {
  completionLine: /^\[\d+\/\d+\]/u,
  canonicalProblemWord: /\bproblems?\b/u,
  skippedStep: /\bskipped\b/u,
} as const;

export function extractStepCompletionLines(output: string): readonly string[] {
  return output
    .split(VALIDATION_PIPELINE_DATA.outputLineSeparator)
    .filter((line) => VALIDATION_STEP_LINE_PATTERNS.completionLine.test(line));
}

export function extractStepLineMarkers(stdout: string): readonly StepLineMarker[] {
  return [...stdout.matchAll(VALIDATION_PIPELINE_DATA.stepLinePattern)].map((match) => ({
    stepNumber: Number(match[1]),
    totalSteps: Number(match[2]),
  }));
}

export interface StableVerdictRun {
  readonly result: ValidationCommandResult;
  readonly executedStageVerdicts: readonly ValidationCommandResult[];
}

/** Runs `allCommand` once over controlled in-memory stages and returns the aggregate result and per-stage verdicts. */
export async function executeStableVerdictRun(scenario: ValidationStableVerdictScenario): Promise<StableVerdictRun> {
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

export interface AdditiveStageObservation {
  readonly stageCount: number;
  readonly baseOutcomes: ReadonlyMap<number, ValidationStepOutcome>;
  readonly extendedOutcomes: ReadonlyMap<number, ValidationStepOutcome>;
}

/** Runs `allCommand` over baseline and stage-extended in-memory pipelines and returns their parsed step outcomes. */
export async function observeAdditiveStagePipeline(input: {
  readonly addedStageName: string;
  readonly insertionIndex: number;
  readonly stageFailures: readonly boolean[];
}): Promise<AdditiveStageObservation> {
  const existingStages = validationPipelineStages.map((stage, index): ValidationStage => ({
    ...stage,
    failsPipeline: true,
    run: () =>
      Promise.resolve({
        exitCode: input.stageFailures[index]
          ? VALIDATION_PIPELINE_DATA.exitCodes.FAILURE
          : VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
        output: input.stageFailures[index]
          ? stage.name
          : formatValidationNoProblemsMessage(stage.name),
      }),
  }));
  const base = await allCommand({ cwd: IN_MEMORY_VALIDATION_ROOT }, { stages: existingStages });
  const addedStage: ValidationStage = {
    name: input.addedStageName,
    failsPipeline: true,
    participation: validationParticipationPolicy(VALIDATION_PIPELINE_DATA.stageNames.TYPESCRIPT),
    run: () =>
      Promise.resolve({
        exitCode: VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
        output: formatValidationNoProblemsMessage(input.addedStageName),
      }),
  };
  const extendedStages = [
    ...existingStages.slice(0, input.insertionIndex),
    addedStage,
    ...existingStages.slice(input.insertionIndex),
  ];
  const extended = await allCommand({ cwd: IN_MEMORY_VALIDATION_ROOT }, { stages: extendedStages });
  return {
    stageCount: existingStages.length,
    baseOutcomes: extractStepOutcomes(base.output),
    extendedOutcomes: extractStepOutcomes(extended.output),
  };
}

/** Constructs a minimal in-memory `ValidationStage` carrying the supplied override flag. */
export function validationOverrideMetadataTestStage(flag: string): ValidationStage {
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
