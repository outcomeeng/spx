import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { runTestsCommand } from "@/commands/test";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { TEST_PATH_VERDICT } from "@/test/run-state";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import {
  sampleTypescriptRunnerValue,
  TYPESCRIPT_RUNNER_TEST_GENERATOR,
} from "@testing/generators/testing/typescript-runner";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { withInMemoryTestingProduct } from "@testing/harnesses/testing/in-memory-product";
import {
  runReportedEntriesScenario,
  SIMULATED_EXIT_CODE,
  SIMULATED_REPORT,
} from "@testing/harnesses/testing/simulated-report";
import {
  createRecordingCommandRunner,
  oracleTypescriptExcludeFlag,
  runWithReportedNamesThroughSymlink,
  runWithReportedStatuses,
  runWithSimulatedReport,
  twoDistinctTestPaths,
} from "@testing/harnesses/testing/typescript-recording-runner";

describe("typescript test runner reports a verdict per test path from Vitest's JSON report", () => {
  it("maps the failing TypeScript path to failed and the passing TypeScript path to passed within one invocation", async () => {
    const [failingPath, passingPath] = twoDistinctTestPaths();

    const invocation = await runReportedEntriesScenario(runWithReportedStatuses, {
      exitCode: SIMULATED_EXIT_CODE.FAILURE,
      testPaths: [failingPath, passingPath],
      reportedEntries: [[failingPath, TEST_PATH_VERDICT.FAILED], [passingPath, TEST_PATH_VERDICT.PASSED]],
    });

    expect(invocation).toMatchObject({
      invoked: true,
      exitCode: SIMULATED_EXIT_CODE.FAILURE,
      pathVerdicts: [
        { testPath: failingPath, verdict: TEST_PATH_VERDICT.FAILED },
        { testPath: passingPath, verdict: TEST_PATH_VERDICT.PASSED },
      ],
    });
  });

  it("maps a supplied TypeScript path absent from the Vitest report to not-run", async () => {
    const [reportedPath, omittedPath] = twoDistinctTestPaths();

    const invocation = await runReportedEntriesScenario(runWithReportedStatuses, {
      exitCode: SIMULATED_EXIT_CODE.SUCCESS,
      testPaths: [reportedPath, omittedPath],
      reportedEntries: [[reportedPath, TEST_PATH_VERDICT.PASSED]],
    });

    expect(invocation).toMatchObject({
      invoked: true,
      pathVerdicts: [
        { testPath: reportedPath, verdict: TEST_PATH_VERDICT.PASSED },
        { testPath: omittedPath, verdict: TEST_PATH_VERDICT.NOT_RUN },
      ],
    });
  });

  it("reports the failed verdict of the entry named under the resolved product directory when the product directory is a symbolic link", async () => {
    const [testPath] = twoDistinctTestPaths();

    const invocation = await runReportedEntriesScenario(runWithReportedNamesThroughSymlink, {
      exitCode: SIMULATED_EXIT_CODE.SUCCESS,
      testPaths: [testPath],
      reportedEntries: [[testPath, TEST_PATH_VERDICT.FAILED]],
    });

    expect(invocation).toMatchObject({
      invoked: true,
      pathVerdicts: [{ testPath, verdict: TEST_PATH_VERDICT.FAILED }],
    });
  });

  it.each([SIMULATED_REPORT.MISSING, SIMULATED_REPORT.MALFORMED])(
    "carries no path verdicts and a non-zero exit code when the report is %s",
    async (report) => {
      const testPaths = twoDistinctTestPaths();

      const invocation = await runWithSimulatedReport({ exitCode: SIMULATED_EXIT_CODE.SUCCESS, report }, testPaths);

      expect(invocation.invoked).toBe(true);
      if (!invocation.invoked) return;
      expect(invocation.exitCode).not.toBe(SIMULATED_EXIT_CODE.SUCCESS);
      expect(invocation.pathVerdicts).toBeUndefined();
    },
  );
});

describe("typescript test runner invocation", () => {
  it("passes config-derived node exclusions to vitest for spx test passing", async () => {
    const [excludedNodePath, includedNodePath] = sampleDispatchValue(
      TEST_DISPATCH_GENERATOR.distinctNodePaths(),
    );
    const excludedTestPath = sampleDispatchValue(
      TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, excludedNodePath),
    );
    const includedTestPath = sampleDispatchValue(
      TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, includedNodePath),
    );
    const runner = createRecordingCommandRunner({ present: true, exitCode: 0 });

    await withInMemoryTestingProduct(async (product) => {
      await product.writeTestFile(excludedTestPath);
      await product.writeTestFile(includedTestPath);
      await product.writeTestingConfig({
        exclude: [`${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${excludedNodePath}`],
      });

      await runTestsCommand(
        { requireExecution: true, productDir: product.productDir, passing: true },
        product.commandDeps(runner),
      );

      const invokedArgs = runner.calls.flatMap((call) => call.args);
      expect(runner.calls).toHaveLength(1);
      expect(invokedArgs).toContain(oracleTypescriptExcludeFlag(excludedNodePath));
      expect(invokedArgs).toContain(includedTestPath);
      expect(invokedArgs).not.toContain(excludedTestPath);
    });
  });

  it("does not invoke vitest through spx test when TypeScript is absent", async () => {
    const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
    const testPath = sampleDispatchValue(
      TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodePath),
    );
    const runner = createRecordingCommandRunner({
      present: false,
      exitCode: sampleTypescriptRunnerValue(
        TYPESCRIPT_RUNNER_TEST_GENERATOR.exitCode(),
      ),
    });

    await withInMemoryTestingProduct(async (product) => {
      await product.writeTestFile(testPath);

      const result = await runTestsCommand(
        { requireExecution: true, productDir: product.productDir, passing: false },
        product.commandDeps(runner),
      );

      expect(result.dispatch.reports).toHaveLength(0);
      expect(runner.calls).toHaveLength(0);
    });
  });

  it("forwards explicit target test operands to vitest and propagates passing and failing exit codes", async () => {
    const [passingPath, failingPath] = twoDistinctTestPaths();

    await withInMemoryTestingProduct(async (product) => {
      await product.writeTestFile(passingPath);
      await product.writeTestFile(failingPath);

      const passingRunner = createRecordingCommandRunner({ present: true, exitCode: SIMULATED_EXIT_CODE.SUCCESS });
      const passingResult = await runTestsCommand(
        {
          requireExecution: true,
          productDir: product.productDir,
          passing: false,
          targets: { operands: [passingPath], recursive: false },
        },
        product.commandDeps(passingRunner),
      );

      expect(passingResult.dispatch.exitCode).toBe(SIMULATED_EXIT_CODE.SUCCESS);
      expect(passingRunner.calls.flatMap((call) => call.args)).toContain(passingPath);

      const failingRunner = createRecordingCommandRunner({ present: true, exitCode: SIMULATED_EXIT_CODE.FAILURE });
      const failingResult = await runTestsCommand(
        {
          requireExecution: true,
          productDir: product.productDir,
          passing: false,
          targets: { operands: [failingPath], recursive: false },
        },
        product.commandDeps(failingRunner),
      );

      expect(failingResult.dispatch.exitCode).not.toBe(SIMULATED_EXIT_CODE.SUCCESS);
      expect(failingRunner.calls.flatMap((call) => call.args)).toContain(failingPath);
    });
  });

  it("propagates the command runner exit code when vitest is invoked", async () => {
    await assertProperty(
      fc.tuple(
        TYPESCRIPT_RUNNER_TEST_GENERATOR.exitCode(),
        TEST_DISPATCH_GENERATOR.nodeWithOwnFile(typescriptTestingLanguage),
      ),
      async ([exitCode, { file: testPath }]) => {
        await withInMemoryTestingProduct(async (product) => {
          const runner = createRecordingCommandRunner({ present: true, exitCode });
          await product.writeTestFile(testPath);

          const result = await runTestsCommand(
            { requireExecution: true, productDir: product.productDir, passing: false },
            product.commandDeps(runner),
          );

          expect(result.dispatch.exitCode).toBe(exitCode);
          expect(runner.calls).toHaveLength(1);
        });
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});
