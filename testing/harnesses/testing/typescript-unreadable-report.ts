/**
 * Harness helper driving `typescriptTestingLanguage.runTests` with explicit raw Vitest JSON report
 * text for each structurally unreadable report branch.
 */
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { SIMULATED_EXIT_CODE } from "@testing/harnesses/testing/simulated-report";

export const UNREADABLE_JSON_VITEST_REPORTS = [
  { label: "valid JSON that is not an object", reportText: JSON.stringify([]) },
  { label: "valid JSON without a testResults array", reportText: JSON.stringify({}) },
  {
    label: "valid JSON whose testResults entry is not an object",
    reportText: JSON.stringify({ testResults: [null] }),
  },
  {
    label: "valid JSON whose testResults entry name is not a string",
    reportText: JSON.stringify({ testResults: [{ name: 0 }] }),
  },
] as const;

export async function runWithRawReportText(reportText: string, testPaths: readonly string[]) {
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  return typescriptTestingLanguage.runTests(
    { productDir, testPaths, excludedNodePaths: [] },
    {
      isLanguagePresent: () => true,
      runCommand: async () => ({ exitCode: SIMULATED_EXIT_CODE.SUCCESS }),
      readReport: async () => reportText,
      removeReport: async () => {},
      resolveRealPath: async (path) => path,
    },
  );
}
