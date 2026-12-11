import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { type RecordedTestRun, TEST_RESULT_KIND } from "@/commands/test";
import { AGENT_TEST_OUTPUT_TEXT, formatAgentTestOutput } from "@/interfaces/cli/test-agent-output";
import { AGENT_ARTIFACT_DIR_PREFIX, createAgentOutputCommandRunner } from "@/interfaces/cli/test-runner-deps";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { TEST_RUN_STATE_STATUS, type TestRunFile, type TestRunState } from "@/test/run-state";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { arbitraryDomainLiteral, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import { sampleTestRunStateValue, TEST_RUN_STATE_TEST_GENERATOR } from "@testing/generators/testing/run-state";
import { createRecordingProcessRunner } from "@testing/harnesses/test-environment/recording-process-runner";
import { createInMemoryArtifactStore } from "@testing/harnesses/testing/agent-test-output";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

interface CapturedBoundaryRun {
  readonly exitCode: number;
  readonly stdoutArtifact: string;
  readonly stderrArtifact: string;
  readonly summary: string;
}

function buildFailingRecordedRun(
  productDir: string,
  testPath: string,
  exitCode: number,
  output: { readonly stdoutPath: string; readonly stderrPath: string },
  state: TestRunState,
  runFileName: string,
): RecordedTestRun {
  const runFile: TestRunFile = {
    runsDir: productDir,
    runFilePath: join(productDir, runFileName),
    runFileName,
    runToken: runFileName,
    runId: runFileName,
    startedAt: state.startedAt,
  };
  return {
    kind: TEST_RESULT_KIND.EXECUTED,
    dispatch: {
      exitCode,
      groups: [{ language: typescriptTestingLanguage, testPaths: [testPath] }],
      unmatched: [],
      unresolvedTargets: [],
      reports: [{
        runnerId: typescriptTestingLanguage.name,
        testPaths: [testPath],
        exitCode,
        output,
      }],
      outcomes: [],
    },
    runFile,
    recorded: { ...state, status: TEST_RUN_STATE_STATUS.FAILED },
  };
}

function failingNodeScript(stdoutContent: string, stderrContent: string, exitCode: number): string {
  return [
    `process.${AGENT_TEST_OUTPUT_TEXT.STDOUT}.write(${JSON.stringify(stdoutContent)});`,
    `process.${AGENT_TEST_OUTPUT_TEXT.STDERR}.write(${JSON.stringify(stderrContent)});`,
    `process.exitCode = ${exitCode};`,
  ].join("");
}

function requireCapturedOutput(
  output: { readonly stdoutPath: string; readonly stderrPath: string } | undefined,
): { readonly stdoutPath: string; readonly stderrPath: string } {
  expect(output).toBeDefined();
  if (output === undefined) throw new Error("runner output artifacts missing");
  return output;
}

describe("agent test output real boundary", () => {
  it("preserves full stdout and stderr artifacts and formats the failing runner summary identically in memory and on disk", async () => {
    const stdoutContent = sampleLiteralTestValue(arbitraryDomainLiteral());
    const stderrContent = sampleLiteralTestValue(arbitraryDomainLiteral());
    const failingExitCode = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nonZeroExitCode());
    const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
    const testPath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodePath));
    const runFileName = sampleTestRunStateValue(TEST_RUN_STATE_TEST_GENERATOR.runFileName());
    const state = sampleTestRunStateValue(TEST_RUN_STATE_TEST_GENERATOR.testRunState());
    const script = failingNodeScript(stdoutContent, stderrContent, failingExitCode);
    const commandArgs = ["-e", script] as const;

    let realRun: CapturedBoundaryRun | undefined;
    await withTempDir(AGENT_ARTIFACT_DIR_PREFIX, async (productDir) => {
      const runCommand = createAgentOutputCommandRunner(productDir, { tmpDir: productDir, env: {} });
      const result = await runCommand(process.execPath, [...commandArgs]);
      const output = requireCapturedOutput(result.output);
      const stdoutArtifact = String(await readFile(output.stdoutPath));
      const stderrArtifact = String(await readFile(output.stderrPath));
      const summary = formatAgentTestOutput(
        buildFailingRecordedRun(productDir, testPath, result.exitCode, output, state, runFileName),
      );
      realRun = { exitCode: result.exitCode, stdoutArtifact, stderrArtifact, summary };
    });

    const memoryProductDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const store = createInMemoryArtifactStore();
    const processRunner = createRecordingProcessRunner([{
      command: process.execPath,
      args: [...commandArgs],
      exitCode: failingExitCode,
      signal: null,
      stdout: stdoutContent,
      stderr: stderrContent,
    }]);
    const memoryRunCommand = createAgentOutputCommandRunner(memoryProductDir, {
      tmpDir: memoryProductDir,
      env: {},
      processRunner,
      createArtifactRoot: store.createArtifactRoot,
      createArtifactWriteStream: store.createArtifactWriteStream,
    });
    const memoryResult = await memoryRunCommand(process.execPath, [...commandArgs]);
    const memoryOutput = requireCapturedOutput(memoryResult.output);

    const memoryRun: CapturedBoundaryRun = {
      exitCode: memoryResult.exitCode,
      stdoutArtifact: store.artifacts.get(memoryOutput.stdoutPath) ?? "",
      stderrArtifact: store.artifacts.get(memoryOutput.stderrPath) ?? "",
      summary: formatAgentTestOutput(
        buildFailingRecordedRun(
          memoryProductDir,
          testPath,
          memoryResult.exitCode,
          memoryOutput,
          state,
          runFileName,
        ),
      ),
    };

    expect(realRun).toBeDefined();
    expect(realRun?.exitCode).toBe(failingExitCode);
    expect(memoryRun.exitCode).toBe(failingExitCode);
    expect(realRun?.stdoutArtifact).toBe(stdoutContent);
    expect(memoryRun.stdoutArtifact).toBe(stdoutContent);
    expect(realRun?.stderrArtifact).toBe(stderrContent);
    expect(memoryRun.stderrArtifact).toBe(stderrContent);

    const expectedRunnerLine = `${AGENT_TEST_OUTPUT_TEXT.RUNNER}: ${typescriptTestingLanguage.name}`;
    const expectedExitCodeLine = `${AGENT_TEST_OUTPUT_TEXT.EXIT_CODE}: ${failingExitCode}`;
    expect(realRun?.summary).toContain(expectedRunnerLine);
    expect(memoryRun.summary).toContain(expectedRunnerLine);
    expect(realRun?.summary).toContain(expectedExitCodeLine);
    expect(memoryRun.summary).toContain(expectedExitCodeLine);
  });
});
