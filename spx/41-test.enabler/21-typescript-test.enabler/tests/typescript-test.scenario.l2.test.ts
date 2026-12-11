import assert from "node:assert";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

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
import { withTestingTempProductDir } from "@testing/harnesses/testing/harness";
import { createRecordingEvidenceSink, withMixedVitestProduct } from "@testing/harnesses/testing/journal-reporter";
import {
  createRepoRootedRecordingCommandRunner,
  productRootedCommandRunner,
  VITEST_FIXTURE,
  withTempVitestProductAt,
  withTempVitestSuites,
  writeVitestFixture,
} from "@testing/harnesses/testing/typescript-runner";

describe("typescript test runner drives real vitest", () => {
  it("invokes vitest against a passing product and exits zero", async () => {
    const [testPath, failingDecoyPath] = sampleTypescriptRunnerValue(
      TYPESCRIPT_RUNNER_TEST_GENERATOR.testPathPair(),
    );
    await withTempVitestProductAt(
      VITEST_FIXTURE.PASSING,
      testPath,
      async (productDir) => {
        await writeVitestFixture(
          productDir,
          failingDecoyPath,
          VITEST_FIXTURE.FAILING,
        );
        const runner = createRepoRootedRecordingCommandRunner();
        const result = await runTestsCommand(
          { requireExecution: true, productDir, passing: false, targets: { operands: [testPath], recursive: false } },
          testingCommandDependencies(runner),
        );

        expect(result.dispatch.exitCode).toBe(0);
        expect(runner.calls.flatMap((call) => call.args)).toContain(testPath);
      },
    );
  });

  it("invokes vitest against a failing product and exits non-zero", async () => {
    const testPath = sampleTypescriptRunnerValue(
      TYPESCRIPT_RUNNER_TEST_GENERATOR.testFilePath(),
    );
    await withTempVitestProductAt(
      VITEST_FIXTURE.FAILING,
      testPath,
      async (productDir) => {
        const runner = createRepoRootedRecordingCommandRunner();
        const result = await runTestsCommand(
          { requireExecution: true, productDir, passing: false, targets: { operands: [testPath], recursive: false } },
          testingCommandDependencies(runner),
        );

        expect(result.dispatch.exitCode).not.toBe(0);
        expect(runner.calls.flatMap((call) => call.args)).toContain(testPath);
      },
    );
  });

  it("maps the failing file to failed and the passing file to passed from one real vitest JSON report", async () => {
    await withTempVitestSuites(
      [VITEST_FIXTURE.FAILING, VITEST_FIXTURE.PASSING],
      async ({ productDir, suitePaths }) => {
        const [failingPath, passingPath] = suitePaths;
        assert(failingPath !== undefined && passingPath !== undefined);

        const result = await typescriptTestingLanguage.runTests(
          { productDir, testPaths: [failingPath, passingPath], excludedNodePaths: [] },
          productRootedCommandRunner(),
        );

        expect(result.invoked).toBe(true);
        assert(result.invoked);
        expect(result.pathVerdicts).toEqual([
          { testPath: failingPath, verdict: TEST_PATH_VERDICT.FAILED },
          { testPath: passingPath, verdict: TEST_PATH_VERDICT.PASSED },
        ]);
      },
    );
  });

  it("resolves the default vitest starter and streams evidence when driven with only a sink", async () => {
    await withMixedVitestProduct(async (productDir, testFileName) => {
      const exitCodeBeforeRun = process.exitCode;
      const sink = createRecordingEvidenceSink();

      const streamingRun = typescriptTestingLanguage.runTestsStreaming;
      expect(streamingRun).toBeDefined();
      if (streamingRun === undefined) return;
      const invocation = await streamingRun(
        { productDir, testPaths: [testFileName] },
        { sink, isLanguagePresent: () => true },
      );

      expect(sink.scopes).toHaveLength(1);
      expect(sink.findings).toHaveLength(1);
      expect(sink.findings[0]?.moduleId).toBe(sink.scopes[0]?.moduleId);
      expect(invocation).toEqual({ invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.FAILED });
      expect(process.exitCode).toBe(exitCodeBeforeRun);
    });
  });

  it("falls back to marker-based TypeScript detection on disk without an override", async () => {
    await withTestingTempProductDir(async (productDir) => {
      expect(typescriptTestingLanguage.detect(productDir)).toBe(false);
      await writeFile(join(productDir, TYPESCRIPT_MARKER), "");
      expect(typescriptTestingLanguage.detect(productDir)).toBe(true);
    });
  });
});
