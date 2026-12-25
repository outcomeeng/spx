import { join } from "node:path";

import { execa } from "execa";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { VALIDATION_RUNTIME_ANTI_MARKERS } from "@/commands/validation/runtime-diagnostics";
import {
  TYPESCRIPT_TOOL_DISCOVERY,
  TYPESCRIPT_VALIDATION_MESSAGES,
  typescriptCommand,
} from "@/commands/validation/typescript";
import { EPIPE_CODE, EPIPE_EXIT_CODE, SIGTERM_NAME, UNCAUGHT_EVENT_NAME } from "@/lib/process-lifecycle";
import { detectTypeScript, discoverTool } from "@/validation/discovery";
import { validateTypeScript } from "@/validation/steps/typescript";
import {
  arbitraryDomainLiteral,
  LITERAL_TEST_GENERATOR,
  sampleLiteralTestValue,
} from "@testing/generators/literal/literal";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { runSpawnFixture } from "@testing/harnesses/process-lifecycle/spawn-fixture";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";
import {
  installControlledTsc,
  validationTypeScriptCommandArgs,
  validationTypeScriptOnlyPipelineArgs,
  waitForControlledTscExit,
} from "@testing/harnesses/validation/type-check-boundary";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { HARNESS_TIMEOUT, PROJECT_FIXTURES, setupValidationFixture } from "@testing/harnesses/with-validation-env";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

interface SharedTypeCheckBoundaryFixtures {
  readonly cleanProjectDir: string;
  readonly typeErrorProjectDir: string;
  readonly epipeProjectDir: string;
}

let fixtures!: SharedTypeCheckBoundaryFixtures;
let workspaceRoot: string | undefined;

beforeAll(async () => {
  const root = await createTempDir("spx-type-check-boundary-");
  workspaceRoot = root;
  try {
    const [cleanProjectDir, typeErrorProjectDir, epipeProjectDir] = await Promise.all([
      setupValidationFixture(PROJECT_FIXTURES.CLEAN_PROJECT, join(root, PROJECT_FIXTURES.CLEAN_PROJECT)),
      setupValidationFixture(PROJECT_FIXTURES.WITH_TYPE_ERRORS, join(root, PROJECT_FIXTURES.WITH_TYPE_ERRORS)),
      setupValidationFixture(PROJECT_FIXTURES.WITH_TYPE_ERRORS, join(root, "epipe-project")),
    ]);
    fixtures = { cleanProjectDir, typeErrorProjectDir, epipeProjectDir };
  } catch (error) {
    workspaceRoot = undefined;
    await removeTempDir(root);
    throw error;
  }
}, VITEST_TEST_TIMEOUT);

afterAll(async () => {
  if (workspaceRoot !== undefined) {
    await removeTempDir(workspaceRoot);
  }
});

describe("spx validation typescript — real-boundary scenarios", () => {
  it(
    "executes real tsc and exits zero on a clean TypeScript project",
    { timeout: HARNESS_TIMEOUT },
    async () => {
      const result = await execa(process.execPath, validationTypeScriptCommandArgs(), {
        cwd: fixtures.cleanProjectDir,
        reject: false,
      });

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.stdout).toContain(TYPESCRIPT_VALIDATION_MESSAGES.TOOL_LABEL);
      expect(result.stdout).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
      expect(result.stdout).not.toContain(TYPESCRIPT_VALIDATION_MESSAGES.ABSENT);

      const runner = new RecordingSpawnOptionsRunner();
      const commandResult = await typescriptCommand(
        { cwd: fixtures.cleanProjectDir, quiet: true },
        {
          detectTypeScript,
          discoverTool,
          validateTypeScript: (context, options) => validateTypeScript(context, { ...options, runner }),
        },
      );
      expect(commandResult.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(runner.commands).toEqual([
        join(fixtures.cleanProjectDir, ...TYPESCRIPT_TOOL_DISCOVERY.PRODUCT_EXECUTABLE_SEGMENTS),
      ]);
    },
  );

  it(
    "exits non-zero and reports errors on a TypeScript project with type errors",
    { timeout: HARNESS_TIMEOUT },
    async () => {
      const result = await execa(process.execPath, validationTypeScriptCommandArgs(), {
        cwd: fixtures.typeErrorProjectDir,
        reject: false,
      });

      expect(result.exitCode).not.toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.stderr).toContain(TYPESCRIPT_VALIDATION_MESSAGES.TOOL_LABEL);
      expect(result.stderr).toContain(VALIDATION_PIPELINE_DATA.typeErrorSourceSegments.join("/"));
      expect(result.stdout).not.toContain(VALIDATION_RUNTIME_ANTI_MARKERS.NPX_INSTALL_PROMPT);
    },
  );

  it(
    "terminates through the lifecycle handler when the TypeScript output consumer closes",
    { timeout: HARNESS_TIMEOUT },
    async () => {
      const marker = sampleLiteralTestValue(arbitraryDomainLiteral());
      const statePath = join(fixtures.epipeProjectDir, sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath()));
      await installControlledTsc(fixtures.epipeProjectDir, statePath, marker);

      const result = await runSpawnFixture({
        command: process.execPath,
        args: validationTypeScriptOnlyPipelineArgs(),
        cwd: fixtures.epipeProjectDir,
        destroyStdoutAfterMarker: marker,
      });
      const state = await waitForControlledTscExit(statePath);

      expect(result.stdoutMarkerObserved).toBe(true);
      expect(result.exitCode).toBe(EPIPE_EXIT_CODE);
      expect(result.stderr).not.toContain(UNCAUGHT_EVENT_NAME);
      expect(result.stderr).not.toContain(EPIPE_CODE);
      expect(state.terminationSignal).toBe(SIGTERM_NAME);
      expect(state.exitObserved).toBe(true);
    },
  );
});
