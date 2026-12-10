/**
 * The recording double of the TypeScript runner's command boundary: it records each command, writes
 * the report the case simulates to memory, and starts no process.
 *
 * @module testing/harnesses/testing/typescript-recording-runner
 */

import { join } from "node:path";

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
import {
  SIMULATED_REPORT,
  SIMULATED_REPORT_ABSENT_MESSAGE,
  type SimulatedFileStatus,
  type SimulatedReport,
  simulatedReportedPaths,
} from "@testing/harnesses/testing/simulated-report";

// Records the commands the runner constructs and returns a configured exit code
// (Stage 5 exception 6: observability + exception 1-style controllable result).
export interface RecordingCommandRunner extends TestRunnerDependencies {
  readonly calls: ReadonlyArray<{
    readonly command: string;
    readonly args: readonly string[];
  }>;
}

const MALFORMED_REPORT_TEXT = "not a vitest report";

function simulatedReportText(
  options: {
    readonly exitCode: number;
    readonly report: SimulatedReport;
    readonly reportedStatuses: ReadonlyMap<string, SimulatedFileStatus>;
    /** The root the report's file names are joined under; absent, the `--root` argument the runner was given. */
    readonly reportRoot?: string;
  },
  args: readonly string[],
  testFilePaths: readonly string[],
): string | null {
  if (options.report === SIMULATED_REPORT.MISSING) return null;
  if (options.report === SIMULATED_REPORT.MALFORMED) return MALFORMED_REPORT_TEXT;
  const productRoot = options.reportRoot ?? args[args.indexOf(VITEST_ROOT_FLAG) + 1] ?? "";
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
  };
}
