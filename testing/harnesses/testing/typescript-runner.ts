/**
 * Real-Vitest TypeScript runner boundary harness for level-2 tests.
 *
 * @module testing/harnesses/testing/typescript-runner
 */

import { execa } from "execa";
import { copyFile, mkdir, readdir, readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { TestRunnerDependencies } from "@/test/languages/types";
import type { RecordingCommandRunner } from "@testing/harnesses/testing/typescript-recording-runner";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const VITEST_FIXTURE_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "fixtures",
  "vitest",
);
const TEMP_PRODUCT_PREFIX = "spx-vitest-";
export const COPIED_SUITE_NAME = "suite.test.ts";

export const VITEST_FIXTURE = {
  PASSING: "passing.test.ts.fixture",
  FAILING: "failing.test.ts.fixture",
} as const;

export type VitestFixture = (typeof VITEST_FIXTURE)[keyof typeof VITEST_FIXTURE];

export function productRootedCommandRunner(): TestRunnerDependencies {
  return createRepoRootedRecordingCommandRunner();
}

export function createRepoRootedRecordingCommandRunner(): RecordingCommandRunner {
  const calls: Array<{
    readonly command: string;
    readonly args: readonly string[];
  }> = [];
  return {
    calls,
    isLanguagePresent: () => true,
    runCommand: async (command, args) => {
      calls.push({ command, args });
      const result = await execa(command, [...args], {
        cwd: process.cwd(),
        reject: false,
      });
      return { exitCode: result.exitCode ?? 0 };
    },
  };
}

export function withTempVitestProduct(
  fixture: VitestFixture,
  callback: (productDir: string) => Promise<void>,
): Promise<void> {
  return withTempVitestProductAt(fixture, COPIED_SUITE_NAME, callback);
}

export function withTempVitestProductAt(
  fixture: VitestFixture,
  relativeTestPath: string,
  callback: (productDir: string) => Promise<void>,
): Promise<void> {
  return withTempDir(TEMP_PRODUCT_PREFIX, async (productDir) => {
    const targetPath = join(productDir, relativeTestPath);
    await mkdir(dirname(targetPath), { recursive: true });
    await copyFile(join(VITEST_FIXTURE_DIR, fixture), targetPath);
    await callback(productDir);
  });
}

export interface TempVitestSuites {
  readonly productDir: string;
  readonly suitePaths: readonly string[];
}

const COPIED_SUITES_BASENAME_PREFIX = "suite-";

export function withTempVitestSuites(
  fixtures: readonly VitestFixture[],
  callback: (product: TempVitestSuites) => Promise<void>,
): Promise<void> {
  return withTempDir(TEMP_PRODUCT_PREFIX, async (productDir) => {
    const suitePaths: string[] = [];
    for (const [index, fixture] of fixtures.entries()) {
      const suitePath = `${COPIED_SUITES_BASENAME_PREFIX}${index}${COPIED_SUITE_NAME}`;
      await writeVitestFixture(productDir, suitePath, fixture);
      suitePaths.push(suitePath);
    }
    await callback({ productDir, suitePaths });
  });
}

export interface TempVitestProductObservation {
  readonly productDir: string;
  readonly entriesDuringCallback: readonly string[];
  readonly entryContentsDuringCallback: readonly string[];
  readonly committedFixtureContent: string;
  readonly existsAfterCallback: boolean;
}

export async function observeTempVitestProductLifecycle(
  fixture: VitestFixture,
): Promise<TempVitestProductObservation> {
  let productDir = "";
  let entriesDuringCallback: readonly string[] = [];
  let entryContentsDuringCallback: readonly string[] = [];

  await withTempVitestProduct(fixture, async (receivedProductDir) => {
    productDir = receivedProductDir;
    entriesDuringCallback = await readdir(receivedProductDir);
    entryContentsDuringCallback = await Promise.all(
      entriesDuringCallback.map((entry) => readFile(join(receivedProductDir, entry), "utf8")),
    );
  });

  return {
    productDir,
    entriesDuringCallback,
    entryContentsDuringCallback,
    committedFixtureContent: await readFile(join(VITEST_FIXTURE_DIR, fixture), "utf8"),
    existsAfterCallback: await pathExists(productDir),
  };
}

export interface TempVitestProductFailureObservation {
  readonly existedDuringCallback: boolean;
  readonly existsAfterCallback: boolean;
  readonly rejection: unknown;
}

export async function observeTempVitestProductAfterThrow(
  fixture: VitestFixture,
  failure: Error,
): Promise<TempVitestProductFailureObservation> {
  let productDir = "";
  let existedDuringCallback = false;
  let rejection: unknown;

  try {
    await withTempVitestProduct(fixture, async (receivedProductDir) => {
      productDir = receivedProductDir;
      existedDuringCallback = await pathExists(receivedProductDir);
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

export async function writeVitestFixture(
  productDir: string,
  relativePath: string,
  fixture: VitestFixture,
): Promise<void> {
  const target = join(productDir, relativePath);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(join(VITEST_FIXTURE_DIR, fixture), target);
}
