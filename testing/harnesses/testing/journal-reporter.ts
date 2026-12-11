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
  createRejectingEvidenceSink,
  type RecordingEvidenceSink,
} from "@testing/harnesses/testing/journal-reporter-memory";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

export {
  createRecordingEvidenceSink,
  type RecordingEvidenceSink,
} from "@testing/harnesses/testing/journal-reporter-memory";

const PACKAGE_DEPENDENCIES_DIRECTORY = "node_modules";
const VITEST_FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures", "vitest");
const MIXED_FIXTURE = "mixed.test.ts.fixture";
const MIXED_SUITE_NAME = "suite.test.ts";
const TEMP_PRODUCT_PREFIX = "spx-journal-reporter-";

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

export function withMixedVitestProduct<T>(
  callback: (productDir: string, testFileName: string) => Promise<T>,
): Promise<T> {
  return withTempDir(TEMP_PRODUCT_PREFIX, async (productDir) => {
    const testFileName = await stageMixedVitestProduct(productDir);
    return callback(productDir, testFileName);
  });
}

export interface RealMixedRunObservation {
  readonly sink: RecordingEvidenceSink;
  readonly outcome: JournalRunOutcome;
  readonly testFileName: string;
  readonly lockfileName: string;
  readonly exitCodeBeforeRun: typeof process.exitCode;
  readonly exitCodeAfterRun: typeof process.exitCode;
}

export interface RealRejectingSinkRunObservation {
  readonly issuedFailures: readonly Error[];
  readonly rejection: unknown;
  readonly resolved: JournalRunOutcome | undefined;
}

export function observeRealRunWithRejectingSink(): Promise<RealRejectingSinkRunObservation> {
  return withMixedVitestProduct(async (productDir, testFileName) => {
    const sink = createRejectingEvidenceSink(sampleGeneratedValue(arbitraryDomainLiteral()));
    let rejection: unknown;
    let resolved: JournalRunOutcome | undefined;
    try {
      resolved = await runTestsStreaming(
        { productDir, testPaths: [testFileName] },
        { sink, starter: createVitestRunStarter(productVitestNodeApiLoader) },
      );
    } catch (error: unknown) {
      rejection = error;
    }
    return { issuedFailures: sink.issuedFailures, rejection, resolved };
  });
}

export function observeRealMixedRun(): Promise<RealMixedRunObservation> {
  return withMixedVitestProduct(async (productDir, testFileName) => {
    const exitCodeBeforeRun = process.exitCode;
    const sink = createRecordingEvidenceSink();
    const [lockfileName] = LOCKFILE_NAMES;
    await writeFile(join(productDir, lockfileName), sampleGeneratedValue(arbitraryDomainLiteral()));
    const outcome = await runTestsStreaming(
      { productDir, testPaths: [testFileName] },
      { sink, starter: createVitestRunStarter(productVitestNodeApiLoader) },
    );
    return { sink, outcome, testFileName, lockfileName, exitCodeBeforeRun, exitCodeAfterRun: process.exitCode };
  });
}

const READING_FIXTURE = "reads-data.test.ts.fixture";
const READING_DATA_FILE_NAME = "data.txt";
const READING_DATA_FILE_ENV = "READ_RECORDER_DATA_FILE";

export interface RealReadingRunObservation {
  readonly sink: RecordingEvidenceSink;
  readonly outcome: JournalRunOutcome;
  readonly dataFileName: string;
  readonly testFileName: string;
}

export function observeRealReadingRun(): Promise<RealReadingRunObservation> {
  return withTempDir(TEMP_PRODUCT_PREFIX, async (productDir) => {
    await linkProductRunnerToolchain(productDir);
    await copyFile(join(VITEST_FIXTURE_DIR, READING_FIXTURE), join(productDir, MIXED_SUITE_NAME));
    await writeFile(join(productDir, READING_DATA_FILE_NAME), sampleGeneratedValue(arbitraryDomainLiteral()));
    const dataFilePath = await realpath(join(productDir, READING_DATA_FILE_NAME));
    const sink = createRecordingEvidenceSink();
    const priorDataFile = process.env[READING_DATA_FILE_ENV];
    process.env[READING_DATA_FILE_ENV] = dataFilePath;
    try {
      const outcome = await runTestsStreaming(
        { productDir, testPaths: [MIXED_SUITE_NAME] },
        { sink, starter: createVitestRunStarter(productVitestNodeApiLoader) },
      );
      return { sink, outcome, dataFileName: READING_DATA_FILE_NAME, testFileName: MIXED_SUITE_NAME };
    } finally {
      if (priorDataFile === undefined) delete process.env[READING_DATA_FILE_ENV];
      else process.env[READING_DATA_FILE_ENV] = priorDataFile;
    }
  });
}

export interface RealMultiProjectReadingRunObservation {
  readonly sink: RecordingEvidenceSink;
  readonly outcome: JournalRunOutcome;
  readonly l1TestPath: string;
  readonly l2TestPath: string;
  readonly dataFileName: string;
}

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

export function observeRealMultiProjectReadingRun(): Promise<RealMultiProjectReadingRunObservation> {
  return withTempDir(TEMP_PRODUCT_PREFIX, async (productDir) => {
    await linkProductRunnerToolchain(productDir);
    await writeFile(join(productDir, "vitest.config.ts"), MULTI_PROJECT_VITEST_CONFIG, "utf8");
    const l1AbsPath = join(productDir, MULTI_PROJECT_L1_TEST_PATH);
    const l2AbsPath = join(productDir, MULTI_PROJECT_L2_TEST_PATH);
    await mkdir(dirname(l1AbsPath), { recursive: true });
    await mkdir(dirname(l2AbsPath), { recursive: true });
    await copyFile(join(VITEST_FIXTURE_DIR, READING_FIXTURE), l1AbsPath);
    await copyFile(join(VITEST_FIXTURE_DIR, READING_FIXTURE), l2AbsPath);
    await writeFile(join(productDir, READING_DATA_FILE_NAME), sampleGeneratedValue(arbitraryDomainLiteral()));
    const dataFilePath = await realpath(join(productDir, READING_DATA_FILE_NAME));
    const sink = createRecordingEvidenceSink();
    const priorDataFile = process.env[READING_DATA_FILE_ENV];
    process.env[READING_DATA_FILE_ENV] = dataFilePath;
    try {
      const outcome = await runTestsStreaming(
        { productDir, testPaths: [] },
        { sink, starter: createVitestRunStarter(productVitestNodeApiLoader) },
      );
      return {
        sink,
        outcome,
        l1TestPath: MULTI_PROJECT_L1_TEST_PATH,
        l2TestPath: MULTI_PROJECT_L2_TEST_PATH,
        dataFileName: READING_DATA_FILE_NAME,
      };
    } finally {
      if (priorDataFile === undefined) delete process.env[READING_DATA_FILE_ENV];
      else process.env[READING_DATA_FILE_ENV] = priorDataFile;
    }
  });
}
