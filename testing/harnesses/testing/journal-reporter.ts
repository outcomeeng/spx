/**
 * Real-Vitest journal-reporter boundary harness for level-2 tests.
 *
 * @module testing/harnesses/testing/journal-reporter
 */

import { copyFile, mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CONFIG_PROCESS_CWD } from "@/lib/config/cwd";
import {
  createVitestRunStarter,
  type JournalRunOutcome,
  LOCKFILE_NAMES,
  productVitestNodeApiLoader,
  runTestsStreaming,
} from "@/test/languages/journal-reporter";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  createRecordingEvidenceSink,
  type RecordingEvidenceSink,
} from "@testing/harnesses/testing/journal-reporter-memory";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";

export {
  createRecordingEvidenceSink,
  type RecordingEvidenceSink,
} from "@testing/harnesses/testing/journal-reporter-memory";

const PACKAGE_DEPENDENCIES_DIRECTORY = "node_modules";
const VITEST_FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures", "vitest");
const MIXED_FIXTURE = "mixed.test.ts.fixture";
const MIXED_READING_FIXTURE = "mixed-reads-data.test.ts.fixture";
const MIXED_SUITE_NAME = "suite.test.ts";
const TEMP_PRODUCT_PREFIX = "spx-journal-reporter-";
const READING_FIXTURE = "reads-data.test.ts.fixture";
const READING_DATA_FILE_NAME = "data.txt";
const READING_DATA_FILE_ENV = "READ_RECORDER_DATA_FILE";
const MIXED_PRODUCT_SUBDIR = "journal-mixed";
const MULTI_PROJECT_PRODUCT_SUBDIR = "journal-multi-project";
const MULTI_PROJECT_L1_TEST_PATH = "spx/10-l1.enabler/tests/reads.l1.test.ts";
const MULTI_PROJECT_L2_TEST_PATH = "spx/20-l2.enabler/tests/reads.l2.test.ts";
const MULTI_PROJECT_VITEST_CONFIG = `import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    projects: [
      {
        extends: true,
        test: {
          name: "l1",
          include: ["spx/**/*.l1.test.ts"],
          sequence: { groupOrder: 0 },
          pool: "threads",
          maxWorkers: 2,
        },
      },
      {
        extends: true,
        test: {
          name: "l2",
          include: ["spx/**/*.l2.test.ts"],
          sequence: { groupOrder: 1 },
          pool: "forks",
          maxWorkers: 1,
        },
      },
    ],
  },
});
`;

export async function linkProductRunnerToolchain(productDir: string): Promise<void> {
  await symlink(
    resolve(CONFIG_PROCESS_CWD.read(), PACKAGE_DEPENDENCIES_DIRECTORY),
    join(productDir, PACKAGE_DEPENDENCIES_DIRECTORY),
    "dir",
  );
}

export async function stageMixedVitestProduct(productDir: string): Promise<string> {
  await linkProductRunnerToolchain(productDir);
  await copyFile(join(VITEST_FIXTURE_DIR, MIXED_FIXTURE), join(productDir, MIXED_SUITE_NAME));
  return MIXED_SUITE_NAME;
}

/** One shared temporary workspace holding both real programmatic Vitest products for level-2 scenarios. */
export interface SharedJournalReporterWorkspace {
  readonly mixedProductDir: string;
  readonly mixedTestFileName: string;
  readonly mixedLockfileName: string;
  readonly mixedDataFileName: string;
  readonly mixedDataFilePath: string;
  readonly multiProjectProductDir: string;
  readonly multiProjectL1TestPath: string;
  readonly multiProjectL2TestPath: string;
  readonly multiProjectDataFileName: string;
  readonly multiProjectDataFilePath: string;
  readonly cleanup: () => Promise<void>;
}

/**
 * Provisions one shared real-Vitest journal-reporter workspace for a level-2 test file's `beforeAll`/`afterAll`
 * lifecycle, removing the temp root on setup failure or when `cleanup()` runs.
 */
export async function createSharedJournalReporterWorkspace(): Promise<SharedJournalReporterWorkspace> {
  const workspaceDir = await createTempDir(TEMP_PRODUCT_PREFIX);
  try {
    const mixedProductDir = join(workspaceDir, MIXED_PRODUCT_SUBDIR);
    const multiProjectProductDir = join(workspaceDir, MULTI_PROJECT_PRODUCT_SUBDIR);
    await Promise.all([
      mkdir(mixedProductDir, { recursive: true }),
      mkdir(multiProjectProductDir, { recursive: true }),
    ]);

    await linkProductRunnerToolchain(mixedProductDir);
    await copyFile(join(VITEST_FIXTURE_DIR, MIXED_READING_FIXTURE), join(mixedProductDir, MIXED_SUITE_NAME));
    const [mixedLockfileName] = LOCKFILE_NAMES;
    await writeFile(join(mixedProductDir, mixedLockfileName), sampleGeneratedValue(arbitraryDomainLiteral()));
    await writeFile(join(mixedProductDir, READING_DATA_FILE_NAME), sampleGeneratedValue(arbitraryDomainLiteral()));
    const mixedDataFilePath = await realpath(join(mixedProductDir, READING_DATA_FILE_NAME));

    await linkProductRunnerToolchain(multiProjectProductDir);
    await writeFile(join(multiProjectProductDir, "vitest.config.ts"), MULTI_PROJECT_VITEST_CONFIG, "utf8");
    const l1AbsPath = join(multiProjectProductDir, MULTI_PROJECT_L1_TEST_PATH);
    const l2AbsPath = join(multiProjectProductDir, MULTI_PROJECT_L2_TEST_PATH);
    await mkdir(dirname(l1AbsPath), { recursive: true });
    await mkdir(dirname(l2AbsPath), { recursive: true });
    await copyFile(join(VITEST_FIXTURE_DIR, READING_FIXTURE), l1AbsPath);
    await copyFile(join(VITEST_FIXTURE_DIR, READING_FIXTURE), l2AbsPath);
    await writeFile(
      join(multiProjectProductDir, READING_DATA_FILE_NAME),
      sampleGeneratedValue(arbitraryDomainLiteral()),
    );
    const multiProjectDataFilePath = await realpath(join(multiProjectProductDir, READING_DATA_FILE_NAME));

    return {
      mixedProductDir,
      mixedTestFileName: MIXED_SUITE_NAME,
      mixedLockfileName,
      mixedDataFileName: READING_DATA_FILE_NAME,
      mixedDataFilePath,
      multiProjectProductDir,
      multiProjectL1TestPath: MULTI_PROJECT_L1_TEST_PATH,
      multiProjectL2TestPath: MULTI_PROJECT_L2_TEST_PATH,
      multiProjectDataFileName: READING_DATA_FILE_NAME,
      multiProjectDataFilePath,
      cleanup: () => removeTempDir(workspaceDir).catch(() => {}),
    };
  } catch (error) {
    await removeTempDir(workspaceDir).catch(() => {});
    throw error;
  }
}

async function withDataFileEnv<T>(dataFilePath: string, callback: () => Promise<T>): Promise<T> {
  const priorDataFile = process.env[READING_DATA_FILE_ENV];
  process.env[READING_DATA_FILE_ENV] = dataFilePath;
  try {
    return await callback();
  } finally {
    if (priorDataFile === undefined) delete process.env[READING_DATA_FILE_ENV];
    else process.env[READING_DATA_FILE_ENV] = priorDataFile;
  }
}

export interface RealMixedReadingRunObservation {
  readonly sink: RecordingEvidenceSink;
  readonly outcome: JournalRunOutcome;
  readonly testFileName: string;
  readonly lockfileName: string;
  readonly dataFileName: string;
  readonly exitCodeBeforeRun: typeof process.exitCode;
  readonly exitCodeAfterRun: typeof process.exitCode;
}

export function observeRealMixedReadingRun(
  workspace: SharedJournalReporterWorkspace,
): Promise<RealMixedReadingRunObservation> {
  return withDataFileEnv(workspace.mixedDataFilePath, async () => {
    const exitCodeBeforeRun = process.exitCode;
    const sink = createRecordingEvidenceSink();
    const outcome = await runTestsStreaming(
      { productDir: workspace.mixedProductDir, testPaths: [workspace.mixedTestFileName] },
      { sink, starter: createVitestRunStarter(productVitestNodeApiLoader) },
    );
    return {
      sink,
      outcome,
      testFileName: workspace.mixedTestFileName,
      lockfileName: workspace.mixedLockfileName,
      dataFileName: workspace.mixedDataFileName,
      exitCodeBeforeRun,
      exitCodeAfterRun: process.exitCode,
    };
  });
}

export interface RealMultiProjectReadingRunObservation {
  readonly sink: RecordingEvidenceSink;
  readonly outcome: JournalRunOutcome;
  readonly l1TestPath: string;
  readonly l2TestPath: string;
  readonly dataFileName: string;
}

export function observeRealMultiProjectReadingRun(
  workspace: SharedJournalReporterWorkspace,
): Promise<RealMultiProjectReadingRunObservation> {
  return withDataFileEnv(workspace.multiProjectDataFilePath, async () => {
    const sink = createRecordingEvidenceSink();
    const outcome = await runTestsStreaming(
      { productDir: workspace.multiProjectProductDir, testPaths: [] },
      { sink, starter: createVitestRunStarter(productVitestNodeApiLoader) },
    );
    return {
      sink,
      outcome,
      l1TestPath: workspace.multiProjectL1TestPath,
      l2TestPath: workspace.multiProjectL2TestPath,
      dataFileName: workspace.multiProjectDataFileName,
    };
  });
}
