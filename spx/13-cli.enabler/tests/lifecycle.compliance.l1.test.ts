import { dirname } from "node:path";
import { PassThrough } from "node:stream";

import { describe, expect, it } from "vitest";

import { VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { createAgentRunnerDepsFor, createRelatedDepsFor, createRunnerDepsFor } from "@/interfaces/cli/test-runner-deps";
import { MANAGED_SUBPROCESS_STDIO, spawnManagedSubprocess } from "@/lib/process-lifecycle";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { validateESLint } from "@/validation/steps/eslint";
import { validateFormatting } from "@/validation/steps/formatting";
import { validateKnip } from "@/validation/steps/knip";
import { forwardValidationSubprocessOutput } from "@/validation/steps/subprocess-output";
import { validateTypeScript } from "@/validation/steps/typescript";
import { VALIDATION_SCOPES } from "@/validation/types";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import {
  CALLER_OWNED_STDIO_FIXTURE_PATH,
  compileFixtureDiagnostics,
  createValidationContext,
  createValidationScopeConfig,
  emittingSpawnOptionsRunner,
  fileTreeArtifactWriteStream,
  inMemoryArtifactRoot,
  recordingOutputStreams,
} from "@testing/harnesses/process-lifecycle/compliance";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";

describe("Compliance: managed subprocess output", () => {
  it("managed subprocess helper owns parent-owned pipe stdio", () => {
    const runner = new RecordingSpawnOptionsRunner();
    const command = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const args = [sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral())];

    spawnManagedSubprocess(runner, command, args, { cwd: process.cwd() });

    expect(runner.spawnOptions?.stdio).toBe(MANAGED_SUBPROCESS_STDIO);
  });

  it("rejects a caller-owned stdio fixture", () => {
    const diagnostics = compileFixtureDiagnostics(CALLER_OWNED_STDIO_FIXTURE_PATH);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.file?.fileName).toBe(CALLER_OWNED_STDIO_FIXTURE_PATH);
  });

  it("forwards child stdout and stderr through parent output adapters", () => {
    const runner = new RecordingSpawnOptionsRunner();
    const command = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stdoutChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stderrChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stdout: Array<string | Uint8Array> = [];
    const stderr: Array<string | Uint8Array> = [];
    const child = spawnManagedSubprocess(runner, command, [], { cwd: process.cwd() });

    forwardValidationSubprocessOutput(child, {
      stdout: { write: (chunk) => stdout.push(chunk) > 0 },
      stderr: { write: (chunk) => stderr.push(chunk) > 0 },
    });
    runner.children[0]?.stdout.write(stdoutChunk);
    runner.children[0]?.stderr.write(stderrChunk);

    expect(runner.spawnOptions?.stdio).toBe(MANAGED_SUBPROCESS_STDIO);
    expect(stdout.map(String)).toEqual([stdoutChunk]);
    expect(stderr.map(String)).toEqual([stderrChunk]);
  });

  it("ESLint subprocess output is owned by parent-owned pipes", async () => {
    const stdoutChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stderrChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stdout: string[] = [];
    const stderr: string[] = [];
    const runner = emittingSpawnOptionsRunner(stdoutChunk, stderrChunk);

    const result = await validateESLint(createValidationContext(), runner, recordingOutputStreams(stdout, stderr));

    expect(result.success).toBe(true);
    expect(runner.spawnOptions?.stdio).toBe(MANAGED_SUBPROCESS_STDIO);
    expect(stdout).toEqual([stdoutChunk]);
    expect(stderr).toEqual([stderrChunk]);
  });

  it("TypeScript subprocess output is owned by parent-owned pipes", async () => {
    const stdoutChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stderrChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stdout: string[] = [];
    const stderr: string[] = [];
    const runner = emittingSpawnOptionsRunner(stdoutChunk, stderrChunk);

    const result = await validateTypeScript(
      {
        scope: VALIDATION_SCOPES.FULL,
        productDir: process.cwd(),
      },
      { runner, outputStreams: recordingOutputStreams(stdout, stderr) },
    );

    expect(result.success).toBe(true);
    expect(runner.spawnOptions?.stdio).toBe(MANAGED_SUBPROCESS_STDIO);
    expect(stdout).toEqual([stdoutChunk]);
    expect(stderr).toEqual([stderrChunk]);
  });

  it("Knip subprocess output is owned by parent-owned pipes", async () => {
    const stdoutChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stderrChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stdout: string[] = [];
    const stderr: string[] = [];
    const runner = emittingSpawnOptionsRunner(
      stdoutChunk,
      stderrChunk,
      [VALIDATION_EXIT_CODES.FAILURE],
    );
    const productDir = dirname(sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath()));

    const result = await validateKnip(
      { productDir, typescriptScope: createValidationScopeConfig() },
      runner,
      undefined,
      recordingOutputStreams(stdout, stderr),
    );

    expect(result.error).toContain(stdoutChunk);
    expect(runner.spawnOptions).toEqual(expect.objectContaining({ cwd: productDir, stdio: MANAGED_SUBPROCESS_STDIO }));
    expect(stdout).toEqual([stdoutChunk]);
    expect(stderr).toEqual([stderrChunk]);
  });

  it("formatting subprocess output is owned by parent-owned pipes", async () => {
    const stdoutChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stderrChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stdout: string[] = [];
    const stderr: string[] = [];
    const runner = emittingSpawnOptionsRunner(stdoutChunk, stderrChunk);

    const result = await validateFormatting(
      { productDir: process.cwd() },
      runner,
      recordingOutputStreams(stdout, stderr),
    );

    expect(result.success).toBe(true);
    expect(runner.spawnOptions?.stdio).toBe(MANAGED_SUBPROCESS_STDIO);
    expect(stdout).toEqual([stdoutChunk]);
    expect(stderr).toEqual([stderrChunk]);
  });

  it("test execution subprocess output is owned by parent-owned pipes", async () => {
    const stdoutChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stderrChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const runner = emittingSpawnOptionsRunner(stdoutChunk, stderrChunk);
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const stdoutChunks: string[] = [];
    const stderrChunks: string[] = [];
    const command = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const args = [sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral())];
    stdout.on("data", (chunk) => stdoutChunks.push(Buffer.from(chunk).toString()));
    stderr.on("data", (chunk) => stderrChunks.push(Buffer.from(chunk).toString()));
    const dependencies = createRunnerDepsFor(process.cwd(), stdout, runner, stderr)(typescriptTestingLanguage);

    await dependencies.runCommand(command, args);

    expect(runner.spawnOptions?.stdio).toBe(MANAGED_SUBPROCESS_STDIO);
    expect(stdoutChunks).toEqual([stdoutChunk]);
    expect(stderrChunks).toEqual([stderrChunk]);
  });

  it("related-test subprocess output is owned by parent-owned pipes", async () => {
    const stdoutChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stderrChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const runner = emittingSpawnOptionsRunner(stdoutChunk, stderrChunk);
    const command = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const args = [sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral())];
    const dependencies = createRelatedDepsFor(process.cwd(), runner)(typescriptTestingLanguage);

    const result = await dependencies.runCommand(command, args);

    expect(runner.spawnOptions?.stdio).toBe(MANAGED_SUBPROCESS_STDIO);
    expect(result.stdout).toBe(stdoutChunk);
    expect(result.stderr).toBe(stderrChunk);
  });

  it("agent test subprocess output is owned by parent-owned pipes", async () => {
    const tree = createInMemoryFileTree();
    const stdoutChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stderrChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const runner = emittingSpawnOptionsRunner(stdoutChunk, stderrChunk);
    const command = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const args = [sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral())];
    const dependencies = createAgentRunnerDepsFor(process.cwd(), {
      processRunner: runner,
      createArtifactRoot: inMemoryArtifactRoot(tree),
      createArtifactWriteStream: fileTreeArtifactWriteStream(tree),
    })(typescriptTestingLanguage);

    const result = await dependencies.runCommand(command, args);

    expect(runner.spawnOptions?.stdio).toBe(MANAGED_SUBPROCESS_STDIO);
    if (result.output === undefined) throw new Error("agent test runner did not report output artifacts");
    await expect(tree.readText(result.output.stdoutPath)).resolves.toBe(stdoutChunk);
    await expect(tree.readText(result.output.stderrPath)).resolves.toBe(stderrChunk);
  });
});
