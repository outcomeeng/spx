import { join } from "node:path";
import { expect } from "vitest";

import { allCommand } from "@/commands/validation/all";
import { formatSummary } from "@/commands/validation/format";
import { KNIP_VALIDATION_STEP_NAME, knipCommand } from "@/commands/validation/knip";
import {
  formatTypeScriptAbsentSkipMessage,
  formatValidationNoProblemsMessage,
  VALIDATION_COMMAND_OUTPUT,
  VALIDATION_EXIT_CODES,
  VALIDATION_STAGE_DISPLAY_NAMES,
  VALIDATION_STREAMED_STAGE_RESULT,
} from "@/commands/validation/messages";
import { VALIDATION_STREAMED_TERMINAL_OUTPUT, type ValidationStageCompletion } from "@/commands/validation/types";
import { VALIDATION_KNIP_SUBSECTION } from "@/validation/config/descriptor";
import { TOOL_DISCOVERY } from "@/validation/discovery/constants";
import type { ValidationStageContext } from "@/validation/languages/types";
import { runKnipStage } from "@/validation/languages/typescript";
import { validationPipelineStages } from "@/validation/registry";
import { KNIP_COMMAND_TOKENS, KNIP_LOCAL_BIN_SEGMENTS } from "@/validation/steps/knip";
import type { ValidationSubprocessOutputStreams } from "@/validation/steps/subprocess-output";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import {
  arbitraryDiscoveredKnipExecutablePath,
  VALIDATION_PIPELINE_DATA,
} from "@testing/generators/validation/validation";
import { type LiteralFixtureEnv, withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { validationConfigSection } from "@testing/harnesses/validation/configuration";
import {
  createRecordingKnipCommandDeps,
  createScopedKnipRecording,
  type KnipDiscoveryCall,
  type KnipValidationCall,
} from "@testing/harnesses/validation/knip-support";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";
import { collectHarnessTestCases, describe, it } from "@testing/harnesses/vitest-registration";

function recordingOutputStreams(
  stdout: string[],
  stderr: string[],
): ValidationSubprocessOutputStreams {
  return {
    stdout: { write: (chunk) => stdout.push(Buffer.from(chunk).toString()) > 0 },
    stderr: { write: (chunk) => stderr.push(Buffer.from(chunk).toString()) > 0 },
  };
}

function knipFileDepsFor(env: LiteralFixtureEnv) {
  return {
    files: env.files,
    languageDetectionDeps: env.languageDetectionDeps,
    scopeDeps: env.scopeDeps,
    knipDeps: env.knipDeps,
  };
}

export const unusedCodeScenarioCases = collectHarnessTestCases(() => {
  describe("Knip unused-code scenarios", () => {
    it("runs Knip for an enabled TypeScript project", async () => {
      await withLiteralFixtureEnv(
        validationConfigSection(VALIDATION_KNIP_SUBSECTION, true),
        async (env) => {
          const sourceFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
          const validationCalls: KnipValidationCall[] = [];
          const runner = new RecordingSpawnOptionsRunner();
          await env.writeTsConfigMarker();
          await env.writeSourceFile(
            sourceFilePath,
            sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral()),
          );

          const result = await knipCommand(
            { cwd: env.productDir, files: [sourceFilePath] },
            createRecordingKnipCommandDeps(
              env.productDir,
              validationCalls,
              runner,
              [],
              undefined,
              knipFileDepsFor(env),
            ),
          );

          expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
          expect(result.output).toBe(VALIDATION_COMMAND_OUTPUT.KNIP_SUCCESS);
          expect(validationCalls).toHaveLength(1);
          expect(runner.commands).toEqual([join(env.productDir, ...KNIP_LOCAL_BIN_SEGMENTS)]);
        },
      );
    });

    it("reports configured Knip disablement", async () => {
      await withLiteralFixtureEnv(
        validationConfigSection(VALIDATION_KNIP_SUBSECTION, false),
        async (env) => {
          const validationCalls: KnipValidationCall[] = [];
          const discoveryCalls: KnipDiscoveryCall[] = [];
          await env.writeTsConfigMarker();

          const result = await knipCommand(
            { cwd: env.productDir },
            createRecordingKnipCommandDeps(
              env.productDir,
              validationCalls,
              new RecordingSpawnOptionsRunner(),
              discoveryCalls,
              undefined,
              knipFileDepsFor(env),
            ),
          );

          expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
          expect(result.output).toBe(VALIDATION_COMMAND_OUTPUT.KNIP_DISABLED);
          expect(validationCalls).toHaveLength(0);
          expect(discoveryCalls).toHaveLength(0);
        },
      );
    });

    it("stops before Knip discovery when TypeScript is absent", async () => {
      await withLiteralFixtureEnv(
        validationConfigSection(VALIDATION_KNIP_SUBSECTION, true),
        async (env) => {
          const validationCalls: KnipValidationCall[] = [];
          const discoveryCalls: KnipDiscoveryCall[] = [];

          const result = await knipCommand(
            { cwd: env.productDir },
            createRecordingKnipCommandDeps(
              env.productDir,
              validationCalls,
              new RecordingSpawnOptionsRunner(),
              discoveryCalls,
              undefined,
              knipFileDepsFor(env),
            ),
          );

          expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
          expect(result.output).toBe(
            formatTypeScriptAbsentSkipMessage(VALIDATION_STAGE_DISPLAY_NAMES.KNIP),
          );
          expect(validationCalls).toHaveLength(0);
          expect(discoveryCalls).toHaveLength(0);
        },
      );
    });

    it("forwards explicit TypeScript file scope to Knip", async () => {
      await withLiteralFixtureEnv(
        validationConfigSection(VALIDATION_KNIP_SUBSECTION, true),
        async (env) => {
          const sourceFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
          const validationCalls: KnipValidationCall[] = [];
          const { runner, scopedIncludes } = createScopedKnipRecording((path) => env.files.readTextSync(path));
          await env.writeTsConfigMarker();
          await env.writeSourceFile(
            sourceFilePath,
            sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral()),
          );

          const result = await knipCommand(
            { cwd: env.productDir, files: [sourceFilePath] },
            createRecordingKnipCommandDeps(
              env.productDir,
              validationCalls,
              runner,
              [],
              undefined,
              knipFileDepsFor(env),
            ),
          );

          expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
          expect(validationCalls).toEqual([
            {
              productDir: env.productDir,
              toolPath: join(env.productDir, ...KNIP_LOCAL_BIN_SEGMENTS),
              typescriptScope: {
                directories: [],
                filePatterns: [sourceFilePath],
                excludePatterns: [],
                filteredByValidationPaths: true,
                filteredByValidationPathIncludes: true,
                filteredByValidationPathNoMatches: false,
              },
            },
          ]);
          expect(result.output).toBe(VALIDATION_COMMAND_OUTPUT.KNIP_SUCCESS);
          expect(scopedIncludes).toEqual([[join(env.productDir, sourceFilePath)]]);
          expect(VALIDATION_PIPELINE_DATA.stageNames.KNIP).toBe(VALIDATION_STAGE_DISPLAY_NAMES.KNIP);
        },
      );
    });

    it("reports unavailable Knip without running validation", async () => {
      await withLiteralFixtureEnv(
        validationConfigSection(VALIDATION_KNIP_SUBSECTION, true),
        async (env) => {
          const validationCalls: KnipValidationCall[] = [];
          await env.writeTsConfigMarker();
          const deps = createRecordingKnipCommandDeps(
            env.productDir,
            validationCalls,
            undefined,
            [],
            undefined,
            knipFileDepsFor(env),
          );

          const result = await knipCommand(
            { cwd: env.productDir },
            {
              ...deps,
              discoverTool: async () => ({
                found: false,
                notFound: {
                  tool: KNIP_COMMAND_TOKENS.COMMAND,
                  reason: TOOL_DISCOVERY.MESSAGES.NOT_FOUND_REASON(KNIP_COMMAND_TOKENS.COMMAND),
                },
              }),
            },
          );

          expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
          expect(result.output).toBe(
            TOOL_DISCOVERY.MESSAGES.SKIP_FORMAT(
              KNIP_VALIDATION_STEP_NAME,
              KNIP_COMMAND_TOKENS.COMMAND,
            ),
          );
          expect(validationCalls).toHaveLength(0);
        },
      );
    });

    it("reports Knip subprocess failure details", async () => {
      await withLiteralFixtureEnv(
        validationConfigSection(VALIDATION_KNIP_SUBSECTION, true),
        async (env) => {
          const sourceFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
          const failureDetail = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
          const validationCalls: KnipValidationCall[] = [];
          const runner = new RecordingSpawnOptionsRunner({
            script: { stdout: failureDetail, closeCode: VALIDATION_EXIT_CODES.FAILURE },
          });
          await env.writeTsConfigMarker();
          await env.writeSourceFile(
            sourceFilePath,
            sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral()),
          );

          const result = await knipCommand(
            { cwd: env.productDir, files: [sourceFilePath] },
            createRecordingKnipCommandDeps(
              env.productDir,
              validationCalls,
              runner,
              [],
              undefined,
              knipFileDepsFor(env),
            ),
          );

          expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
          expect(result.output).toBe(failureDetail);
          expect(validationCalls).toHaveLength(1);
        },
      );
    });

    it("reports Knip subprocess failure details emitted only on stderr", async () => {
      await withLiteralFixtureEnv(
        validationConfigSection(VALIDATION_KNIP_SUBSECTION, true),
        async (env) => {
          const sourceFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
          const failureDetail = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
          const validationCalls: KnipValidationCall[] = [];
          const runner = new RecordingSpawnOptionsRunner({
            script: { stderr: failureDetail, closeCode: VALIDATION_EXIT_CODES.FAILURE },
          });
          await env.writeTsConfigMarker();
          await env.writeSourceFile(
            sourceFilePath,
            sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral()),
          );

          const result = await knipCommand(
            { cwd: env.productDir, files: [sourceFilePath] },
            createRecordingKnipCommandDeps(
              env.productDir,
              validationCalls,
              runner,
              [],
              undefined,
              knipFileDepsFor(env),
            ),
          );

          expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
          expect(result.output).toBe(failureDetail);
          expect(validationCalls).toHaveLength(1);
        },
      );
    });
  });
});

export const unusedCodePropertyCases = collectHarnessTestCases(() => {
  describe("Knip unused-code properties", () => {
    it("spawns every executable path returned by discovery", async () => {
      await withLiteralFixtureEnv(
        validationConfigSection(VALIDATION_KNIP_SUBSECTION, true),
        async (env) => {
          const sourceFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
          await env.writeTsConfigMarker();
          await env.writeSourceFile(
            sourceFilePath,
            sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral()),
          );

          await assertProperty(
            arbitraryDiscoveredKnipExecutablePath(env.productDir),
            async (discoveredToolPath) => {
              const validationCalls: KnipValidationCall[] = [];
              const runner = new RecordingSpawnOptionsRunner();

              const result = await knipCommand(
                { cwd: env.productDir, files: [sourceFilePath] },
                createRecordingKnipCommandDeps(
                  env.productDir,
                  validationCalls,
                  runner,
                  [],
                  discoveredToolPath,
                  knipFileDepsFor(env),
                ),
              );

              expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
              expect(runner.commands).toEqual([discoveredToolPath]);
            },
            { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
          );
        },
      );
    });
  });
});

interface StreamingKnipPipelineRun {
  readonly result: Awaited<ReturnType<typeof allCommand>>;
  readonly streamedStdout: readonly string[];
  readonly streamedStderr: readonly string[];
  readonly stageCompletions: readonly ValidationStageCompletion[];
}

/**
 * Run `validation all` over a fixture with only the Knip stage swapped for a
 * streaming double, so a compliance case can assert how the Knip stage carries
 * streamed detail and its terminal verdict on either the passing or failing path.
 */
async function runFullPipelineWithStreamingKnip(
  env: LiteralFixtureEnv,
  sourceFilePath: string,
  runner: RecordingSpawnOptionsRunner,
): Promise<StreamingKnipPipelineRun> {
  const validationCalls: KnipValidationCall[] = [];
  const streamedStdout: string[] = [];
  const streamedStderr: string[] = [];
  const stageCompletions: ValidationStageCompletion[] = [];
  await env.writeTsConfigMarker();
  await env.writeSourceFile(
    sourceFilePath,
    sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral()),
  );
  const knipDeps = createRecordingKnipCommandDeps(
    env.productDir,
    validationCalls,
    runner,
    [],
    undefined,
    knipFileDepsFor(env),
  );
  const fullPipelineStages = validationPipelineStages.map((stage) =>
    stage.name === VALIDATION_STAGE_DISPLAY_NAMES.KNIP
      ? {
        ...stage,
        run: (context: ValidationStageContext) =>
          runKnipStage(context, {
            knipCommand: (options) => knipCommand(options, knipDeps),
          }),
      }
      : {
        ...stage,
        run: async () => ({
          exitCode: VALIDATION_EXIT_CODES.SUCCESS,
          output: formatValidationNoProblemsMessage(stage.name),
        }),
      }
  );
  const result = await allCommand({
    cwd: env.productDir,
    files: [sourceFilePath],
    validationStages: fullPipelineStages,
    onStageComplete: (completion) => stageCompletions.push(completion),
    outputStreams: recordingOutputStreams(streamedStdout, streamedStderr),
  });
  return { result, streamedStdout, streamedStderr, stageCompletions };
}

export const unusedCodeComplianceCases = collectHarnessTestCases(() => {
  describe("Knip unused-code compliance", () => {
    it("emits one terminal verdict after full-pipeline Knip detail streams", async () => {
      await withLiteralFixtureEnv(
        validationConfigSection(VALIDATION_KNIP_SUBSECTION, true),
        async (env) => {
          const sourceFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
          const failureDetail = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
          const runner = new RecordingSpawnOptionsRunner({
            script: { stdout: failureDetail, closeCode: VALIDATION_EXIT_CODES.FAILURE },
          });
          const { result, streamedStdout, streamedStderr, stageCompletions } = await runFullPipelineWithStreamingKnip(
            env,
            sourceFilePath,
            runner,
          );

          expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.FAILURE);
          expect(streamedStdout).toEqual([failureDetail]);
          expect(streamedStderr).toHaveLength(0);
          const knipCompletions = stageCompletions.filter(
            (completion) => completion.stageName === VALIDATION_STAGE_DISPLAY_NAMES.KNIP,
          );
          expect(stageCompletions).toHaveLength(validationPipelineStages.length);
          expect(knipCompletions).toHaveLength(1);
          expect(knipCompletions[0]?.result.output).toBe(failureDetail);
          expect(knipCompletions[0]?.result.terminalOutput).toBe(
            VALIDATION_STREAMED_TERMINAL_OUTPUT,
          );
          expect(knipCompletions[0]?.output).toContain(VALIDATION_STREAMED_STAGE_RESULT);
          expect(result.output.split(VALIDATION_STREAMED_STAGE_RESULT)).toHaveLength(2);
          const terminalSummary = formatSummary({
            success: false,
            totalDurationMs: result.durationMs ?? 0,
          });
          expect(result.output).not.toContain(terminalSummary);
          expect(result.terminalOutput).toBe(`\n${terminalSummary}`);
        },
      );
    });

    it("carries the detail and one terminal verdict when a passing Knip run streams", async () => {
      await withLiteralFixtureEnv(
        validationConfigSection(VALIDATION_KNIP_SUBSECTION, true),
        async (env) => {
          const sourceFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
          const successDetail = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
          const runner = new RecordingSpawnOptionsRunner({
            script: { stdout: successDetail, closeCode: VALIDATION_EXIT_CODES.SUCCESS },
          });
          const { result, streamedStdout, streamedStderr, stageCompletions } = await runFullPipelineWithStreamingKnip(
            env,
            sourceFilePath,
            runner,
          );

          expect(streamedStdout).toEqual([successDetail]);
          expect(streamedStderr).toHaveLength(0);
          const knipCompletions = stageCompletions.filter(
            (completion) => completion.stageName === VALIDATION_STAGE_DISPLAY_NAMES.KNIP,
          );
          expect(knipCompletions).toHaveLength(1);
          expect(knipCompletions[0]?.result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
          expect(knipCompletions[0]?.result.output).toContain(successDetail);
          expect(knipCompletions[0]?.result.terminalOutput).toBe(
            VALIDATION_STREAMED_TERMINAL_OUTPUT,
          );
          expect(knipCompletions[0]?.output).toContain(VALIDATION_STREAMED_STAGE_RESULT);
          expect(result.output.split(VALIDATION_STREAMED_STAGE_RESULT)).toHaveLength(2);
        },
      );
    });
  });
});
