import assert from "node:assert";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pythonTestingLanguage } from "@/test/languages/python";
import { TEST_PATH_VERDICT } from "@/test/run-state";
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
  let nearerIniProductDir = "";
  let nearerFailingAssertionSuite = "";
  let nearerPassingSuite = "";

  beforeAll(async () => {
    const root = await createTempDir("spx-pytest-l2-");
    try {
      rootIniProductDir = join(root, "root-ini");
      nearerIniProductDir = join(root, "nearer-ini");
      await Promise.all([
        mkdir(rootIniProductDir, { recursive: true }),
        mkdir(nearerIniProductDir, { recursive: true }),
      ]);
      const [passing, failingImport] = await stagePytestProductSuites(
        rootIniProductDir,
        [PYTEST_FIXTURE.PASSING, PYTEST_FIXTURE.FAILING],
        PYTEST_INI_PLACEMENT.PRODUCT_ROOT,
      );
      const [nearerFailing, nearerPassing] = await stagePytestProductSuites(
        nearerIniProductDir,
        [PYTEST_FIXTURE.FAILING_ASSERTION, PYTEST_FIXTURE.PASSING],
        PYTEST_INI_PLACEMENT.BESIDE_SUITES,
      );
      rootPassingSuite = passing;
      rootFailingImportSuite = failingImport;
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

  it("exits zero for passing tests and exits non-zero with a failed verdict when a test imports a missing module under a root ini file", async () => {
    const passingResult = await pythonTestingLanguage.runTests(
      { productDir: rootIniProductDir, testPaths: [rootPassingSuite], excludedNodePaths: [] },
      productRootedPytestCommandRunner(rootIniProductDir),
    );

    expect(passingResult.invoked).toBe(true);
    assert(passingResult.invoked);
    expect(passingResult.exitCode).toBe(PYTEST_EXIT_CODE.OK);
    expect(passingResult.pathVerdicts).toEqual([{ testPath: rootPassingSuite, verdict: TEST_PATH_VERDICT.PASSED }]);

    const failingImportResult = await pythonTestingLanguage.runTests(
      {
        productDir: rootIniProductDir,
        testPaths: [rootFailingImportSuite],
        excludedNodePaths: [],
      },
      productRootedPytestCommandRunner(rootIniProductDir),
    );

    expect(failingImportResult.invoked).toBe(true);
    assert(failingImportResult.invoked);
    expect(failingImportResult.exitCode).not.toBe(PYTEST_EXIT_CODE.OK);
    expect(failingImportResult.exitCode).not.toBe(PYTEST_EXIT_CODE.NO_TESTS_COLLECTED);
    expect(failingImportResult.pathVerdicts).toEqual([
      { testPath: rootFailingImportSuite, verdict: TEST_PATH_VERDICT.FAILED },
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
    expect(result.exitCode).not.toBe(PYTEST_EXIT_CODE.OK);
    expect(result.pathVerdicts).toEqual([
      { testPath: nearerFailingAssertionSuite, verdict: TEST_PATH_VERDICT.FAILED },
      { testPath: nearerPassingSuite, verdict: TEST_PATH_VERDICT.PASSED },
    ]);
  });
});
