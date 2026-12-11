import { executionRecordingScenarioCases } from "@testing/harnesses/testing/execution-recording-scenarios";
import { describe, expect, it, registerHarnessTestCases } from "@testing/harnesses/vitest-registration";

import { runTestsCommand } from "@/commands/test";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { readTestingRuns, TEST_PATH_VERDICT } from "@/test/run-state";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import { withInMemoryTestingProduct } from "@testing/harnesses/testing/in-memory-product";
import { SIMULATED_REPORT, type SimulatedFileStatus } from "@testing/harnesses/testing/simulated-report";
import { createRecordingCommandRunner } from "@testing/harnesses/testing/typescript-recording-runner";

registerHarnessTestCases(executionRecordingScenarioCases);

describe("per-file verdicts in the recorded run", () => {
  it("records failed for the failing test file and passed for the passing test file of one run", async () => {
    const [failingNode, passingNode] = sampleDispatchValue(TEST_DISPATCH_GENERATOR.distinctNodePaths());
    const failingFile = sampleDispatchValue(
      TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, failingNode),
    );
    const passingFile = sampleDispatchValue(
      TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, passingNode),
    );
    const runner = createRecordingCommandRunner({
      present: true,
      exitCode: 1,
      report: SIMULATED_REPORT.LISTED_FILES,
      reportedStatuses: new Map<string, SimulatedFileStatus>([
        [failingFile, TEST_PATH_VERDICT.FAILED],
        [passingFile, TEST_PATH_VERDICT.PASSED],
      ]),
    });

    await withInMemoryTestingProduct(async (product) => {
      await product.writeTestFile(failingFile);
      await product.writeTestFile(passingFile);

      await runTestsCommand({ productDir: product.productDir, passing: false }, product.commandDeps(runner));

      const runs = await readTestingRuns(product.productDir, { fs: product.fs });
      expect(runs.ok).toBe(true);
      if (runs.ok) {
        expect(runs.value.terminalRuns).toHaveLength(1);
        const pathVerdicts = runs.value.terminalRuns.flatMap((run) =>
          run.state.runnerOutcomes.flatMap((outcome) => outcome.pathVerdicts)
        );
        expect(pathVerdicts).toHaveLength(2);
        expect(pathVerdicts).toContainEqual({ testPath: failingFile, verdict: TEST_PATH_VERDICT.FAILED });
        expect(pathVerdicts).toContainEqual({ testPath: passingFile, verdict: TEST_PATH_VERDICT.PASSED });
      }
    });
  });
});
