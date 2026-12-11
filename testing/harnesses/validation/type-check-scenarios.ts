/**
 * Level 2: Integration tests for the TypeScript type-check stage via `spx validation ts`.
 *
 * Spec: spx/41-validation.enabler/32-typescript-validation.enabler/32-type-check.enabler/type-check.md
 *
 * Routing: Glue code (Stage 3C) where behavior IS the interaction with tsc
 * via the CLI. Real spawn against real fixture projects (Stage 4 — reliable,
 * safe, cheap, observable). No doubles.
 *
 * Assertions covered:
 *   S1: Clean TypeScript project → tsc exits zero
 *   S2: TypeScript absent → tsc does not execute, no npx install prompt
 *   S3: TypeScript project with type errors → non-zero exit, errors reported
 *   C1: ALWAYS gated on detectTypeScript
 *   C2: NEVER invoke tsc without tsconfig.json
 */

import { chmod, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { execa } from "execa";
import { describe, expect, it } from "vitest";

import { VALIDATION_RUNTIME_ANTI_MARKERS } from "@/commands/validation/runtime-diagnostics";
import {
  TYPESCRIPT_TOOL_DISCOVERY,
  TYPESCRIPT_VALIDATION_MESSAGES,
  typescriptCommand,
  type TypeScriptCommandDeps,
} from "@/commands/validation/typescript";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { EPIPE_CODE, EPIPE_EXIT_CODE, SIGTERM_NAME, UNCAUGHT_EVENT_NAME } from "@/lib/process-lifecycle";
import { TSCONFIG_FILES } from "@/validation/config/scope";
import { detectTypeScript, discoverTool } from "@/validation/discovery";
import {
  TYPESCRIPT_VALIDATION_CONCERN,
  TYPESCRIPT_VALIDATION_STAGE_BY_CONCERN,
} from "@/validation/languages/typescript";
import { validationPipelineStages } from "@/validation/registry";
import { validateTypeScript } from "@/validation/steps/typescript";
import {
  arbitraryDomainLiteral,
  LITERAL_TEST_GENERATOR,
  sampleLiteralTestValue,
} from "@testing/generators/literal/literal";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { CLI_PATH } from "@testing/harnesses/constants";
import { runSpawnFixture, SPAWN_FIXTURE_STREAM_EVENTS } from "@testing/harnesses/process-lifecycle/spawn-fixture";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";
import {
  HARNESS_TIMEOUT,
  PROJECT_FIXTURES,
  VALIDATION_FIXTURE_TEXT_ENCODING,
  withValidationEnv,
} from "@testing/harnesses/with-validation-env";

const CONTROLLED_TSC_EXECUTABLE_MODE = 0o755;
const CONTROLLED_TSC_WRITE_INTERVAL_MS = 1;
const CONTROLLED_TSC_SAFETY_TIMEOUT_MS = 2_000;
const CONTROLLED_TSC_EXIT_POLL_INTERVAL_MS = 10;
const CONTROLLED_TSC_EXIT_POLL_TIMEOUT_MS = CONTROLLED_TSC_SAFETY_TIMEOUT_MS + 1_000;
const CONTROLLED_TSC_SHEBANG = "#!/usr/bin/env node";
const CONTROLLED_TSC_FILESYSTEM_MODULE = "node:fs";
const CONTROLLED_TSC_STATE_FIELDS = {
  EXIT_OBSERVED: "exitObserved",
  STARTED_PID: "startedPid",
  TERMINATION_SIGNAL: "terminationSignal",
} as const;

interface ControlledTscState {
  readonly exitObserved: boolean;
  readonly startedPid: number;
  readonly terminationSignal: NodeJS.Signals | null;
}

function validationTypeScriptOnlyPipelineArgs(): string[] {
  const typeScriptStageName = TYPESCRIPT_VALIDATION_STAGE_BY_CONCERN[TYPESCRIPT_VALIDATION_CONCERN.TYPE_CHECK];
  const unrelatedStageOverrides = validationPipelineStages
    .filter((stage) => stage.name !== typeScriptStageName)
    .map((stage) => stage.participation.override.flag);
  return [
    CLI_PATH,
    validationCliDefinition.domain.commandName,
    validationCliDefinition.subcommands.all.commandName,
    ...unrelatedStageOverrides,
  ];
}

async function installControlledTsc(productDir: string, statePath: string, marker: string): Promise<void> {
  const toolPath = join(productDir, ...TYPESCRIPT_TOOL_DISCOVERY.PRODUCT_EXECUTABLE_SEGMENTS);
  await unlink(dirname(dirname(toolPath)));
  await mkdir(dirname(toolPath), { recursive: true });
  await mkdir(dirname(statePath), { recursive: true });
  await writeFile(
    toolPath,
    createControlledTscScript(statePath, marker),
    VALIDATION_PIPELINE_DATA.fixtureTextEncoding,
  );
  await chmod(toolPath, CONTROLLED_TSC_EXECUTABLE_MODE);
}

function createControlledTscScript(statePath: string, marker: string): string {
  const statePathLiteral = JSON.stringify(statePath);
  const markerLiteral = JSON.stringify(marker);
  const filesystemModuleLiteral = JSON.stringify(CONTROLLED_TSC_FILESYSTEM_MODULE);
  const stdoutErrorEventLiteral = JSON.stringify(SPAWN_FIXTURE_STREAM_EVENTS.ERROR);
  const processExitEventLiteral = JSON.stringify(SPAWN_FIXTURE_STREAM_EVENTS.EXIT);
  const terminationSignalLiteral = JSON.stringify(SIGTERM_NAME);
  const startedPidFieldLiteral = JSON.stringify(CONTROLLED_TSC_STATE_FIELDS.STARTED_PID);
  const terminationSignalFieldLiteral = JSON.stringify(CONTROLLED_TSC_STATE_FIELDS.TERMINATION_SIGNAL);
  const exitObservedFieldLiteral = JSON.stringify(CONTROLLED_TSC_STATE_FIELDS.EXIT_OBSERVED);

  return [
    CONTROLLED_TSC_SHEBANG,
    `const { writeFileSync } = require(${filesystemModuleLiteral});`,
    `const statePath = ${statePathLiteral};`,
    "let terminationSignal = null;",
    `const persist = (exitObserved) => writeFileSync(statePath, JSON.stringify({ [${startedPidFieldLiteral}]: process.pid, [${terminationSignalFieldLiteral}]: terminationSignal, [${exitObservedFieldLiteral}]: exitObserved }));`,
    "persist(false);",
    `process.stdout.on(${stdoutErrorEventLiteral}, () => {});`,
    `process.on(${processExitEventLiteral}, () => persist(true));`,
    `process.on(${terminationSignalLiteral}, () => { terminationSignal = ${terminationSignalLiteral}; process.exit(${EPIPE_EXIT_CODE}); });`,
    `const writer = setInterval(() => process.stdout.write(${markerLiteral}), ${CONTROLLED_TSC_WRITE_INTERVAL_MS});`,
    `setTimeout(() => { clearInterval(writer); process.exit(${EPIPE_EXIT_CODE}); }, ${CONTROLLED_TSC_SAFETY_TIMEOUT_MS});`,
    `process.stdout.write(${markerLiteral});`,
  ].join("\n");
}

async function waitForControlledTscExit(statePath: string): Promise<ControlledTscState> {
  const deadline = Date.now() + CONTROLLED_TSC_EXIT_POLL_TIMEOUT_MS;
  let state = await readControlledTscState(statePath);
  while (!state.exitObserved && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, CONTROLLED_TSC_EXIT_POLL_INTERVAL_MS));
    state = await readControlledTscState(statePath);
  }
  if (!state.exitObserved) {
    throw new Error(`Controlled tsc did not exit before its safety deadline: ${statePath}`);
  }
  return state;
}

async function readControlledTscState(statePath: string): Promise<ControlledTscState> {
  const parsed: unknown = JSON.parse(
    await readFile(statePath, VALIDATION_PIPELINE_DATA.fixtureTextEncoding),
  );
  if (!isControlledTscState(parsed)) {
    throw new Error(`Controlled tsc wrote invalid lifecycle state: ${statePath}`);
  }
  return parsed;
}

function isControlledTscState(value: unknown): value is ControlledTscState {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const startedPidField = CONTROLLED_TSC_STATE_FIELDS.STARTED_PID;
  const terminationSignalField = CONTROLLED_TSC_STATE_FIELDS.TERMINATION_SIGNAL;
  const exitObservedField = CONTROLLED_TSC_STATE_FIELDS.EXIT_OBSERVED;
  return startedPidField in value
    && typeof value[startedPidField] === "number"
    && terminationSignalField in value
    && (value[terminationSignalField] === null || value[terminationSignalField] === SIGTERM_NAME)
    && exitObservedField in value
    && typeof value[exitObservedField] === "boolean";
}

function validationTypeScriptCommandArgs(): string[] {
  return [
    CLI_PATH,
    validationCliDefinition.domain.commandName,
    validationCliDefinition.subcommands.typescript.commandName,
  ];
}

async function expectTypeScriptCommandGated(productDir: string): Promise<void> {
  const deps: TypeScriptCommandDeps = {
    detectTypeScript,
    discoverTool: async () => {
      throw new Error("TypeScript discovery ran without a tsconfig");
    },
    validateTypeScript: async () => {
      throw new Error("TypeScript validation ran without a tsconfig");
    },
  };
  const result = await typescriptCommand({ cwd: productDir }, deps);
  expect(result.exitCode).toBe(0);
}

export function registerTypeCheckScenarios(): void {
  describe("spx validation typescript — language-gated type checking", () => {
    it(
      "S1: GIVEN a TypeScript project with valid types WHEN running typescript THEN tsc exits zero",
      { timeout: HARNESS_TIMEOUT },
      async () => {
        await withValidationEnv({ fixture: PROJECT_FIXTURES.CLEAN_PROJECT }, async ({ path }) => {
          const result = await execa(process.execPath, validationTypeScriptCommandArgs(), {
            cwd: path,
            reject: false,
          });

          expect(result.exitCode).toBe(0);
          expect(result.stdout).toContain(TYPESCRIPT_VALIDATION_MESSAGES.TOOL_LABEL);
          expect(result.stdout).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
          expect(result.stdout).not.toContain(TYPESCRIPT_VALIDATION_MESSAGES.ABSENT);

          const runner = new RecordingSpawnOptionsRunner();
          const commandResult = await typescriptCommand(
            { cwd: path, quiet: true },
            {
              detectTypeScript,
              discoverTool,
              validateTypeScript: (context, options) => validateTypeScript(context, { ...options, runner }),
            },
          );
          expect(commandResult.exitCode).toBe(0);
          expect(runner.commands).toEqual([
            join(path, ...TYPESCRIPT_TOOL_DISCOVERY.PRODUCT_EXECUTABLE_SEGMENTS),
          ]);
        });
      },
    );

    it(
      "S2: GIVEN a project where TypeScript is absent WHEN running typescript THEN tsc does not execute and no npx prompt appears",
      { timeout: HARNESS_TIMEOUT },
      async () => {
        await withValidationEnv({ fixture: PROJECT_FIXTURES.BARE_PROJECT }, async ({ path }) => {
          const result = await execa(process.execPath, validationTypeScriptCommandArgs(), {
            cwd: path,
            reject: false,
          });

          expect(result.exitCode).toBe(0);
          expect(result.stdout).toContain(TYPESCRIPT_VALIDATION_MESSAGES.ABSENT);
          expect(result.stdout).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
          expect(result.stderr).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
          expect(`${result.stdout}${result.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
          await expectTypeScriptCommandGated(path);
        });
      },
    );

    it(
      "S3: GIVEN a TypeScript project with type errors WHEN running typescript THEN exits non-zero and reports errors",
      { timeout: HARNESS_TIMEOUT },
      async () => {
        await withValidationEnv({ fixture: PROJECT_FIXTURES.WITH_TYPE_ERRORS }, async ({ path }) => {
          const result = await execa(process.execPath, validationTypeScriptCommandArgs(), {
            cwd: path,
            reject: false,
          });

          expect(result.exitCode).not.toBe(0);
          expect(result.stderr).toContain(TYPESCRIPT_VALIDATION_MESSAGES.TOOL_LABEL);
          expect(result.stderr).toContain(VALIDATION_PIPELINE_DATA.typeErrorSourceSegments.join("/"));
          expect(result.stdout).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
        });
      },
    );

    it(
      "S3: GIVEN a directory operand and default TypeScript includes WHEN the directory has type errors THEN exits non-zero",
      { timeout: HARNESS_TIMEOUT },
      async () => {
        await withValidationEnv({ fixture: PROJECT_FIXTURES.CLEAN_PROJECT }, async ({ path }) => {
          const apiDirectory = join(
            VALIDATION_PIPELINE_DATA.sourceDirectoryName,
            VALIDATION_PIPELINE_DATA.narrowSourceDirectoryName,
          );
          await mkdir(join(path, apiDirectory), { recursive: true });
          await writeFile(
            join(path, apiDirectory, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
            VALIDATION_PIPELINE_DATA.secondaryTypeErrorSourceContent,
          );
          const tsconfigWithDefaultIncludes = JSON.parse(
            await readFile(join(path, TSCONFIG_FILES.full), VALIDATION_FIXTURE_TEXT_ENCODING),
          ) as { include?: unknown };
          delete tsconfigWithDefaultIncludes.include;
          await writeFile(
            join(path, TSCONFIG_FILES.full),
            JSON.stringify(tsconfigWithDefaultIncludes),
          );

          const result = await execa(process.execPath, [...validationTypeScriptCommandArgs(), apiDirectory], {
            cwd: path,
            reject: false,
          });

          expect(result.exitCode).not.toBe(0);
          expect(result.stderr).toContain(TYPESCRIPT_VALIDATION_MESSAGES.TOOL_LABEL);
          expect(result.stderr).toContain(
            `${apiDirectory}/${VALIDATION_PIPELINE_DATA.cleanSourceFileName}`,
          );
          expect(result.stdout).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
        });
      },
    );

    it(
      "C1: GIVEN a Python-only project WHEN running typescript THEN tsc is gated off by detectTypeScript",
      { timeout: HARNESS_TIMEOUT },
      async () => {
        await withValidationEnv({ fixture: PROJECT_FIXTURES.PYTHON_PROJECT }, async ({ path }) => {
          const result = await execa(process.execPath, validationTypeScriptCommandArgs(), {
            cwd: path,
            reject: false,
          });

          expect(result.exitCode).toBe(0);
          expect(result.stdout).toContain(TYPESCRIPT_VALIDATION_MESSAGES.ABSENT);
          expect(result.stdout).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
          expect(result.stderr).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
          expect(`${result.stdout}${result.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
          await expectTypeScriptCommandGated(path);
        });
      },
    );

    it(
      "C2: GIVEN .ts files present but no tsconfig.json WHEN running typescript THEN tsc does not execute and no npx prompt appears",
      { timeout: HARNESS_TIMEOUT },
      async () => {
        await withValidationEnv({ fixture: PROJECT_FIXTURES.TYPESCRIPT_NO_TSCONFIG }, async ({ path }) => {
          const result = await execa(process.execPath, validationTypeScriptCommandArgs(), {
            cwd: path,
            reject: false,
          });

          // detectTypeScript checks for tsconfig.json, not .ts files.
          // Without tsconfig.json, tsc must not be invoked — exit 0 with skip.
          expect(result.exitCode).toBe(0);
          expect(result.stdout).toContain(TYPESCRIPT_VALIDATION_MESSAGES.ABSENT);
          expect(result.stdout).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
          expect(result.stderr).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
          expect(`${result.stdout}${result.stderr}`).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.ENOENT);
        });
      },
    );

    it(
      "terminates through the lifecycle handler when the TypeScript output consumer closes",
      { timeout: HARNESS_TIMEOUT },
      async () => {
        await withValidationEnv({ fixture: PROJECT_FIXTURES.WITH_TYPE_ERRORS }, async ({ path }) => {
          const marker = sampleLiteralTestValue(arbitraryDomainLiteral());
          const statePath = join(path, sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath()));
          await installControlledTsc(path, statePath, marker);

          const result = await runSpawnFixture({
            command: process.execPath,
            args: validationTypeScriptOnlyPipelineArgs(),
            cwd: path,
            destroyStdoutAfterMarker: marker,
          });
          const state = await waitForControlledTscExit(statePath);

          expect(result.stdoutMarkerObserved).toBe(true);
          expect(result.exitCode).toBe(EPIPE_EXIT_CODE);
          expect(result.stderr).not.toContain(UNCAUGHT_EVENT_NAME);
          expect(result.stderr).not.toContain(EPIPE_CODE);
          expect(state.terminationSignal).toBe(SIGTERM_NAME);
          expect(state.exitObserved).toBe(true);
        });
      },
    );
  });
}
