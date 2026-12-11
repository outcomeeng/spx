import assert from "node:assert";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runTestsCommand } from "@/commands/test";
import { JOURNAL_RUN_TERMINAL_STATUS } from "@/test/languages/types";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { TEST_PATH_VERDICT } from "@/test/run-state";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import {
  sampleTypescriptRunnerValue,
  TYPESCRIPT_RUNNER_TEST_GENERATOR,
} from "@testing/generators/testing/typescript-runner";
import { testingCommandDependencies } from "@testing/harnesses/testing/command-support";
import { createRecordingEvidenceSink, stageMixedVitestProduct } from "@testing/harnesses/testing/journal-reporter";
import {
  COPIED_SUITE_NAME,
  createRepoRootedRecordingCommandRunner,
  productRootedCommandRunner,
  VITEST_FIXTURE,
  writeVitestFixture,
} from "@testing/harnesses/testing/typescript-runner";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("typescript test runner drives real vitest", () => {
  let workspaceRoot: string | undefined;
  let cliProductDir = "";
  let passingCliPath = "";
  let failingCliPath = "";
  let verdictsProductDir = "";
  let verdictsFailingSuite = "";
  let verdictsPassingSuite = "";
  let streamingProductDir = "";
  let streamingTestFile = "";
  let detectProductDir = "";

  beforeAll(async () => {
    const [passingPath, failingPath] = sampleTypescriptRunnerValue(
      TYPESCRIPT_RUNNER_TEST_GENERATOR.testPathPair(),
    );
    const root = await createTempDir("spx-vitest-l2-");
    try {
      cliProductDir = join(root, "cli-product");
      verdictsProductDir = join(root, "verdicts-product");
      streamingProductDir = join(root, "streaming-product");
      detectProductDir = join(root, "detect-product");
      await Promise.all([
        mkdir(cliProductDir, { recursive: true }),
        mkdir(verdictsProductDir, { recursive: true }),
        mkdir(streamingProductDir, { recursive: true }),
        mkdir(detectProductDir, { recursive: true }),
      ]);
      passingCliPath = passingPath;
      failingCliPath = failingPath;
      await writeVitestFixture(cliProductDir, passingCliPath, VITEST_FIXTURE.PASSING);
      await writeVitestFixture(cliProductDir, failingCliPath, VITEST_FIXTURE.FAILING);

      verdictsFailingSuite = `failing-${COPIED_SUITE_NAME}`;
      verdictsPassingSuite = `passing-${COPIED_SUITE_NAME}`;
      await writeVitestFixture(verdictsProductDir, verdictsFailingSuite, VITEST_FIXTURE.FAILING);
      await writeVitestFixture(verdictsProductDir, verdictsPassingSuite, VITEST_FIXTURE.PASSING);

      streamingTestFile = await stageMixedVitestProduct(streamingProductDir);
      workspaceRoot = root;
    } catch (error) {
      await removeTempDir(root).catch(() => {});
      throw error;
    }
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    if (workspaceRoot !== undefined) await removeTempDir(workspaceRoot).catch(() => {});
  });

  it("invokes vitest against a passing product and exits zero", async () => {
    const runner = createRepoRootedRecordingCommandRunner();
    const result = await runTestsCommand(
      {
        requireExecution: true,
        productDir: cliProductDir,
        passing: false,
        targets: { operands: [passingCliPath], recursive: false },
      },
      testingCommandDependencies(runner),
    );

    expect(result.dispatch.exitCode).toBe(0);
    expect(runner.calls.flatMap((call) => call.args)).toContain(passingCliPath);
  });

  it("invokes vitest against a failing product and exits non-zero", async () => {
    const runner = createRepoRootedRecordingCommandRunner();
    const result = await runTestsCommand(
      {
        requireExecution: true,
        productDir: cliProductDir,
        passing: false,
        targets: { operands: [failingCliPath], recursive: false },
      },
      testingCommandDependencies(runner),
    );

    expect(result.dispatch.exitCode).not.toBe(0);
    expect(runner.calls.flatMap((call) => call.args)).toContain(failingCliPath);
  });

  it("maps the failing file to failed and the passing file to passed from one real vitest JSON report", async () => {
    const result = await typescriptTestingLanguage.runTests(
      {
        productDir: verdictsProductDir,
        testPaths: [verdictsFailingSuite, verdictsPassingSuite],
        excludedNodePaths: [],
      },
      productRootedCommandRunner(),
    );

    expect(result.invoked).toBe(true);
    assert(result.invoked);
    expect(result.pathVerdicts).toEqual([
      { testPath: verdictsFailingSuite, verdict: TEST_PATH_VERDICT.FAILED },
      { testPath: verdictsPassingSuite, verdict: TEST_PATH_VERDICT.PASSED },
    ]);
  });

  it("resolves the default vitest starter and streams evidence when driven with only a sink", async () => {
    const exitCodeBeforeRun = process.exitCode;
    const sink = createRecordingEvidenceSink();

    const streamingRun = typescriptTestingLanguage.runTestsStreaming;
    expect(streamingRun).toBeDefined();
    if (streamingRun === undefined) return;
    const invocation = await streamingRun(
      { productDir: streamingProductDir, testPaths: [streamingTestFile] },
      { sink, isLanguagePresent: () => true },
    );

    expect(sink.scopes).toHaveLength(1);
    expect(sink.findings).toHaveLength(1);
    expect(sink.findings[0]?.moduleId).toBe(sink.scopes[0]?.moduleId);
    expect(invocation).toEqual({ invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.FAILED });
    expect(process.exitCode).toBe(exitCodeBeforeRun);
  });

  it("falls back to marker-based TypeScript detection on disk without an override", async () => {
    expect(typescriptTestingLanguage.detect(detectProductDir)).toBe(false);
    await writeFile(join(detectProductDir, TYPESCRIPT_MARKER), "");
    expect(typescriptTestingLanguage.detect(detectProductDir)).toBe(true);
  });
});
