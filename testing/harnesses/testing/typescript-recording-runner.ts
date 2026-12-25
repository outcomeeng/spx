/**
 * The recording double of the TypeScript runner's command boundary: it records each command, writes
 * the report the case simulates to memory, and starts no process.
 *
 * @module testing/harnesses/testing/typescript-recording-runner
 */

import { join, posix } from "node:path";

import { SPEC_TREE_CONFIG, SPEC_TREE_EVIDENCE_FILE } from "@/lib/spec-tree";
import type { TestRunnerDependencies } from "@/test/languages/types";
import {
  typescriptTestingLanguage,
  VITEST_FILE_NAME_KEY,
  VITEST_FILE_RESULTS_KEY,
  VITEST_FILE_STATUS,
  VITEST_FILE_STATUS_KEY,
  VITEST_JSON_OUTPUT_FILE_FLAG_PREFIX,
  VITEST_ROOT_FLAG,
} from "@/test/languages/typescript";
import { TEST_PATH_VERDICT } from "@/test/run-state";
import packageManifest from "@root/package.json";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import {
  sampleTypescriptRunnerValue,
  TYPESCRIPT_RUNNER_TEST_GENERATOR,
} from "@testing/generators/testing/typescript-runner";
import {
  type ReportedStatusesOptions,
  reportedStatusRunners,
  SIMULATED_REPORT,
  SIMULATED_REPORT_ABSENT_MESSAGE,
  type SimulatedFileStatus,
  type SimulatedReport,
  simulatedReportedPaths,
} from "@testing/harnesses/testing/simulated-report";

export interface RecordingCommandRunner extends TestRunnerDependencies {
  readonly calls: ReadonlyArray<{
    readonly command: string;
    readonly args: readonly string[];
  }>;
}

interface PackageManifestDependencies {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

export function consumerInstalledPackageNames(manifestText: string): readonly string[] {
  const manifest = JSON.parse(manifestText) as PackageManifestDependencies;
  return [
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.optionalDependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
  ];
}

export function readProductRuntimeDependencyNames(): Promise<readonly string[]> {
  return Promise.resolve(consumerInstalledPackageNames(JSON.stringify(packageManifest)));
}

const MALFORMED_REPORT_TEXT = "not a vitest report";

function simulatedReportText(
  options: {
    readonly exitCode: number;
    readonly report: SimulatedReport;
    readonly reportedStatuses: ReadonlyMap<string, SimulatedFileStatus>;
    readonly reportRoot?: string;
  },
  args: readonly string[],
  testFilePaths: readonly string[],
): string | null {
  if (options.report === SIMULATED_REPORT.MISSING) return null;
  if (options.report === SIMULATED_REPORT.MALFORMED) return MALFORMED_REPORT_TEXT;
  const rootFlagIndex = args.indexOf(VITEST_ROOT_FLAG);
  const productRoot = options.reportRoot ?? (rootFlagIndex >= 0 ? (args[rootFlagIndex + 1] ?? "") : "");
  const reported = simulatedReportedPaths(options, testFilePaths);
  return JSON.stringify({
    [VITEST_FILE_RESULTS_KEY]: reported.map((path) => {
      const verdict = options.reportedStatuses.get(path)
        ?? (options.exitCode === 0 ? TEST_PATH_VERDICT.PASSED : TEST_PATH_VERDICT.FAILED);
      return {
        [VITEST_FILE_NAME_KEY]: join(productRoot, path),
        [VITEST_FILE_STATUS_KEY]: verdict === TEST_PATH_VERDICT.PASSED
          ? VITEST_FILE_STATUS.PASSED
          : VITEST_FILE_STATUS.FAILED,
      };
    }),
  });
}

export function createRecordingCommandRunner(options: {
  readonly present: boolean;
  readonly exitCode: number;
  readonly report?: SimulatedReport;
  readonly reportedStatuses?: ReadonlyMap<string, SimulatedFileStatus>;
  readonly reportRoot?: string;
  readonly resolveRealPath?: (path: string) => Promise<string>;
}): RecordingCommandRunner {
  const calls: Array<{
    readonly command: string;
    readonly args: readonly string[];
  }> = [];
  const reports = new Map<string, string>();
  const simulation = {
    exitCode: options.exitCode,
    report: options.report ?? SIMULATED_REPORT.FOLLOWS_EXIT_CODE,
    reportedStatuses: options.reportedStatuses ?? new Map<string, SimulatedFileStatus>(),
    ...(options.reportRoot === undefined ? {} : { reportRoot: options.reportRoot }),
  };
  return {
    calls,
    isLanguagePresent: () => options.present,
    runCommand: (command, args) => {
      calls.push({ command, args });
      const outputFlag = args.find((arg) => arg.startsWith(VITEST_JSON_OUTPUT_FILE_FLAG_PREFIX));
      if (outputFlag !== undefined) {
        const text = simulatedReportText(
          simulation,
          args,
          args.filter((arg) => typescriptTestingLanguage.matchesTestFile(arg)),
        );
        if (text !== null) reports.set(outputFlag.slice(VITEST_JSON_OUTPUT_FILE_FLAG_PREFIX.length), text);
      }
      return Promise.resolve({ exitCode: options.exitCode });
    },
    readReport: (path) => {
      const text = reports.get(path);
      return text === undefined
        ? Promise.reject(new Error(`${SIMULATED_REPORT_ABSENT_MESSAGE} ${path}`))
        : Promise.resolve(text);
    },
    removeReport: async (path) => {
      reports.delete(path);
    },
    ...(options.resolveRealPath === undefined ? {} : { resolveRealPath: options.resolveRealPath }),
  };
}

export function oracleTypescriptExcludeFlag(nodePath: string): string {
  return `--exclude=${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${nodePath}/**`;
}

export function generatedTestPathForPattern(pattern: string): string {
  const nodePath = sampleTypescriptRunnerValue(
    TYPESCRIPT_RUNNER_TEST_GENERATOR.nodePath(),
  );
  const generatedName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
  return [
    SPEC_TREE_CONFIG.ROOT_DIRECTORY,
    nodePath,
    SPEC_TREE_EVIDENCE_FILE.DIRECTORY_NAME,
    pattern.replace("*", generatedName),
  ].join("/");
}

export async function runWithSimulatedReport(
  options: {
    readonly exitCode: number;
    readonly report: SimulatedReport;
    readonly reportedStatuses?: ReadonlyMap<string, SimulatedFileStatus>;
  },
  testPaths: readonly string[],
) {
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const runner = createRecordingCommandRunner({
    present: true,
    ...options,
    resolveRealPath: async (path) => path,
  });
  return typescriptTestingLanguage.runTests(
    { productDir, testPaths, excludedNodePaths: [] },
    runner,
  );
}

const SYMLINKED_PRODUCT_LINK_NAME = "product-link";
const SYMLINKED_REAL_DIR_NAME = "real-product";

export async function runWithReportedNamesThroughSymlink(
  options: ReportedStatusesOptions,
  testPaths: readonly string[],
) {
  const base = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const resolvedProductDir = posix.join(base, SYMLINKED_REAL_DIR_NAME);
  const productDir = posix.join(base, SYMLINKED_PRODUCT_LINK_NAME);
  const runner = createRecordingCommandRunner({
    present: true,
    ...options,
    report: SIMULATED_REPORT.REPORTED_NAMES,
    reportRoot: resolvedProductDir,
    resolveRealPath: async (path) => (path === productDir ? resolvedProductDir : path),
  });
  return typescriptTestingLanguage.runTests(
    { productDir, testPaths, excludedNodePaths: [] },
    runner,
  );
}

export const { runWithReportedStatuses, runWithReportedNames } = reportedStatusRunners(runWithSimulatedReport);

export function twoDistinctTestPaths(): readonly [string, string] {
  const [firstNode, secondNode] = sampleDispatchValue(TEST_DISPATCH_GENERATOR.distinctNodePaths());
  return [
    sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, firstNode)),
    sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, secondNode)),
  ];
}
