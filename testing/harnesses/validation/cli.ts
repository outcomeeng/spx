import { execa } from "execa";
import { cp, mkdir, symlink } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { CONFIG_PROCESS_CWD } from "@/lib/config/cwd";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import {
  createRecordingValidationDomain,
  expectedEscapedControlArgument,
  type RecordingValidationDomain,
  runValidationInProcess,
  sampleValidationSourceDirectoryPath,
  sampleValidationSourceFilePath,
  validationCliEmptyOutput,
  type ValidationCliOptionDefinition,
  validationCliOptionName,
  type ValidationCliResult,
  type ValidationHandlerCall,
  type ValidationInProcessOptions,
  validationProductionScopeOperands,
} from "@testing/harnesses/validation/cli-in-memory";
import { createTempDir, removeTempDir, withTempDir } from "@testing/harnesses/with-temp-dir";

export {
  createRecordingValidationDomain,
  expectedEscapedControlArgument,
  type RecordingValidationDomain,
  runValidationInProcess,
  sampleValidationSourceDirectoryPath,
  sampleValidationSourceFilePath,
  validationCliEmptyOutput,
  type ValidationCliOptionDefinition,
  validationCliOptionName,
  type ValidationCliResult,
  type ValidationHandlerCall,
  type ValidationInProcessOptions,
  validationProductionScopeOperands,
};

const VALIDATION_CLI_TEMP_PREFIX = "spx-validation-cli-";
const VALIDATION_SUBPROCESS_TIMEOUT = 15_000;
const PROCESS_EXIT_UNAVAILABLE = -1;
const PACKAGED_CLI_FILENAME = "spx.js";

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

export interface SharedDispatchBoundaryFixture {
  readonly executablePath: string;
  readonly productDir: string;
  readonly symlinkedInvocationDir: string;
  readonly inProductOperand: string;
  readonly escapingSymlinkOperand: string;
  dispose(): Promise<void>;
}

/** Builds one shared temporary workspace holding an isolated packaged CLI and real symlink fixtures. */
export async function createSharedDispatchBoundaryFixture(): Promise<SharedDispatchBoundaryFixture> {
  const root = await createTempDir(VALIDATION_CLI_TEMP_PREFIX);
  try {
    const sourceExecutablePath = packagedValidationCliPath();
    const sourceProductDir = dirname(dirname(sourceExecutablePath));
    const packageRoot = join(root, "packaged");
    const binDir = join(packageRoot, PACKAGED_BIN_DIRECTORY);
    const executablePath = join(binDir, basename(sourceExecutablePath));
    await mkdir(binDir, { recursive: true });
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

    const productDir = join(root, "target-workspace");
    const invocationContainer = join(root, "invocation-workspace");
    const outsideRoot = join(root, "external-workspace");
    await mkdir(productDir, { recursive: true });
    await mkdir(invocationContainer, { recursive: true });
    await mkdir(outsideRoot, { recursive: true });

    const symlinkedInvocationDir = join(invocationContainer, basename(productDir));
    await symlink(productDir, symlinkedInvocationDir, "dir");

    const escapeSymlinkName = sampleLiteralTestValue(arbitraryPathSegment());
    await symlink(outsideRoot, join(productDir, escapeSymlinkName), "dir");

    const inProductOperand = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
    const escapingSymlinkOperand = join(
      escapeSymlinkName,
      sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath()),
    );

    return {
      executablePath,
      productDir,
      symlinkedInvocationDir,
      inProductOperand,
      escapingSymlinkOperand,
      dispose: () => removeTempDir(root),
    };
  } catch (error) {
    await removeTempDir(root);
    throw error;
  }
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
