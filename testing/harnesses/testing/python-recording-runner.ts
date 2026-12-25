import { PYTHON_TEST_FILE_EXTENSION, pythonTestingLanguage } from "@/test/languages/python";
import { JUNIT_REPORT_FLAG_PREFIX } from "@/test/languages/python-pytest-contract";
import type { TestRunnerDependencies } from "@/test/languages/types";
import { TEST_PATH_VERDICT } from "@/test/run-state";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import {
  reportedStatusRunners,
  SIMULATED_REPORT,
  SIMULATED_REPORT_ABSENT_MESSAGE,
  type SimulatedFileStatus,
  type SimulatedReport,
  simulatedReportedPaths,
} from "@testing/harnesses/testing/simulated-report";

// Records the commands the runner constructs and returns a configured exit code in memory.
export interface RecordingCommandRunner extends TestRunnerDependencies {
  readonly calls: ReadonlyArray<{ readonly command: string; readonly args: readonly string[] }>;
}

const MALFORMED_REPORT_TEXT = "not a junit report";
const SIMULATED_TEST_NAME = "test_case";

function simulatedJunitText(
  options: {
    readonly exitCode: number;
    readonly report: SimulatedReport;
    readonly reportedStatuses: ReadonlyMap<string, SimulatedFileStatus>;
  },
  testFilePaths: readonly string[],
): string | null {
  if (options.report === SIMULATED_REPORT.MISSING) return null;
  if (options.report === SIMULATED_REPORT.MALFORMED) return MALFORMED_REPORT_TEXT;
  const reported = simulatedReportedPaths(options, testFilePaths);
  const testcases = reported.map((path) => {
    const status = options.reportedStatuses.get(path)
      ?? (options.exitCode === 0 ? TEST_PATH_VERDICT.PASSED : TEST_PATH_VERDICT.FAILED);
    const modulePath = path.endsWith(PYTHON_TEST_FILE_EXTENSION)
      ? path.slice(0, -PYTHON_TEST_FILE_EXTENSION.length)
      : path;
    const classname = modulePath.split("/").join(".");
    const body = status === TEST_PATH_VERDICT.FAILED ? `<failure message="failed"/>` : "";
    return `<testcase classname="${classname}" name="${SIMULATED_TEST_NAME}" time="0.001">${body}</testcase>`;
  });
  return `<?xml version="1.0" encoding="utf-8"?><testsuites><testsuite name="pytest">${
    testcases.join("")
  }</testsuite></testsuites>`;
}

export function createRecordingCommandRunner(options: {
  readonly present: boolean;
  readonly exitCode: number;
  readonly report?: SimulatedReport;
  readonly reportedStatuses?: ReadonlyMap<string, SimulatedFileStatus>;
}): RecordingCommandRunner {
  const calls: Array<{ readonly command: string; readonly args: readonly string[] }> = [];
  const reports = new Map<string, string>();
  const simulation = {
    exitCode: options.exitCode,
    report: options.report ?? SIMULATED_REPORT.FOLLOWS_EXIT_CODE,
    reportedStatuses: options.reportedStatuses ?? new Map<string, SimulatedFileStatus>(),
  };
  return {
    calls,
    isLanguagePresent: () => options.present,
    runCommand: (command, args) => {
      calls.push({ command, args });
      const reportFlag = args.find((arg) => arg.startsWith(JUNIT_REPORT_FLAG_PREFIX));
      if (reportFlag !== undefined) {
        const text = simulatedJunitText(simulation, args.filter((arg) => arg.endsWith(PYTHON_TEST_FILE_EXTENSION)));
        if (text !== null) reports.set(reportFlag.slice(JUNIT_REPORT_FLAG_PREFIX.length), text);
      }
      return Promise.resolve({ exitCode: options.exitCode });
    },
    readReport: (path) => {
      const text = reports.get(path);
      return text === undefined
        ? Promise.reject(new Error(`${SIMULATED_REPORT_ABSENT_MESSAGE} ${path}`))
        : Promise.resolve(text);
    },
    removeReport: (path) => {
      reports.delete(path);
      return Promise.resolve();
    },
  };
}

export async function runWithSimulatedReport(
  options: {
    readonly exitCode: number;
    readonly report: SimulatedReport;
    readonly reportedStatuses?: ReadonlyMap<string, SimulatedFileStatus>;
  },
  testPaths: readonly string[],
) {
  const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const runner = createRecordingCommandRunner({ present: true, ...options });
  return pythonTestingLanguage.runTests({ productDir, testPaths, excludedNodePaths: [] }, runner);
}

export const { runWithReportedStatuses, runWithReportedNames } = reportedStatusRunners(runWithSimulatedReport);
