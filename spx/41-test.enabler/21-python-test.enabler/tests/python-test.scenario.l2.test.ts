import assert from "node:assert";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { pythonTestingLanguage } from "@/test/languages/python";
import { TEST_PATH_VERDICT } from "@/test/run-state";
import { PYTHON_MARKER } from "@/validation/discovery/language-finder";
import { withTestingTempProductDir } from "@testing/harnesses/testing/harness";
import {
  productRootedPytestCommandRunner,
  PYTEST_EXIT_CODE,
  PYTEST_FIXTURE,
  PYTEST_INI_PLACEMENT,
  runRealPytestOverSuites,
  withTempPytestProduct,
} from "@testing/harnesses/testing/python-runner";

describe("python test runner drives real pytest", () => {
  it("invokes pytest against a passing product and exits zero", async () => {
    await withTempPytestProduct(PYTEST_FIXTURE.PASSING, async ({ productDir, suitePath }) => {
      const result = await pythonTestingLanguage.runTests(
        { productDir, testPaths: [suitePath], excludedNodePaths: [] },
        productRootedPytestCommandRunner(productDir),
      );

      expect(result.invoked).toBe(true);
      assert(result.invoked);
      expect(result.exitCode).toBe(PYTEST_EXIT_CODE.OK);
    });
  });

  it("invokes pytest against a product with a missing import and exits non-zero", async () => {
    await withTempPytestProduct(PYTEST_FIXTURE.FAILING, async ({ productDir, suitePath }) => {
      const result = await pythonTestingLanguage.runTests(
        { productDir, testPaths: [suitePath], excludedNodePaths: [] },
        productRootedPytestCommandRunner(productDir),
      );

      expect(result.invoked).toBe(true);
      assert(result.invoked);
      expect(result.exitCode).not.toBe(PYTEST_EXIT_CODE.OK);
      expect(result.exitCode).not.toBe(PYTEST_EXIT_CODE.NO_TESTS_COLLECTED);
      expect(result.pathVerdicts).toEqual([{ testPath: suitePath, verdict: TEST_PATH_VERDICT.FAILED }]);
    });
  });

  it("reports failed for the failing path and passed for the passing path of one real pytest run", async () => {
    const { suitePaths, result } = await runRealPytestOverSuites([
      PYTEST_FIXTURE.FAILING_ASSERTION,
      PYTEST_FIXTURE.PASSING,
    ]);
    const [failingPath, passingPath] = suitePaths;

    expect(result.invoked).toBe(true);
    assert(result.invoked);
    expect(result.pathVerdicts).toEqual([
      { testPath: failingPath, verdict: TEST_PATH_VERDICT.FAILED },
      { testPath: passingPath, verdict: TEST_PATH_VERDICT.PASSED },
    ]);
  });

  it("reports failed and passed from the JUnit report when an ini-file sits nearer to the test files than the product root", async () => {
    const { suitePaths, result } = await runRealPytestOverSuites(
      [PYTEST_FIXTURE.FAILING_ASSERTION, PYTEST_FIXTURE.PASSING],
      PYTEST_INI_PLACEMENT.BESIDE_SUITES,
    );
    const [failingPath, passingPath] = suitePaths;

    expect(result.invoked).toBe(true);
    assert(result.invoked);
    expect(result.pathVerdicts).toEqual([
      { testPath: failingPath, verdict: TEST_PATH_VERDICT.FAILED },
      { testPath: passingPath, verdict: TEST_PATH_VERDICT.PASSED },
    ]);
  });

  it("falls back to marker-based Python detection on disk without an override", async () => {
    await withTestingTempProductDir(async (productDir) => {
      expect(pythonTestingLanguage.detect(productDir)).toBe(false);
      await writeFile(join(productDir, PYTHON_MARKER), "");
      expect(pythonTestingLanguage.detect(productDir)).toBe(true);
    });
  });
});
