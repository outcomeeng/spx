import { execa } from "execa";
import assert from "node:assert";
import { copyFile, mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { PYTHON_PRODUCT_INPUT_PATH, PYTHON_TEST_FILE_EXTENSION, pythonTestingLanguage } from "@/test/languages/python";
import type { TestRunCommandResult, TestRunnerDependencies } from "@/test/languages/types";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const PYTEST_FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures", "pytest");
const TEMP_PRODUCT_PREFIX = "spx-pytest-";
const COPIED_SUITE_DIR = ".spx-pytest-cases";
// Copied under a pytest-ignored directory so the l2 test proves explicit test-path forwarding.
const COPIED_SUITE_BASENAME_PREFIX = "test_suite_";
const UV_CACHE_DIR_NAME = ".uv-cache";

export const PYTEST_EXIT_CODE = {
  OK: 0,
  NO_TESTS_COLLECTED: 5,
} as const;

// Committed inert fixture suites copied into a temporary product for the real pytest run.
export const PYTEST_FIXTURE = {
  PASSING: "passing.test_suite.py.fixture",
  FAILING: "failing.test_suite.py.fixture",
  FAILING_ASSERTION: "asserting.test_suite.py.fixture",
} as const;

export type PytestFixture = (typeof PYTEST_FIXTURE)[keyof typeof PYTEST_FIXTURE];

// A real command runner that runs `uv` from the temporary product so pytest collects
// from that working directory. The environment must provide pytest before this
// runner executes; the harness does not provision runner dependencies.
export function productRootedPytestCommandRunner(productDir: string): TestRunnerDependencies {
  return {
    isLanguagePresent: () => true,
    runCommand: async (command, args): Promise<TestRunCommandResult> => {
      const result = await execa(command, [...args], {
        cwd: productDir,
        env: { UV_CACHE_DIR: join(productDir, UV_CACHE_DIR_NAME) },
        reject: false,
      });
      return { exitCode: result.exitCode ?? PYTEST_EXIT_CODE.OK };
    },
  };
}

// A temporary pytest product: the temp root and the absolute path of the copied suite the
// runner is asked to execute.
export interface TempPytestProduct {
  readonly productDir: string;
  readonly suitePath: string;
}

// A temporary pytest product holding several suites: the temp root and the absolute path of each
// copied suite, in the order of the fixtures supplied.
export interface TempPytestSuites {
  readonly productDir: string;
  readonly suitePaths: readonly string[];
}

/**
 * Stages committed fixture suites and a `pytest.ini` inside an existing directory so a level-2
 * test file can provision one shared workspace in `beforeAll` and dispose it in `afterAll`.
 */
export async function stagePytestProductSuites(
  productDir: string,
  fixtures: readonly PytestFixture[],
  iniPlacement: PytestIniPlacement = PYTEST_INI_PLACEMENT.PRODUCT_ROOT,
): Promise<readonly string[]> {
  const suiteDir = join(productDir, COPIED_SUITE_DIR);
  await mkdir(suiteDir, { recursive: true });
  const iniDir = iniPlacement === PYTEST_INI_PLACEMENT.PRODUCT_ROOT ? productDir : suiteDir;
  await writeFile(join(iniDir, PYTHON_PRODUCT_INPUT_PATH.PYTEST_INI), "");
  const suitePaths: string[] = [];
  for (const [index, fixture] of fixtures.entries()) {
    const suitePath = join(suiteDir, `${COPIED_SUITE_BASENAME_PREFIX}${index}${PYTHON_TEST_FILE_EXTENSION}`);
    await copyFile(join(PYTEST_FIXTURE_DIR, fixture), suitePath);
    suitePaths.push(suitePath);
  }
  return suitePaths;
}

// Copies committed fixture suites into one temporary product outside the repository so pytest resolves
// no inherited configuration, each under a distinct file name so one pytest invocation covers them all.
export function withTempPytestSuites(
  fixtures: readonly PytestFixture[],
  callback: (product: TempPytestSuites) => Promise<void>,
): Promise<void> {
  return withTempDir(TEMP_PRODUCT_PREFIX, async (productDir) => {
    const suitePaths = await stagePytestProductSuites(productDir, fixtures, PYTEST_INI_PLACEMENT.PRODUCT_ROOT);
    await callback({ productDir, suitePaths });
  });
}

// Copies committed fixture suites into a temporary product whose root holds no pytest ini-file while
// an ini-file sits in the directory beside the suites, the nearer position that moves pytest's rootdir
// below the product directory unless the invocation pins it.
export function withTempPytestSuitesUnderNearerIni(
  fixtures: readonly PytestFixture[],
  callback: (product: TempPytestSuites) => Promise<void>,
): Promise<void> {
  return withTempDir(TEMP_PRODUCT_PREFIX, async (productDir) => {
    const suitePaths = await stagePytestProductSuites(productDir, fixtures, PYTEST_INI_PLACEMENT.BESIDE_SUITES);
    await callback({ productDir, suitePaths });
  });
}

// Copies a committed fixture suite into a temporary product outside the repository so pytest resolves
// no inherited configuration, and hands back the suite path for the runner to execute.
export function withTempPytestProduct(
  fixture: PytestFixture,
  callback: (product: TempPytestProduct) => Promise<void>,
): Promise<void> {
  return withTempPytestSuites([fixture], async ({ productDir, suitePaths }) => {
    const [suitePath] = suitePaths;
    await callback({ productDir, suitePath });
  });
}

/** Where the pytest ini-file sits relative to the copied suites of a real pytest run. */
export const PYTEST_INI_PLACEMENT = {
  /** At the product root, anchoring pytest's rootdir there. */
  PRODUCT_ROOT: "pytest-ini-at-product-root",
  /** Beside the suites, nearer to them than the product root. */
  BESIDE_SUITES: "pytest-ini-beside-suites",
} as const;

export type PytestIniPlacement = (typeof PYTEST_INI_PLACEMENT)[keyof typeof PYTEST_INI_PLACEMENT];

export interface RealPytestRun {
  /** The absolute path of each copied suite, in the order of the fixtures supplied. */
  readonly suitePaths: readonly string[];
  /** What the Python testing language returned for the run over every suite in one pytest invocation. */
  readonly result: Awaited<ReturnType<typeof pythonTestingLanguage.runTests>>;
}

/**
 * A real pytest run over the supplied committed fixture suites with the product-rooted runner,
 * in one invocation over every suite; the linked test owns every predicate over the outcome.
 */
export async function runRealPytestOverSuites(
  fixtures: readonly PytestFixture[],
  iniPlacement: PytestIniPlacement = PYTEST_INI_PLACEMENT.PRODUCT_ROOT,
): Promise<RealPytestRun> {
  const withSuites = iniPlacement === PYTEST_INI_PLACEMENT.PRODUCT_ROOT
    ? withTempPytestSuites
    : withTempPytestSuitesUnderNearerIni;
  let run: RealPytestRun | undefined;

  await withSuites(fixtures, async ({ productDir, suitePaths }) => {
    const result = await pythonTestingLanguage.runTests(
      { productDir, testPaths: suitePaths, excludedNodePaths: [] },
      productRootedPytestCommandRunner(productDir),
    );
    run = { suitePaths, result };
  });

  assert(run !== undefined);
  return run;
}

export interface TempPytestProductObservation {
  /** The product directory the callback received. */
  readonly productDir: string;
  /** The suite path the callback received. */
  readonly suitePath: string;
  /** Whether the suite path existed while the callback ran. */
  readonly suiteExistedDuringCallback: boolean;
  /** Whether the product directory still exists once the callback has settled. */
  readonly productExistsAfterCallback: boolean;
  /** Whether the suite path still exists once the callback has settled. */
  readonly suiteExistsAfterCallback: boolean;
}

// Runs a callback through `withTempPytestProduct` and reports what the product looked like
// during the callback and whether it survived it; the linked test owns every predicate.
export async function observeTempPytestProductLifecycle(
  fixture: PytestFixture,
): Promise<TempPytestProductObservation> {
  let productDir = "";
  let suitePath = "";
  let suiteExistedDuringCallback = false;

  await withTempPytestProduct(fixture, async (product) => {
    productDir = product.productDir;
    suitePath = product.suitePath;
    suiteExistedDuringCallback = await pathExists(product.suitePath);
  });

  return {
    productDir,
    suitePath,
    suiteExistedDuringCallback,
    productExistsAfterCallback: await pathExists(productDir),
    suiteExistsAfterCallback: await pathExists(suitePath),
  };
}

export interface TempPytestProductFailureObservation {
  /** Whether the product directory existed when the callback threw. */
  readonly existedDuringCallback: boolean;
  /** Whether the product directory still exists once the failed callback has settled. */
  readonly existsAfterCallback: boolean;
  /** What `withTempPytestProduct` rejected with. */
  readonly rejection: unknown;
}

// Runs a throwing callback through `withTempPytestProduct` and reports the product's existence
// around the throw and the rejection the caller observes.
export async function observeTempPytestProductAfterThrow(
  fixture: PytestFixture,
  failure: Error,
): Promise<TempPytestProductFailureObservation> {
  let productDir = "";
  let existedDuringCallback = false;
  let rejection: unknown;

  try {
    await withTempPytestProduct(fixture, async (product) => {
      productDir = product.productDir;
      existedDuringCallback = await pathExists(product.productDir);
      throw failure;
    });
  } catch (error: unknown) {
    rejection = error;
  }

  return { existedDuringCallback, existsAfterCallback: await pathExists(productDir), rejection };
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
