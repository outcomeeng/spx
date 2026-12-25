import { join } from "node:path";

import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { pythonTestingLanguage } from "@/test/languages/python";
import { TEST_PATH_VERDICT } from "@/test/run-state";
import { detectPython, PYTHON_MARKER } from "@/validation/discovery/language-finder";
import { CONFIG_TEST_GENERATOR } from "@testing/generators/config/descriptors";
import { PYTHON_RUNNER_TEST_GENERATOR, samplePythonRunnerValue } from "@testing/generators/testing/python-runner";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import {
  createRecordingCommandRunner,
  runWithReportedNames,
  runWithReportedStatuses,
} from "@testing/harnesses/testing/python-recording-runner";
import {
  runNeighbourReportScenario,
  runReportedEntriesScenario,
  SIMULATED_EXIT_CODE,
} from "@testing/harnesses/testing/simulated-report";

describe("python test runner derives path verdicts from the report, never the exit code", () => {
  it("reports a path passed when the report passes it though the process exits non-zero", async () => {
    await assertProperty(
      PYTHON_RUNNER_TEST_GENERATOR.nonZeroExitWithTestPath(),
      async ({ exitCode, testPath: passingPath }) => {
        const invocation = await runReportedEntriesScenario(runWithReportedStatuses, {
          exitCode,
          testPaths: [passingPath],
          reportedEntries: [[passingPath, TEST_PATH_VERDICT.PASSED]],
        });

        expect(invocation).toMatchObject({
          pathVerdicts: [{ testPath: passingPath, verdict: TEST_PATH_VERDICT.PASSED }],
        });
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("reports a path failed when the report fails it though the process exits zero", async () => {
    const [failingPath] = samplePythonRunnerValue(PYTHON_RUNNER_TEST_GENERATOR.distinctTestPathPair());

    const invocation = await runReportedEntriesScenario(runWithReportedStatuses, {
      exitCode: SIMULATED_EXIT_CODE.SUCCESS,
      testPaths: [failingPath],
      reportedEntries: [[failingPath, TEST_PATH_VERDICT.FAILED]],
    });

    expect(invocation).toMatchObject({
      pathVerdicts: [{ testPath: failingPath, verdict: TEST_PATH_VERDICT.FAILED }],
    });
  });
});

describe("python test runner takes a path verdict only from the report testcases of that path's module", () => {
  it("reports not-run for a supplied path whose only matching testcases belong to a module that ends with its module", async () => {
    await assertProperty(
      PYTHON_RUNNER_TEST_GENERATOR.neighbourReport(),
      async ({ testPath, neighbourPath, neighbourVerdict }) => {
        const invocation = await runNeighbourReportScenario(runWithReportedNames, {
          testPath,
          neighbourPath,
          neighbourVerdict,
        });

        expect(invocation).toMatchObject({
          pathVerdicts: [{ testPath, verdict: TEST_PATH_VERDICT.NOT_RUN }],
        });
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("reports the verdict of the supplied path's own module when a module that ends with it is reported first", async () => {
    await assertProperty(
      PYTHON_RUNNER_TEST_GENERATOR.neighbourReport(),
      async ({ testPath, neighbourPath, exactVerdict, neighbourVerdict }) => {
        const invocation = await runNeighbourReportScenario(runWithReportedNames, {
          testPath,
          neighbourPath,
          neighbourVerdict,
          exactVerdict,
        });

        expect(invocation).toMatchObject({
          pathVerdicts: [{ testPath, verdict: exactVerdict }],
        });
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});

describe("python test runner gating on Python presence", () => {
  it("ALWAYS: invokes pytest exactly when Python is present", async () => {
    await assertProperty(
      fc.tuple(PYTHON_RUNNER_TEST_GENERATOR.invocationGateScenario(), CONFIG_TEST_GENERATOR.productDir()),
      async ([{ present, exitCode }, productDir]) => {
        const runner = createRecordingCommandRunner({ present, exitCode });
        const result = await pythonTestingLanguage.runTests(
          { productDir, testPaths: [], excludedNodePaths: [] },
          runner,
        );

        expect(result.invoked).toBe(present);
        expect(runner.calls).toHaveLength(present ? 1 : 0);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("ALWAYS: detect reflects the injected Python presence predicate", () => {
    assertProperty(
      fc.tuple(PYTHON_RUNNER_TEST_GENERATOR.present(), CONFIG_TEST_GENERATOR.productDir()),
      ([present, productDir]) => {
        expect(pythonTestingLanguage.detect(productDir, { isLanguagePresent: () => present })).toBe(present);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("ALWAYS: detects Python presence from the pyproject.toml marker in memory", () => {
    assertProperty(
      CONFIG_TEST_GENERATOR.productDir(),
      (productDir) => {
        const markerPath = join(productDir, PYTHON_MARKER);
        const existingPaths = new Set<string>();
        const deps = { existsSync: (filePath: string) => existingPaths.has(filePath) };

        expect(detectPython(productDir, deps).present).toBe(false);
        existingPaths.add(markerPath);
        expect(detectPython(productDir, deps).present).toBe(true);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
