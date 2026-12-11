import assert from "node:assert";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pythonTestingLanguage } from "@/test/languages/python";
import { TEST_PATH_VERDICT } from "@/test/run-state";
import { PYTHON_MARKER } from "@/validation/discovery/language-finder";
import {
  productRootedPytestCommandRunner,
  PYTEST_EXIT_CODE,
  PYTEST_FIXTURE,
  PYTEST_INI_PLACEMENT,
  stagePytestProductSuites,
} from "@testing/harnesses/testing/python-runner";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("python test runner drives real pytest", () => {
  let workspaceRoot: string | undefined;
  let rootIniProductDir = "";
  let rootPassingSuite = "";
  let rootFailingImportSuite = "";
  let rootFailingAssertionSuite = "";
  let nearerIniProductDir = "";
  let nearerFailingAssertionSuite = "";
  let nearerPassingSuite = "";
  let detectProductDir = "";

  beforeAll(async () => {
    const root = await createTempDir("spx-pytest-l2-");
    try {
      rootIniProductDir = join(root, "root-ini");
      nearerIniProductDir = join(root, "nearer-ini");
      detectProductDir = join(root, "detect");
      await Promise.all([
        mkdir(rootIniProductDir, { recursive: true }),
        mkdir(nearerIniProductDir, { recursive: true }),
        mkdir(detectProductDir, { recursive: true }),
      ]);
      const [passing, failingImport, failingAssertion] = await stagePytestProductSuites(
        rootIniProductDir,
        [PYTEST_FIXTURE.PASSING, PYTEST_FIXTURE.FAILING, PYTEST_FIXTURE.FAILING_ASSERTION],
        PYTEST_INI_PLACEMENT.PRODUCT_ROOT,
      );
      const [nearerFailing, nearerPassing] = await stagePytestProductSuites(
        nearerIniProductDir,
        [PYTEST_FIXTURE.FAILING_ASSERTION, PYTEST_FIXTURE.PASSING],
        PYTEST_INI_PLACEMENT.BESIDE_SUITES,
      );
      rootPassingSuite = passing;
      rootFailingImportSuite = failingImport;
      rootFailingAssertionSuite = failingAssertion;
      nearerFailingAssertionSuite = nearerFailing;
      nearerPassingSuite = nearerPassing;
      workspaceRoot = root;
    } catch (error) {
      await removeTempDir(root).catch(() => {});
      throw error;
    }
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    if (workspaceRoot !== undefined) await removeTempDir(workspaceRoot).catch(() => {});
  });

  it("invokes pytest against a passing product and exits zero", async () => {
    const result = await pythonTestingLanguage.runTests(
      { productDir: rootIniProductDir, testPaths: [rootPassingSuite], excludedNodePaths: [] },
      productRootedPytestCommandRunner(rootIniProductDir),
    );

    expect(result.invoked).toBe(true);
    assert(result.invoked);
    expect(result.exitCode).toBe(PYTEST_EXIT_CODE.OK);
  });

  it("invokes pytest against a product with a missing import and exits non-zero", async () => {
    const result = await pythonTestingLanguage.runTests(
      { productDir: rootIniProductDir, testPaths: [rootFailingImportSuite], excludedNodePaths: [] },
      productRootedPytestCommandRunner(rootIniProductDir),
    );

    expect(result.invoked).toBe(true);
    assert(result.invoked);
    expect(result.exitCode).not.toBe(PYTEST_EXIT_CODE.OK);
    expect(result.exitCode).not.toBe(PYTEST_EXIT_CODE.NO_TESTS_COLLECTED);
    expect(result.pathVerdicts).toEqual([{ testPath: rootFailingImportSuite, verdict: TEST_PATH_VERDICT.FAILED }]);
  });

  it("reports failed for the failing path and passed for the passing path of one real pytest run", async () => {
    const result = await pythonTestingLanguage.runTests(
      {
        productDir: rootIniProductDir,
        testPaths: [rootFailingAssertionSuite, rootPassingSuite],
        excludedNodePaths: [],
      },
      productRootedPytestCommandRunner(rootIniProductDir),
    );

    expect(result.invoked).toBe(true);
    assert(result.invoked);
    expect(result.pathVerdicts).toEqual([
      { testPath: rootFailingAssertionSuite, verdict: TEST_PATH_VERDICT.FAILED },
      { testPath: rootPassingSuite, verdict: TEST_PATH_VERDICT.PASSED },
    ]);
  });

  it("reports failed and passed from the JUnit report when an ini-file sits nearer to the test files than the product root", async () => {
    const result = await pythonTestingLanguage.runTests(
      {
        productDir: nearerIniProductDir,
        testPaths: [nearerFailingAssertionSuite, nearerPassingSuite],
        excludedNodePaths: [],
      },
      productRootedPytestCommandRunner(nearerIniProductDir),
    );

    expect(result.invoked).toBe(true);
    assert(result.invoked);
    expect(result.pathVerdicts).toEqual([
      { testPath: nearerFailingAssertionSuite, verdict: TEST_PATH_VERDICT.FAILED },
      { testPath: nearerPassingSuite, verdict: TEST_PATH_VERDICT.PASSED },
    ]);
  });

  it("falls back to marker-based Python detection on disk without an override", async () => {
    expect(pythonTestingLanguage.detect(detectProductDir)).toBe(false);
    await writeFile(join(detectProductDir, PYTHON_MARKER), "");
    expect(pythonTestingLanguage.detect(detectProductDir)).toBe(true);
  });
});
