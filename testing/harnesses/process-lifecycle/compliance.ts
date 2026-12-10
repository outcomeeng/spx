import { dirname, join } from "node:path";
import { PassThrough, Writable } from "node:stream";

import ts from "typescript";

import type { FileTree } from "@/lib/file-system/file-tree";
import type { EslintDeps } from "@/validation/steps/eslint";
import { DEFAULT_ESLINT_CONFIG_FILE } from "@/validation/steps/eslint-contract";
import type { ValidationSubprocessOutputStreams } from "@/validation/steps/subprocess-output";
import { EXECUTION_MODES, type ScopeConfig, VALIDATION_SCOPES, type ValidationContext } from "@/validation/types";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import type { InMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";

export const CALLER_OWNED_STDIO_FIXTURE_PATH = join(
  process.cwd(),
  "testing/fixtures/process-lifecycle/caller-owned-stdio.ts",
);

export function emittingSpawnOptionsRunner(
  stdout: string | undefined,
  stderr: string | undefined,
  closeCodes?: readonly number[],
): RecordingSpawnOptionsRunner {
  return new RecordingSpawnOptionsRunner({
    closeCodes,
    script: { stdout, stderr, endStreams: true, settleOnImmediate: true },
  });
}

export function recordingOutputStreams(stdout: string[], stderr: string[]): ValidationSubprocessOutputStreams {
  return {
    stdout: { write: (chunk) => stdout.push(Buffer.from(chunk).toString()) > 0 },
    stderr: { write: (chunk) => stderr.push(Buffer.from(chunk).toString()) > 0 },
  };
}

export function createValidationScopeConfig(): ScopeConfig {
  const sourcePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());

  return {
    directories: [dirname(sourcePath)],
    filePatterns: [],
    excludePatterns: [],
  };
}

export function createValidationContext(scopeConfig: ScopeConfig = createValidationScopeConfig()): ValidationContext {
  return {
    productDir: process.cwd(),
    scope: VALIDATION_SCOPES.FULL,
    scopeConfig,
    mode: EXECUTION_MODES.READ,
    enabledValidations: { ESLINT: true },
    isFileSpecificMode: false,
    eslintConfigFile: DEFAULT_ESLINT_CONFIG_FILE,
  };
}

/** ESLint step collaborators that read nothing: no local ESLint binary and a lint policy that passes. */
export function inMemoryEslintDeps(): EslintDeps {
  return {
    existsSync: () => false,
    validateLintPolicy: async () => ({ ok: true }),
  };
}

/** A tool path the validation steps spawn in place of resolving a local binary on the file system. */
export function sampleToolPath(): string {
  return sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
}

export function compileFixtureDiagnostics(path: string): readonly ts.Diagnostic[] {
  const configPath = ts.findConfigFile(process.cwd(), ts.sys.fileExists);
  if (configPath === undefined) throw new Error("TypeScript config unavailable for process-lifecycle fixture");
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error !== undefined) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
  return ts.getPreEmitDiagnostics(ts.createProgram([path], parsed.options));
}

/** Artifact write streams that write each finished artifact into the file tree at its path. */
export function fileTreeArtifactWriteStream(tree: FileTree): (path: string) => Writable {
  return (path) => {
    const chunks: Buffer[] = [];
    return new Writable({
      write(chunk: Buffer | string, _encoding, callback) {
        chunks.push(Buffer.from(chunk));
        callback();
      },
      final(callback) {
        tree.writeText(path, Buffer.concat(chunks).toString()).then(() => callback(), callback);
      },
    });
  };
}

/** An artifact root in the in-memory file tree, created under the prefix the runner gives. */
export function inMemoryArtifactRoot(tree: InMemoryFileTree): (prefix: string) => Promise<string> {
  return async (prefix) => {
    tree.writeDirectory(prefix);
    return prefix;
  };
}

/** A stream that collects every chunk written to it as text. */
export function collectingStream(chunks: string[]): PassThrough {
  const stream = new PassThrough();
  stream.on("data", (chunk: Buffer | string) => chunks.push(Buffer.from(chunk).toString()));
  return stream;
}

/** Arguments that make the Node.js executable write the two chunks to its stdout and stderr. */
export function chunkWritingNodeArgs(stdoutChunk: string, stderrChunk: string): readonly string[] {
  return [
    "-e",
    `process.stdout.write(${JSON.stringify(stdoutChunk)}); process.stderr.write(${JSON.stringify(stderrChunk)});`,
  ];
}
