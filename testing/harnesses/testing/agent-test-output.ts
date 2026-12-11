import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import { PassThrough, Writable } from "node:stream";

import { expect } from "vitest";

import { type RecordedTestRun, TEST_RESULT_KIND } from "@/commands/test";
import {
  NO_RUNNER_INVOCATION_EXIT_CODE,
  SUCCESS_EXIT_CODE,
  UNSUPPORTED_TEST_SELECTION_EXIT_CODE,
} from "@/domains/test";
import { TESTING_CLI } from "@/interfaces/cli/test";
import { AGENT_TEST_OUTPUT_TEXT, formatAgentTestOutput } from "@/interfaces/cli/test-agent-output";
import { createAgentOutputCommandRunner, PROCESS_FAILURE_EXIT_CODE } from "@/interfaces/cli/test-runner-deps";
import type { ProcessRunner } from "@/lib/process-lifecycle";
import { pythonTestingLanguage } from "@/test/languages/python";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import {
  TEST_RUN_STATE_FIELDS,
  TEST_RUN_STATE_STATUS,
  type TestRunFile,
  type TestRunState,
  type TestRunStateStatus,
} from "@/test/run-state";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import {
  arbitraryDomainLiteral,
  arbitrarySourceFilePath,
  sampleLiteralTestValue,
} from "@testing/generators/literal/literal";
import { nodeOperand, sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import { createRecordingProcessRunner } from "@testing/harnesses/test-environment/recording-process-runner";
import { runTestingCli, type TestingCliCall, testingCliDeps } from "@testing/harnesses/testing/cli";

interface PassingAgentRunFixture {
  readonly run: RecordedTestRun;
  readonly stdoutPath: string;
  readonly stderrPath: string;
}

const NODE_EVAL_ARG = "-e";

function sampleText(): string {
  return sampleLiteralTestValue(arbitraryDomainLiteral());
}

function testRunFile(runFilePath: string): TestRunFile {
  return {
    runsDir: sampleText(),
    runFilePath,
    runFileName: sampleText(),
    runToken: sampleText(),
    runId: sampleText(),
    startedAt: sampleText(),
  };
}

function testRunState(runStatus: TestRunStateStatus): TestRunState {
  return {
    branchName: sampleText(),
    headSha: sampleText(),
    testingConfigDigest: sampleText(),
    runnerOutcomes: [],
    discoveredTestPathsDigest: sampleText(),
    discoveredTestContentDigest: sampleText(),
    productInputDigests: [],
    startedAt: sampleText(),
    completedAt: sampleText(),
    [TEST_RUN_STATE_FIELDS.STATUS]: runStatus,
  };
}

function passingAgentRun(productDir: string, testPaths: readonly string[] = []): PassingAgentRunFixture {
  const stdoutPath = join(productDir, AGENT_TEST_OUTPUT_TEXT.STDOUT);
  const stderrPath = join(productDir, AGENT_TEST_OUTPUT_TEXT.STDERR);
  return {
    stdoutPath,
    stderrPath,
    run: {
      kind: TEST_RESULT_KIND.EXECUTED,
      dispatch: {
        exitCode: SUCCESS_EXIT_CODE,
        groups: [],
        unmatched: [],
        unresolvedTargets: [],
        reports: [{
          runnerId: typescriptTestingLanguage.name,
          testPaths,
          exitCode: SUCCESS_EXIT_CODE,
          output: { stdoutPath, stderrPath },
        }],
        outcomes: [],
      },
      runFile: testRunFile(join(productDir, AGENT_TEST_OUTPUT_TEXT.STATE_FILE)),
      recorded: testRunState(TEST_RUN_STATE_STATUS.PASSED),
    },
  };
}

function failingPythonRun(
  productDir: string,
  failingPath: string,
  failingExitCode: number,
  failingTestPaths?: readonly string[],
): RecordedTestRun {
  const failureOutput = {
    stdoutPath: join(productDir, AGENT_TEST_OUTPUT_TEXT.STDOUT),
    stderrPath: join(productDir, AGENT_TEST_OUTPUT_TEXT.STDERR),
    ...(failingTestPaths === undefined ? {} : { failingTestPaths }),
  };
  return {
    kind: TEST_RESULT_KIND.EXECUTED,
    dispatch: {
      exitCode: failingExitCode,
      groups: [],
      unmatched: [],
      unresolvedTargets: [],
      reports: [{
        runnerId: pythonTestingLanguage.name,
        testPaths: [failingPath],
        exitCode: failingExitCode,
        output: failureOutput,
      }],
      outcomes: [],
    },
    runFile: testRunFile(join(productDir, AGENT_TEST_OUTPUT_TEXT.STATE_FILE)),
    recorded: testRunState(TEST_RUN_STATE_STATUS.FAILED),
  };
}

export interface NoReportedFailedPathsObservation {
  readonly output: string;
  readonly runnerName: string;
  readonly exitCode: number;
  readonly requestedPathCount: number;
  readonly requestedPath: string;
  readonly stdoutPath: string;
  readonly stderrPath: string;
}

function observeFailingRunnerWithoutReportedPaths(
  failingTestPaths?: readonly string[],
): NoReportedFailedPathsObservation {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
  const requestedPath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(pythonTestingLanguage, nodePath));
  const exitCode = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nonZeroExitCode());
  const run = failingPythonRun(productDir, requestedPath, exitCode, failingTestPaths);
  const [report] = run.dispatch.reports;
  return {
    output: formatAgentTestOutput(run),
    runnerName: report.runnerId,
    exitCode: report.exitCode,
    requestedPathCount: report.testPaths.length,
    requestedPath,
    stdoutPath: join(productDir, AGENT_TEST_OUTPUT_TEXT.STDOUT),
    stderrPath: join(productDir, AGENT_TEST_OUTPUT_TEXT.STDERR),
  };
}

export interface FailedRunnerDetailsObservation {
  readonly output: string;
  readonly runnerName: string;
  readonly exitCode: number;
  readonly failingPath: string;
  readonly unreportedPath: string;
  readonly runFilePath: string;
  readonly stdoutPath: string;
  readonly stderrPath: string;
}

export function observeFailingRunnerWithReportedFailingPath(): FailedRunnerDetailsObservation {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
  const [failingPath, unreportedPath] = sampleDispatchValue(
    TEST_DISPATCH_GENERATOR.distinctTestFilesUnder(typescriptTestingLanguage, nodePath),
  );
  const stdoutPath = join(productDir, AGENT_TEST_OUTPUT_TEXT.STDOUT);
  const stderrPath = join(productDir, AGENT_TEST_OUTPUT_TEXT.STDERR);
  const runFilePath = join(productDir, AGENT_TEST_OUTPUT_TEXT.STATE_FILE);
  const failingExitCode = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nonZeroExitCode());
  const run: RecordedTestRun = {
    kind: TEST_RESULT_KIND.EXECUTED,
    dispatch: {
      exitCode: failingExitCode,
      groups: [],
      unmatched: [],
      unresolvedTargets: [],
      reports: [{
        runnerId: typescriptTestingLanguage.name,
        testPaths: [failingPath, unreportedPath],
        exitCode: failingExitCode,
        output: { stdoutPath, stderrPath, failingTestPaths: [failingPath] },
      }],
      outcomes: [],
    },
    runFile: testRunFile(runFilePath),
    recorded: testRunState(TEST_RUN_STATE_STATUS.FAILED),
  };
  return {
    output: formatAgentTestOutput(run),
    runnerName: typescriptTestingLanguage.name,
    exitCode: failingExitCode,
    failingPath,
    unreportedPath,
    runFilePath,
    stdoutPath,
    stderrPath,
  };
}

export function observeFailingRunnerWithoutFailureMetadata(): NoReportedFailedPathsObservation {
  return observeFailingRunnerWithoutReportedPaths();
}

export function observeFailingRunnerWithEmptyFailureMetadata(): NoReportedFailedPathsObservation {
  return observeFailingRunnerWithoutReportedPaths([]);
}

export async function expectPassingAgentModeUsesCapturedOutput(): Promise<void> {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const agentCalls: TestingCliCall[] = [];
  const streamCalls: TestingCliCall[] = [];
  const { run, stdoutPath, stderrPath } = passingAgentRun(productDir);

  const result = await runTestingCli([
    TESTING_CLI.commandName,
    TESTING_CLI.passingSubcommand,
    TESTING_CLI.agentOption,
  ], testingCliDeps(productDir, run, agentCalls, streamCalls));

  expect(agentCalls).toEqual([{ productDir, passing: true }]);
  expect(streamCalls).toEqual([]);
  expect(result.exitCodes).toEqual([SUCCESS_EXIT_CODE]);
  expect(result.stdout).toContain(AGENT_TEST_OUTPUT_TEXT.HEADER);
  expect(result.stdout).toContain(stdoutPath);
  expect(result.stdout).toContain(stderrPath);
}

export async function expectParentAgentModeUsesCapturedOutput(): Promise<void> {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const agentCalls: TestingCliCall[] = [];
  const streamCalls: TestingCliCall[] = [];
  const { run, stdoutPath, stderrPath } = passingAgentRun(productDir);

  const result = await runTestingCli([
    TESTING_CLI.commandName,
    TESTING_CLI.agentOption,
    TESTING_CLI.passingSubcommand,
  ], testingCliDeps(productDir, run, agentCalls, streamCalls));

  expect(agentCalls).toEqual([{ productDir, passing: true }]);
  expect(streamCalls).toEqual([]);
  expect(result.exitCodes).toEqual([SUCCESS_EXIT_CODE]);
  expect(result.stdout).toContain(AGENT_TEST_OUTPUT_TEXT.HEADER);
  expect(result.stdout).toContain(stdoutPath);
  expect(result.stdout).toContain(stderrPath);
}

export function expectAgentSummaryReportsPassingCountsAndArtifacts(): void {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
  const passingPath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodePath));
  const stdoutPath = join(productDir, AGENT_TEST_OUTPUT_TEXT.STDOUT);
  const stderrPath = join(productDir, AGENT_TEST_OUTPUT_TEXT.STDERR);
  const run: RecordedTestRun = {
    kind: TEST_RESULT_KIND.EXECUTED,
    dispatch: {
      exitCode: SUCCESS_EXIT_CODE,
      groups: [],
      unmatched: [],
      unresolvedTargets: [],
      reports: [{
        runnerId: typescriptTestingLanguage.name,
        testPaths: [passingPath],
        exitCode: SUCCESS_EXIT_CODE,
        output: { stdoutPath, stderrPath },
      }],
      outcomes: [],
    },
    runFile: testRunFile(join(productDir, AGENT_TEST_OUTPUT_TEXT.STATE_FILE)),
    recorded: testRunState(TEST_RUN_STATE_STATUS.PASSED),
  };

  const output = formatAgentTestOutput(run);

  expect(output).toContain(`${AGENT_TEST_OUTPUT_TEXT.TESTS}: 1`);
  expect(output).toContain(stdoutPath);
  expect(output).toContain(stderrPath);
  expect(output).not.toContain(passingPath);
}

export function expectAgentSummaryReportsNoRunnerReportsAsFailure(): void {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
  const selectedPath = sampleDispatchValue(
    TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodePath),
  );
  const run: RecordedTestRun = {
    kind: TEST_RESULT_KIND.EXECUTED,
    dispatch: {
      exitCode: NO_RUNNER_INVOCATION_EXIT_CODE,
      groups: [{
        language: typescriptTestingLanguage,
        testPaths: [selectedPath],
      }],
      unmatched: [],
      unresolvedTargets: [],
      reports: [],
      outcomes: [],
    },
    runFile: testRunFile(join(productDir, AGENT_TEST_OUTPUT_TEXT.STATE_FILE)),
    recorded: testRunState(TEST_RUN_STATE_STATUS.PASSED),
  };

  const output = formatAgentTestOutput(run);

  expect(output).toContain(`${AGENT_TEST_OUTPUT_TEXT.STATUS}: ${TEST_RUN_STATE_STATUS.FAILED}`);
  expect(output).toContain(`${AGENT_TEST_OUTPUT_TEXT.EXIT_CODE}: ${NO_RUNNER_INVOCATION_EXIT_CODE}`);
  expect(output).toContain(`${AGENT_TEST_OUTPUT_TEXT.RUNNER}: ${typescriptTestingLanguage.name}`);
  expect(output).toContain("skippedTests");
  expect(output).toContain(selectedPath);
}

export function expectAgentSummaryReportsUnreportedGroupWhenAnotherRunnerFails(): void {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
  const failingPath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodePath));
  const unreportedPath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(pythonTestingLanguage, nodePath));
  const failingExitCode = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nonZeroExitCode());
  const run: RecordedTestRun = {
    kind: TEST_RESULT_KIND.EXECUTED,
    dispatch: {
      exitCode: failingExitCode,
      groups: [{
        language: typescriptTestingLanguage,
        testPaths: [failingPath],
      }, {
        language: pythonTestingLanguage,
        testPaths: [unreportedPath],
      }],
      unmatched: [],
      unresolvedTargets: [],
      reports: [{
        runnerId: typescriptTestingLanguage.name,
        testPaths: [failingPath],
        exitCode: failingExitCode,
      }],
      outcomes: [],
    },
    runFile: testRunFile(join(productDir, AGENT_TEST_OUTPUT_TEXT.STATE_FILE)),
    recorded: testRunState(TEST_RUN_STATE_STATUS.FAILED),
  };

  const output = formatAgentTestOutput(run);

  expect(output).toContain(`${AGENT_TEST_OUTPUT_TEXT.RUNNER}: ${typescriptTestingLanguage.name}`);
  expect(output).not.toContain(failingPath);
  expect(output).toContain(`${AGENT_TEST_OUTPUT_TEXT.RUNNER}: ${pythonTestingLanguage.name}`);
  expect(output).toContain(AGENT_TEST_OUTPUT_TEXT.SKIPPED_TESTS);
  expect(output).toContain(unreportedPath);
}

export function expectAgentSummaryReportsUnreportedGroupWhenReportedRunnersPass(): void {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
  const reportedPath = sampleDispatchValue(
    TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodePath),
  );
  const unreportedPath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(pythonTestingLanguage, nodePath));
  const run: RecordedTestRun = {
    kind: TEST_RESULT_KIND.EXECUTED,
    dispatch: {
      exitCode: SUCCESS_EXIT_CODE,
      groups: [{
        language: typescriptTestingLanguage,
        testPaths: [reportedPath],
      }, {
        language: pythonTestingLanguage,
        testPaths: [unreportedPath],
      }],
      unmatched: [],
      unresolvedTargets: [],
      reports: [{
        runnerId: typescriptTestingLanguage.name,
        testPaths: [reportedPath],
        exitCode: SUCCESS_EXIT_CODE,
      }],
      outcomes: [],
    },
    runFile: testRunFile(join(productDir, AGENT_TEST_OUTPUT_TEXT.STATE_FILE)),
    recorded: testRunState(TEST_RUN_STATE_STATUS.PASSED),
  };

  const output = formatAgentTestOutput(run);

  expect(output).toContain(`${AGENT_TEST_OUTPUT_TEXT.RUNNER}: ${typescriptTestingLanguage.name}`);
  expect(output).toContain(`${AGENT_TEST_OUTPUT_TEXT.RUNNER}: ${pythonTestingLanguage.name}`);
  expect(output).toContain(AGENT_TEST_OUTPUT_TEXT.SKIPPED_TESTS);
  expect(output).toContain(unreportedPath);
  expect(output).not.toContain(reportedPath);
}

export async function expectAgentModeNoRunnerReportsExitCode(): Promise<void> {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
  const selectedPath = sampleDispatchValue(
    TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodePath),
  );
  const agentCalls: TestingCliCall[] = [];
  const streamCalls: TestingCliCall[] = [];
  const run: RecordedTestRun = {
    kind: TEST_RESULT_KIND.EXECUTED,
    dispatch: {
      exitCode: NO_RUNNER_INVOCATION_EXIT_CODE,
      groups: [{
        language: typescriptTestingLanguage,
        testPaths: [selectedPath],
      }],
      unmatched: [],
      unresolvedTargets: [],
      reports: [],
      outcomes: [],
    },
    runFile: testRunFile(join(productDir, AGENT_TEST_OUTPUT_TEXT.STATE_FILE)),
    recorded: testRunState(TEST_RUN_STATE_STATUS.PASSED),
  };

  const result = await runTestingCli([
    TESTING_CLI.commandName,
    TESTING_CLI.agentOption,
    TESTING_CLI.passingSubcommand,
  ], testingCliDeps(productDir, run, agentCalls, streamCalls));

  expect(agentCalls).toEqual([{ productDir, passing: true }]);
  expect(streamCalls).toEqual([]);
  expect(result.exitCodes).toEqual([NO_RUNNER_INVOCATION_EXIT_CODE]);
  expect(result.stdout).toContain(selectedPath);
}

export function expectAgentSummaryReportsUnmatchedPaths(): void {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
  const unmatchedPath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.unmatchedTestFileUnder(nodePath));
  const run: RecordedTestRun = {
    kind: TEST_RESULT_KIND.EXECUTED,
    dispatch: {
      exitCode: UNSUPPORTED_TEST_SELECTION_EXIT_CODE,
      groups: [],
      unmatched: [unmatchedPath],
      unresolvedTargets: [],
      reports: [],
      outcomes: [],
    },
    runFile: testRunFile(join(productDir, AGENT_TEST_OUTPUT_TEXT.STATE_FILE)),
    recorded: testRunState(TEST_RUN_STATE_STATUS.FAILED),
  };

  const output = formatAgentTestOutput(run);

  expect(output).toContain("unmatched");
  expect(output).toContain(unmatchedPath);
}

export function expectAgentSummaryReportsUnresolvedTargets(): void {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
  const unresolvedOperand = nodeOperand(nodePath);
  const run: RecordedTestRun = {
    kind: TEST_RESULT_KIND.EXECUTED,
    dispatch: {
      exitCode: UNSUPPORTED_TEST_SELECTION_EXIT_CODE,
      groups: [],
      unmatched: [],
      unresolvedTargets: [unresolvedOperand],
      reports: [],
      outcomes: [],
    },
    runFile: testRunFile(join(productDir, AGENT_TEST_OUTPUT_TEXT.STATE_FILE)),
    recorded: testRunState(TEST_RUN_STATE_STATUS.FAILED),
  };

  const output = formatAgentTestOutput(run);

  expect(output).toContain("unresolvedTargets");
  expect(output).toContain(unresolvedOperand);
}

export function expectAgentSummaryReportsUnresolvedChangedSources(): void {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const unresolvedSourcePath = sampleLiteralTestValue(arbitrarySourceFilePath());
  const run: RecordedTestRun = {
    kind: TEST_RESULT_KIND.EXECUTED,
    dispatch: {
      exitCode: UNSUPPORTED_TEST_SELECTION_EXIT_CODE,
      groups: [],
      unmatched: [],
      unresolvedTargets: [],
      unresolvedChangedSourceFiles: [unresolvedSourcePath],
      reports: [],
      outcomes: [],
    },
    runFile: testRunFile(join(productDir, AGENT_TEST_OUTPUT_TEXT.STATE_FILE)),
    recorded: testRunState(TEST_RUN_STATE_STATUS.FAILED),
  };

  const output = formatAgentTestOutput(run);

  expect(output).toContain("unresolvedChangedSourceFiles");
  expect(output).toContain(unresolvedSourcePath);
}

export async function expectAgentOutputDependencySurface(): Promise<void> {
  const runnerDeps = await import("@/interfaces/cli/test-runner-deps");

  expect(runnerDeps).not.toHaveProperty("AGENT_TEST_OUTPUT_COMMAND");
  expect(runnerDeps).not.toHaveProperty("AGENT_TEST_OUTPUT_PROCESS_EVENT");
  expect(runnerDeps).not.toHaveProperty("AGENT_TEST_OUTPUT_STREAM_METHOD");
  expect(runnerDeps).not.toHaveProperty("AGENT_TEST_OUTPUT_TEXT_ENCODING");
}

export function createInMemoryArtifactStore(): {
  readonly artifacts: Map<string, string>;
  readonly createdRoots: string[];
  readonly createArtifactRoot: (prefix: string) => Promise<string>;
  readonly createArtifactWriteStream: (path: string) => Writable;
} {
  const artifacts = new Map<string, string>();
  const createdRoots: string[] = [];
  return {
    artifacts,
    createdRoots,
    createArtifactRoot: async (prefix) => {
      const root = `${prefix}${createdRoots.length}`;
      createdRoots.push(root);
      return root;
    },
    createArtifactWriteStream: (path) => {
      const chunks: string[] = [];
      return new Writable({
        write(chunk, _encoding, callback) {
          chunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk as Uint8Array).toString("utf8"));
          callback();
        },
        final(callback) {
          artifacts.set(path, chunks.join(""));
          callback();
        },
      });
    },
  };
}

export async function expectAgentArtifactDirectoryCreationDeferred(): Promise<void> {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const store = createInMemoryArtifactStore();

  createAgentOutputCommandRunner(productDir, {
    tmpDir: productDir,
    processRunner: createRecordingProcessRunner([]),
    createArtifactRoot: store.createArtifactRoot,
    createArtifactWriteStream: store.createArtifactWriteStream,
  });

  expect(store.createdRoots).toEqual([]);
}

export async function expectAgentOutputCapturesStreamsAndEnv(): Promise<void> {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const runnerCommand = sampleLiteralTestValue(arbitraryDomainLiteral());
  const runnerArg = sampleLiteralTestValue(arbitraryDomainLiteral());
  const stdoutContent = sampleLiteralTestValue(arbitraryDomainLiteral());
  const stderrContent = sampleLiteralTestValue(arbitraryDomainLiteral());
  const envKey = sampleLiteralTestValue(arbitraryDomainLiteral());
  const envValue = sampleLiteralTestValue(arbitraryDomainLiteral());
  const store = createInMemoryArtifactStore();
  const processRunner = createRecordingProcessRunner([{
    command: runnerCommand,
    args: [runnerArg],
    exitCode: SUCCESS_EXIT_CODE,
    signal: null,
    stdout: stdoutContent,
    stderr: stderrContent,
  }]);

  const runCommand = createAgentOutputCommandRunner(productDir, {
    tmpDir: productDir,
    processRunner,
    env: { [envKey]: envValue },
    createArtifactRoot: store.createArtifactRoot,
    createArtifactWriteStream: store.createArtifactWriteStream,
  });
  const result = await runCommand(runnerCommand, [runnerArg]);

  expect(result.exitCode).toBe(SUCCESS_EXIT_CODE);
  expect(result.output).toBeDefined();
  if (result.output === undefined) throw new Error("Expected captured runner output");
  expect(store.artifacts.get(result.output.stdoutPath)).toBe(stdoutContent);
  expect(store.artifacts.get(result.output.stderrPath)).toBe(stderrContent);
  expect(processRunner.received).toEqual([{
    command: runnerCommand,
    args: [runnerArg],
    cwd: productDir,
    env: { [envKey]: envValue },
  }]);
}

export async function expectAgentOutputPreservesCommandAndArgs(): Promise<void> {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const runnerCommand = sampleLiteralTestValue(arbitraryDomainLiteral());
  const runnerArg = sampleLiteralTestValue(arbitraryDomainLiteral());
  const envKey = sampleLiteralTestValue(arbitraryDomainLiteral());
  const envValue = sampleLiteralTestValue(arbitraryDomainLiteral());
  const store = createInMemoryArtifactStore();
  const processRunner = createRecordingProcessRunner([{
    command: runnerCommand,
    args: [NODE_EVAL_ARG, runnerArg],
    exitCode: SUCCESS_EXIT_CODE,
    signal: null,
    stdout: "",
    stderr: "",
  }]);
  const runCommand = createAgentOutputCommandRunner(productDir, {
    tmpDir: productDir,
    processRunner,
    env: { [envKey]: envValue },
    createArtifactRoot: store.createArtifactRoot,
    createArtifactWriteStream: store.createArtifactWriteStream,
  });

  const result = await runCommand(runnerCommand, [NODE_EVAL_ARG, runnerArg]);

  expect(result.exitCode).toBe(SUCCESS_EXIT_CODE);
  expect(processRunner.received).toEqual([{
    command: runnerCommand,
    args: [NODE_EVAL_ARG, runnerArg],
    cwd: productDir,
    env: { [envKey]: envValue },
  }]);
}

export async function expectAgentOutputArtifactWriteFailure(): Promise<void> {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const failureMessage = sampleLiteralTestValue(arbitraryDomainLiteral());
  const store = createInMemoryArtifactStore();
  const runCommand = createAgentOutputCommandRunner(productDir, {
    tmpDir: productDir,
    env: {},
    processRunner: persistentInMemoryProcessRunner(),
    createArtifactRoot: store.createArtifactRoot,
    createArtifactWriteStream: () => failingArtifactWriteStream(failureMessage),
  });

  const result = await runCommand(
    sampleLiteralTestValue(arbitraryDomainLiteral()),
    [sampleLiteralTestValue(arbitraryDomainLiteral())],
  );

  expect(result).toEqual({ exitCode: PROCESS_FAILURE_EXIT_CODE });
}

export async function expectAgentOutputKeepsChildStreamsOffTerminal(): Promise<void> {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const runnerCommand = sampleLiteralTestValue(arbitraryDomainLiteral());
  const runnerArg = sampleLiteralTestValue(arbitraryDomainLiteral());
  const stdoutContent = sampleLiteralTestValue(arbitraryDomainLiteral());
  const stderrContent = sampleLiteralTestValue(arbitraryDomainLiteral());
  const store = createInMemoryArtifactStore();
  const processRunner = createRecordingProcessRunner([{
    command: runnerCommand,
    args: [runnerArg],
    exitCode: SUCCESS_EXIT_CODE,
    signal: null,
    stdout: stdoutContent,
    stderr: stderrContent,
  }]);

  const terminalStdout: string[] = [];
  const terminalStderr: string[] = [];
  const originalStdoutWrite = process.stdout.write.bind(process.stdout);
  const originalStderrWrite = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk: string | Uint8Array): boolean => {
    terminalStdout.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  };
  process.stderr.write = (chunk: string | Uint8Array): boolean => {
    terminalStderr.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  };

  try {
    const runCommand = createAgentOutputCommandRunner(productDir, {
      tmpDir: productDir,
      env: {},
      processRunner,
      createArtifactRoot: store.createArtifactRoot,
      createArtifactWriteStream: store.createArtifactWriteStream,
    });
    const result = await runCommand(runnerCommand, [runnerArg]);

    expect(result.exitCode).toBe(SUCCESS_EXIT_CODE);
    expect(result.output).toBeDefined();
    if (result.output === undefined) throw new Error("Expected captured runner output");
    expect(store.artifacts.get(result.output.stdoutPath)).toBe(stdoutContent);
    expect(store.artifacts.get(result.output.stderrPath)).toBe(stderrContent);
    expect(terminalStdout.join("")).not.toContain(stdoutContent);
    expect(terminalStderr.join("")).not.toContain(stderrContent);
  } finally {
    process.stdout.write = originalStdoutWrite;
    process.stderr.write = originalStderrWrite;
  }
}

function persistentInMemoryProcessRunner(): ProcessRunner {
  return {
    spawn(command, args) {
      const child = new EventEmitter() as EventEmitter & {
        stdout: PassThrough;
        stderr: PassThrough;
        stdin: PassThrough;
        pid: number | undefined;
        exitCode: number | null;
        signalCode: NodeJS.Signals | null;
        killed: boolean;
        kill: () => boolean;
      };
      child.stdout = new PassThrough();
      child.stderr = new PassThrough();
      child.stdin = new PassThrough();
      child.pid = undefined;
      child.exitCode = null;
      child.signalCode = null;
      child.killed = false;
      child.kill = () => {
        child.killed = true;
        return true;
      };
      setImmediate(() => {
        child.stdout.write(command);
        child.stderr.write(args.join(""));
      });
      return child as unknown as ChildProcess;
    },
  };
}

function failingArtifactWriteStream(message: string): Writable {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback(new Error(message));
    },
    final(callback) {
      callback();
    },
  });
}
