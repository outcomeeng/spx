import * as fc from "fast-check";
import assert from "node:assert";
import { describe, expect, it } from "vitest";

import { pythonTestingLanguage } from "@/test/languages/python";
import {
  JUNIT_REPORT_FLAG_PREFIX,
  PYTEST_INVOKE_ARGS,
  PYTHON_PYTEST_IGNORE_FLAG_PREFIX,
  PYTHON_PYTEST_IGNORE_FLAG_SUFFIX,
  ROOTDIR_FLAG_PREFIX,
  UV_COMMAND,
} from "@/test/languages/python-pytest-contract";
import { TEST_PATH_VERDICT } from "@/test/run-state";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { PYTHON_RUNNER_TEST_GENERATOR, samplePythonRunnerValue } from "@testing/generators/testing/python-runner";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";
import {
  createRecordingCommandRunner,
  runWithReportedStatuses,
  runWithSimulatedReport,
} from "@testing/harnesses/testing/python-recording-runner";
import {
  runReportedEntriesScenario,
  SIMULATED_EXIT_CODE,
  SIMULATED_REPORT,
} from "@testing/harnesses/testing/simulated-report";

describe("python test runner reports a verdict per test path from pytest's JUnit XML report", () => {
  it("reports failed for the failing path and passed for the passing path of one invocation", async () => {
    const [failingPath, passingPath] = samplePythonRunnerValue(PYTHON_RUNNER_TEST_GENERATOR.distinctTestPathPair());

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

  it("reports not-run for a supplied path the report omits", async () => {
    const [reportedPath, omittedPath] = samplePythonRunnerValue(PYTHON_RUNNER_TEST_GENERATOR.distinctTestPathPair());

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

  it.each([SIMULATED_REPORT.MISSING, SIMULATED_REPORT.MALFORMED])(
    "reports no pytest path verdicts and a non-zero exit code when the JUnit XML report is %s",
    async (report) => {
      const testPaths = samplePythonRunnerValue(PYTHON_RUNNER_TEST_GENERATOR.distinctTestPathPair());

      const invocation = await runWithSimulatedReport({ exitCode: SIMULATED_EXIT_CODE.SUCCESS, report }, testPaths);

      expect(invocation.invoked).toBe(true);
      if (!invocation.invoked) return;
      expect(invocation.exitCode).not.toBe(SIMULATED_EXIT_CODE.SUCCESS);
      expect(invocation.pathVerdicts).toBeUndefined();
    },
  );
});

describe("python test runner invocation", () => {
  it("invokes pytest with an ignore flag for each excluded node", async () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const testPaths = samplePythonRunnerValue(PYTHON_RUNNER_TEST_GENERATOR.nonEmptyTestPaths());
    const excludedNodePaths = samplePythonRunnerValue(PYTHON_RUNNER_TEST_GENERATOR.nodePaths());
    const exitCode = samplePythonRunnerValue(PYTHON_RUNNER_TEST_GENERATOR.exitCode());
    const runner = createRecordingCommandRunner({ present: true, exitCode });

    const result = await pythonTestingLanguage.runTests({ productDir, testPaths, excludedNodePaths }, runner);

    expect(result.invoked).toBe(true);
    expect(runner.calls).toHaveLength(1);
    expect(runner.calls[0]?.command).toBe(UV_COMMAND);
    const invokedArgs = runner.calls[0]?.args ?? [];
    expect(invokedArgs.slice(0, PYTEST_INVOKE_ARGS.length)).toEqual([...PYTEST_INVOKE_ARGS]);
    expect(invokedArgs).toContain(`${ROOTDIR_FLAG_PREFIX}${productDir}`);
    expect(invokedArgs.some((arg) => arg.startsWith(JUNIT_REPORT_FLAG_PREFIX))).toBe(true);
    for (const testPath of testPaths) expect(invokedArgs).toContain(testPath);
    for (const nodePath of excludedNodePaths) {
      expect(invokedArgs).toContain(
        `${PYTHON_PYTEST_IGNORE_FLAG_PREFIX}${nodePath}${PYTHON_PYTEST_IGNORE_FLAG_SUFFIX}`,
      );
    }
  });

  it("does not invoke pytest when Python is absent", async () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const testPaths = samplePythonRunnerValue(PYTHON_RUNNER_TEST_GENERATOR.testPaths());
    const exitCode = samplePythonRunnerValue(PYTHON_RUNNER_TEST_GENERATOR.exitCode());
    const runner = createRecordingCommandRunner({ present: false, exitCode });

    const result = await pythonTestingLanguage.runTests({ productDir, testPaths, excludedNodePaths: [] }, runner);

    expect(result.invoked).toBe(false);
    expect(runner.calls).toHaveLength(0);
  });

  it("propagates the command runner exit code when pytest is invoked", async () => {
    await assertProperty(
      fc.tuple(PYTHON_RUNNER_TEST_GENERATOR.exitCode(), CONFIG_TEST_GENERATOR.productDir()),
      async ([exitCode, productDir]) => {
        const runner = createRecordingCommandRunner({ present: true, exitCode });
        const result = await pythonTestingLanguage.runTests(
          { productDir, testPaths: [], excludedNodePaths: [] },
          runner,
        );

        expect(result.invoked).toBe(true);
        assert(result.invoked);
        expect(result.exitCode).toBe(exitCode);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
