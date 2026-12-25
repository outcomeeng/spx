import { join, posix } from "node:path";

import { lintCommand, type LintCommandDeps } from "@/commands/validation/lint";
import { VALIDATION_COMMAND_OUTPUT, VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import type { LintCommandOptions } from "@/commands/validation/types";
import { resolveConfig } from "@/config/index";
import type { Config } from "@/config/types";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { TSCONFIG_FILES } from "@/validation/config/scope";
import { detectTypeScript, ESLINT_PRODUCTION_CONFIG_FILES } from "@/validation/discovery";
import { TOOL_DISCOVERY } from "@/validation/discovery/constants";
import { type LintPolicyDeps, validateLintPolicy } from "@/validation/lint-policy";
import { validateESLint } from "@/validation/steps/eslint";
import { DEFAULT_ESLINT_CONFIG_FILE, ESLINT_LOCAL_BIN_SEGMENTS } from "@/validation/steps/eslint-contract";
import { type ValidationWritableStream } from "@/validation/steps/subprocess-output";
import { EXECUTION_MODES, VALIDATION_SCOPES, type ValidationContext } from "@/validation/types";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { type LiteralFixtureEnv, withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";

const FIXTURE_FILE_TEXT = "export default [];\n";

/** The observation an ESLint stub binary in the product's local `node_modules/.bin` records. */
export const LINT_ESLINT_STUB = {
  ARGUMENTS: "arguments",
  WORKING_DIRECTORY: "workingDirectory",
} as const;

export type LintEslintStub = (typeof LINT_ESLINT_STUB)[keyof typeof LINT_ESLINT_STUB];

export interface LintCommandProductFile {
  readonly path: string;
  /** Serialized as the file's JSON content when present; otherwise the file holds placeholder module text. */
  readonly json?: unknown;
}

export interface LintCommandProductOptions {
  readonly config?: Config;
  readonly files: readonly LintCommandProductFile[];
  /** Spec-tree node directory names, relative to the spec-tree root, written into the product. */
  readonly nodeDirectories?: readonly string[];
  readonly stub: LintEslintStub;
  /** The command options, given the absolute product directory; `cwd` is always the product directory. */
  readonly command: (productDir: string) => Omit<LintCommandOptions, "cwd">;
}

export interface LintCommandProductObservation {
  readonly exitCode: number;
  readonly output: string;
  /** The arguments the stub received, one per line; absent when the stub never ran. */
  readonly recordedArguments: readonly string[] | undefined;
  readonly recordedWorkingDirectory: string | undefined;
  readonly productRealPath: string;
}

export function createInMemoryLintPolicyDeps(
  env: LiteralFixtureEnv,
  execGitSync?: LintPolicyDeps["execGitSync"],
): LintPolicyDeps {
  return {
    files: env.files,
    existsSync: (path) => env.scopeDeps.existsSync(path),
    isDirectory: (path) => env.storedDirs.has(posix.normalize(path)),
    readdirSync: (path) => env.scopeDeps.readdirSync(path, { withFileTypes: true }),
    readFileSync: (path) => env.files.readTextSync(posix.normalize(path)),
    execGitSync: execGitSync ?? (() => {
      throw new Error("not a git repository");
    }),
  };
}

/**
 * Builds an in-memory product with a recording ESLint runner, runs `lintCommand` against it,
 * and returns what the command reported and what the runner recorded.
 */
export function observeLintCommandOnProduct(
  options: LintCommandProductOptions,
): Promise<LintCommandProductObservation> {
  return withLiteralFixtureEnv(options.config ?? {}, async (env) => {
    for (const directory of options.nodeDirectories ?? []) {
      await env.writeRaw(join(SPEC_TREE_CONFIG.ROOT_DIRECTORY, directory, ".keep"), "");
    }
    for (const file of options.files) {
      await env.writeRaw(file.path, file.json === undefined ? FIXTURE_FILE_TEXT : JSON.stringify(file.json));
    }
    const stubPath = join(env.productDir, ...ESLINT_LOCAL_BIN_SEGMENTS);
    const runner = new RecordingSpawnOptionsRunner();
    const policyDeps = createInMemoryLintPolicyDeps(env);
    const deps: LintCommandDeps = {
      detectTypeScript: (dir) => detectTypeScript(dir, env.languageDetectionDeps),
      discoverTool: async (tool) => ({
        found: true,
        location: { tool, path: stubPath, source: TOOL_DISCOVERY.SOURCES.PROJECT },
      }),
      resolveConfig: (dir, descriptors) => resolveConfig(dir, descriptors, env.files),
      validateESLint: (context, _runner, outputStreams) =>
        validateESLint(context, runner, outputStreams, {
          existsSync: env.scopeDeps.existsSync,
          validateLintPolicy: (dir) => validateLintPolicy(dir, policyDeps),
        }),
      scopeDeps: env.scopeDeps,
    };

    const result = await lintCommand({ ...options.command(env.productDir), cwd: env.productDir }, deps);

    return {
      exitCode: result.exitCode,
      output: result.output,
      recordedArguments: runner.args[0],
      recordedWorkingDirectory: runner.options[0]?.cwd === undefined ? undefined : String(runner.options[0].cwd),
      productRealPath: env.productDir,
    };
  });
}

class RecordingWritable implements ValidationWritableStream {
  readonly chunks: string[] = [];

  write(chunk: string | Uint8Array): boolean {
    this.chunks.push(Buffer.from(chunk).toString());
    return true;
  }
}

function createValidationContext(): ValidationContext {
  return {
    productDir: "/in-memory-eslint-forwarding",
    scope: VALIDATION_SCOPES.FULL,
    scopeConfig: {
      directories: [],
      excludePatterns: [],
      filePatterns: [],
    },
    mode: EXECUTION_MODES.READ,
    enabledValidations: { ESLINT: true },
    isFileSpecificMode: false,
    eslintConfigFile: DEFAULT_ESLINT_CONFIG_FILE,
  };
}

export interface EslintOutputForwardingObservation {
  readonly success: boolean;
  readonly stdoutChunks: readonly string[];
  readonly stderrChunks: readonly string[];
}

/** Runs `validateESLint` against a runner that writes `stdoutChunk` to its stdout, with injected parent streams. */
export async function observeEslintOutputForwarding(stdoutChunk: string): Promise<EslintOutputForwardingObservation> {
  const stdout = new RecordingWritable();
  const stderr = new RecordingWritable();

  const result = await validateESLint(
    createValidationContext(),
    new RecordingSpawnOptionsRunner({ script: { stdout: stdoutChunk } }),
    { stdout, stderr },
    {
      existsSync: () => false,
      validateLintPolicy: async () => ({ ok: true }),
    },
  );

  return { success: result.success, stdoutChunks: stdout.chunks, stderrChunks: stderr.chunks };
}

export interface ReportedConfigObservation {
  readonly exitCode: number;
  readonly receivedEslintConfigFile: string | undefined;
}

/** Runs the production-scope lint command against language detection that reports a production ESLint config. */
export function observeLintWithReportedProductionConfig(): Promise<ReportedConfigObservation> {
  return withLiteralFixtureEnv({}, async (env) => {
    const sourceFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
    const toolPath = join(env.productDir, sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath()));
    let receivedContext: ValidationContext | undefined;
    const deps: LintCommandDeps = {
      detectTypeScript: () => ({
        present: true,
        eslintConfigFile: DEFAULT_ESLINT_CONFIG_FILE,
        productionEslintConfigFile: ESLINT_PRODUCTION_CONFIG_FILES[0],
      }),
      discoverTool: async (tool) => ({
        found: true,
        location: { tool, path: toolPath, source: TOOL_DISCOVERY.SOURCES.GLOBAL },
      }),
      resolveConfig: (dir, descriptors) => resolveConfig(dir, descriptors, env.files),
      validateESLint: async (context) => {
        receivedContext = context;
        return { success: true };
      },
      scopeDeps: env.scopeDeps,
    };
    await env.writeRaw(TSCONFIG_FILES.full, JSON.stringify({ include: [sourceFilePath] }));
    await env.writeRaw(sourceFilePath, FIXTURE_FILE_TEXT);

    const result = await lintCommand({ cwd: env.productDir, scope: VALIDATION_SCOPES.PRODUCTION, quiet: true }, deps);

    return { exitCode: result.exitCode, receivedEslintConfigFile: receivedContext?.eslintConfigFile };
  });
}

export interface ConsecutiveLintObservation {
  /** The executable discovery returned. */
  readonly discoveredToolPath: string;
  /** The flat config file language detection reported to the lint command. */
  readonly reportedConfigFile: string;
  /** The file the caller asked the lint command to validate. */
  readonly callerFile: string;
  /** The close code each spawned child emitted, in spawn order. */
  readonly childCloseCodes: readonly number[];
  /** The exit code each lint invocation returned, in invocation order. */
  readonly exitCodes: readonly number[];
  /** The executable each lint invocation spawned, in order. */
  readonly spawnedCommands: readonly string[];
  /** The argument vector each lint invocation spawned its executable with, in order. */
  readonly spawnedArguments: ReadonlyArray<readonly string[]>;
}

/**
 * Runs the lint command twice against a recording spawn runner whose first child closes successfully and
 * whose second child closes with a failure, and returns what was spawned and what each invocation returned.
 */
export function observeConsecutiveLintInvocations(): Promise<ConsecutiveLintObservation> {
  return withLiteralFixtureEnv({}, async (env) => {
    const sourceFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
    const toolPath = join(env.productDir, sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath()));
    const childCloseCodes = [VALIDATION_EXIT_CODES.SUCCESS, VALIDATION_EXIT_CODES.FAILURE];
    const runner = new RecordingSpawnOptionsRunner(childCloseCodes);
    const policyDeps = createInMemoryLintPolicyDeps(env);
    const deps: LintCommandDeps = {
      detectTypeScript: (dir) => detectTypeScript(dir, env.languageDetectionDeps),
      discoverTool: async (tool) => ({
        found: true,
        location: { tool, path: toolPath, source: TOOL_DISCOVERY.SOURCES.GLOBAL },
      }),
      resolveConfig: (dir, descriptors) => resolveConfig(dir, descriptors, env.files),
      validateESLint: (context, _runner, outputStreams) =>
        validateESLint(context, runner, outputStreams, {
          existsSync: env.scopeDeps.existsSync,
          validateLintPolicy: (dir) => validateLintPolicy(dir, policyDeps),
        }),
      scopeDeps: env.scopeDeps,
    };
    await env.writeRaw(TSCONFIG_FILES.full, JSON.stringify({ include: [sourceFilePath] }));
    await env.writeRaw(DEFAULT_ESLINT_CONFIG_FILE, FIXTURE_FILE_TEXT);
    await env.writeRaw(sourceFilePath, FIXTURE_FILE_TEXT);

    const first = await lintCommand({ cwd: env.productDir, files: [sourceFilePath], quiet: true }, deps);
    const second = await lintCommand({ cwd: env.productDir, files: [sourceFilePath], quiet: true }, deps);

    return {
      discoveredToolPath: toolPath,
      reportedConfigFile: DEFAULT_ESLINT_CONFIG_FILE,
      callerFile: sourceFilePath,
      childCloseCodes,
      exitCodes: [first.exitCode, second.exitCode],
      spawnedCommands: runner.commands,
      spawnedArguments: runner.args,
    };
  });
}

export interface LintPreflightDetection {
  /** The language detection result the lint command receives. */
  readonly detection: { readonly present: false } | { readonly present: true };
  /** Whether the lint command runs with its quiet option. */
  readonly quiet: boolean;
}

export interface LintPreflightObservation {
  readonly exitCode: number;
  readonly output: string;
  readonly detectionCalls: number;
  /** Calls made to tool discovery, config resolution, and the ESLint subprocess step together. */
  readonly downstreamCalls: number;
}

/** Runs the lint command against a detection result and collaborators that count their calls and return continuable values. */
export async function observeLintPreflight(preflight: LintPreflightDetection): Promise<LintPreflightObservation> {
  let detectionCalls = 0;
  let downstreamCalls = 0;
  const result = await lintCommand(
    { cwd: "/in-memory-lint-preflight", quiet: preflight.quiet },
    {
      detectTypeScript: () => {
        detectionCalls += 1;
        return preflight.detection;
      },
      discoverTool: async (tool) => {
        downstreamCalls += 1;
        return {
          found: true,
          location: { tool, path: "/in-memory-lint-preflight", source: TOOL_DISCOVERY.SOURCES.GLOBAL },
        };
      },
      resolveConfig: async () => {
        downstreamCalls += 1;
        return { ok: false, error: VALIDATION_COMMAND_OUTPUT.ESLINT_FAILURE };
      },
      validateESLint: async () => {
        downstreamCalls += 1;
        return { success: true, duration: 0 };
      },
    },
  );

  return { exitCode: result.exitCode, output: result.output, detectionCalls, downstreamCalls };
}
