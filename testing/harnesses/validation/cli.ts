import { execa } from "execa";
import { cp, mkdir, symlink } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { expect } from "vitest";

import {
  VALIDATION_EMPTY_CLI_OPERAND,
  validationCliDefinition,
  validationCommonCliOptions,
} from "@/interfaces/cli/validation-contract";
import { CONFIG_PROCESS_CWD } from "@/lib/config/cwd";
import { VALIDATION_SCOPES } from "@/validation/types";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import {
  VALIDATION_SUBPROCESS_SCENARIO_KIND,
  type ValidationSubprocessScenario,
} from "@testing/generators/validation/validation";
import {
  createRecordingValidationDomain,
  type RecordingValidationDomain,
  runValidationInProcess,
  validationCliEmptyOutput,
  type ValidationCliOptionDefinition,
  validationCliOptionName,
  type ValidationCliResult,
  type ValidationHandlerCall,
  type ValidationInProcessOptions,
} from "@testing/harnesses/validation/cli-in-memory";
import { withTempDir } from "@testing/harnesses/with-temp-dir";
import { type FixtureName, HARNESS_TIMEOUT, PROJECT_FIXTURES } from "@testing/harnesses/with-validation-env";

export {
  createRecordingValidationDomain,
  type RecordingValidationDomain,
  runValidationInProcess,
  validationCliEmptyOutput,
  type ValidationCliOptionDefinition,
  validationCliOptionName,
  type ValidationCliResult,
  type ValidationHandlerCall,
  type ValidationInProcessOptions,
};

const HEX_RADIX = 16;
const HEX_ESCAPE_WIDTH = 2;
const LAST_ASCII_CONTROL_CODE_POINT = 0x1f;
const DELETE_CONTROL_CODE_POINT = 0x7f;
const CONTROL_ESCAPE_PREFIX = `${String.fromCodePoint(0x5c)}x`;
const VALIDATION_CLI_TEMP_PREFIX = "spx-validation-cli-";
const VALIDATION_SUBPROCESS_TIMEOUT = 15_000;
const PROCESS_EXIT_UNAVAILABLE = -1;
const PACKAGED_CLI_FILENAME = "spx.js";

export interface ValidationSubprocessHarnessOptions {
  readonly fixture: FixtureName;
  readonly timeout: number;
}

export function validationSubprocessHarnessOptions(
  scenario: ValidationSubprocessScenario,
): ValidationSubprocessHarnessOptions {
  switch (scenario.kind) {
    case VALIDATION_SUBPROCESS_SCENARIO_KIND.ALL_PYTHON_PROJECT:
      return { fixture: PROJECT_FIXTURES.PYTHON_PROJECT, timeout: HARNESS_TIMEOUT };
    case VALIDATION_SUBPROCESS_SCENARIO_KIND.ALL_CLEAN_PROJECT:
      return {
        fixture: PROJECT_FIXTURES.CLEAN_PROJECT,
        timeout: HARNESS_TIMEOUT,
      };
    case VALIDATION_SUBPROCESS_SCENARIO_KIND.ALL_TYPE_ERROR_PROJECT:
      return {
        fixture: PROJECT_FIXTURES.WITH_TYPE_ERRORS,
        timeout: HARNESS_TIMEOUT,
      };
  }
}

export interface ValidationCliRunOptions {
  readonly cwd?: string;
  readonly executablePath?: string;
  readonly timeout?: number;
}

export interface IsolatedPackagedValidationCli {
  readonly executablePath: string;
}

const PACKAGED_BIN_DIRECTORY = "bin";
const PACKAGED_DIST_DIRECTORY = "dist";
const PACKAGE_MANIFEST_FILENAME = "package.json";
const PACKAGE_DEPENDENCIES_DIRECTORY = "node_modules";

function packagedValidationCliPath(): string {
  return resolve(CONFIG_PROCESS_CWD.read(), PACKAGED_BIN_DIRECTORY, PACKAGED_CLI_FILENAME);
}

export async function runValidationSubprocess(
  args: readonly string[],
  options: ValidationCliRunOptions = {},
): Promise<ValidationCliResult> {
  const result = await execa(process.execPath, validationCliPackagedArgs(args, options.executablePath), {
    cwd: options.cwd,
    reject: false,
    timeout: options.timeout ?? VALIDATION_SUBPROCESS_TIMEOUT,
  });
  return {
    exitCode: result.exitCode ?? PROCESS_EXIT_UNAVAILABLE,
    stderr: result.stderr,
    stdout: result.stdout,
  };
}

export function withIsolatedPackagedValidationCli(
  testFn: (fixture: IsolatedPackagedValidationCli) => Promise<void>,
): Promise<void> {
  return withTempDir(VALIDATION_CLI_TEMP_PREFIX, async (packageRoot) => {
    const sourceExecutablePath = packagedValidationCliPath();
    const sourceProductDir = dirname(dirname(sourceExecutablePath));
    const binDirectory = join(packageRoot, PACKAGED_BIN_DIRECTORY);
    const executablePath = join(binDirectory, basename(sourceExecutablePath));
    await mkdir(binDirectory, { recursive: true });
    await cp(sourceExecutablePath, executablePath);
    await cp(
      join(sourceProductDir, PACKAGED_DIST_DIRECTORY),
      join(packageRoot, PACKAGED_DIST_DIRECTORY),
      { recursive: true },
    );
    await cp(
      join(sourceProductDir, PACKAGE_MANIFEST_FILENAME),
      join(packageRoot, PACKAGE_MANIFEST_FILENAME),
    );
    await symlink(
      join(sourceProductDir, PACKAGE_DEPENDENCIES_DIRECTORY),
      join(packageRoot, PACKAGE_DEPENDENCIES_DIRECTORY),
      "dir",
    );
    await testFn({ executablePath });
  });
}

export function withEmptyValidationProject<T>(
  testFn: (productDir: string) => Promise<T>,
): Promise<T> {
  return withTempDir(VALIDATION_CLI_TEMP_PREFIX, testFn);
}

export function validationCliPackagedArgs(args: readonly string[], executablePath?: string): string[] {
  return [executablePath ?? packagedValidationCliPath(), validationCliDefinition.domain.commandName, ...args];
}

export function expectedEscapedControlArgument(value: string): string {
  return Array.from(value, (character) => {
    const codePoint = character.codePointAt(0);
    if (
      codePoint === undefined
      || (codePoint > LAST_ASCII_CONTROL_CODE_POINT && codePoint !== DELETE_CONTROL_CODE_POINT)
    ) {
      return character;
    }
    return CONTROL_ESCAPE_PREFIX + codePoint.toString(HEX_RADIX).padStart(HEX_ESCAPE_WIDTH, "0");
  }).join("");
}

export async function expectValidationDispatchFailureInvokesNoHandler(
  args: readonly string[],
  options: ValidationInProcessOptions = {},
): Promise<ValidationCliResult> {
  const recorder = createRecordingValidationDomain(validationCliDefinition.diagnostics.unknownSubcommand.exitCode);
  const result = await runValidationInProcess(args, { ...options, domain: recorder.domain });
  expect(recorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
  return result;
}

/** What one `validation all` dispatch exposes: the CLI result and the handler calls it produced. */
export interface ValidationAllDispatch {
  readonly result: ValidationCliResult;
  readonly calls: readonly ValidationHandlerCall[];
}

/**
 * Dispatches `validation all` with the given operands against a recording domain inside an empty
 * product directory, and returns the raw observations for the executed test file to assert on.
 */
export function dispatchValidationAll(
  operands: readonly string[],
): Promise<ValidationAllDispatch> {
  return withEmptyValidationProject(async (productDir) => {
    const recorder = createRecordingValidationDomain(0);
    const result = await runValidationInProcess(
      [validationCliDefinition.subcommands.all.commandName, ...operands],
      { domain: recorder.domain, processCwd: () => productDir },
    );
    return { result, calls: recorder.calls };
  });
}

/** The `--scope` operand pair selecting the production scope. */
export function validationProductionScopeOperands(): readonly string[] {
  return [validationCommonCliOptions.scope.flag, VALIDATION_SCOPES.PRODUCTION];
}

/** A sampled product-relative source file path for positional-operand dispatch. */
export function sampleValidationSourceFilePath(): string {
  return sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
}

/** The directory containing a sampled product-relative source file path. */
export function sampleValidationSourceDirectoryPath(): string {
  return dirname(sampleValidationSourceFilePath());
}

export function expectValidationSubprocessResult(
  result: ValidationCliResult,
  scenario: Omit<ValidationSubprocessScenario, "kind">,
): void {
  const combinedOutput = `${result.stdout}${result.stderr}`;

  if (scenario.expectedExitCode !== undefined) {
    expect(result.exitCode).toBe(scenario.expectedExitCode);
  }
  if (scenario.unexpectedExitCode !== undefined) {
    expect(result.exitCode).not.toBe(scenario.unexpectedExitCode);
  }

  for (const marker of scenario.stdoutIncludes) {
    expect(result.stdout).toContain(marker);
  }
  for (const marker of scenario.combinedIncludes) {
    expect(combinedOutput).toContain(marker);
  }
  for (const marker of scenario.stdoutExcludes) {
    expect(result.stdout).not.toContain(marker);
  }
  for (const marker of scenario.stderrExcludes) {
    expect(result.stderr).not.toContain(marker);
  }
  for (const marker of scenario.combinedExcludes) {
    expect(combinedOutput).not.toContain(marker);
  }
}
