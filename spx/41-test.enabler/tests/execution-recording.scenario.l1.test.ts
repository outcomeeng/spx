import { executionRecordingScenarioCases } from "@testing/harnesses/testing/execution-recording-scenarios";
import { describe, expect, it, registerHarnessTestCases } from "@testing/harnesses/vitest-registration";

import { runNodeCommand, runTestsCommand } from "@/commands/test";
import { pythonTestingLanguage } from "@/test/languages/python";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import {
  readTestingRuns,
  selectLatestTerminalTestRunForNode,
  TEST_PATH_VERDICT,
  TEST_RUN_STATE_STATUS,
} from "@/test/run-state";
import { nodeOperand, sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import { withInMemoryTestingProduct } from "@testing/harnesses/testing/in-memory-product";
import { createRecordingCommandRunner as createPythonRecordingRunner } from "@testing/harnesses/testing/python-recording-runner";
import { SIMULATED_REPORT, type SimulatedFileStatus } from "@testing/harnesses/testing/simulated-report";
import { createRecordingCommandRunner } from "@testing/harnesses/testing/typescript-recording-runner";

registerHarnessTestCases(executionRecordingScenarioCases);

describe("per-node run over a node with tests in two languages", () => {
  it("hands each language's runner its own file and records one run that covers both", async () => {
    const node = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
    const typescriptFile = sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, node));
    const pythonFile = sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(pythonTestingLanguage, node));
    const typescriptRunner = createRecordingCommandRunner({ present: true, exitCode: 0 });
    const pythonRunner = createPythonRecordingRunner({ present: true, exitCode: 0 });

    await withInMemoryTestingProduct(async (product) => {
      await product.writeTestFile(typescriptFile);
      await product.writeTestFile(pythonFile);

      const { dispatch, recorded } = await runNodeCommand(
        { productDir: product.productDir, nodePath: nodeOperand(node) },
        product.commandDeps(typescriptRunner, {
          runnerDepsFor: (language) => language.name === pythonTestingLanguage.name ? pythonRunner : typescriptRunner,
        }),
      );

      const typescriptArgs = typescriptRunner.calls.flatMap((call) => call.args);
      const pythonArgs = pythonRunner.calls.flatMap((call) => call.args);
      expect(typescriptArgs).toContain(typescriptFile);
      expect(typescriptArgs).not.toContain(pythonFile);
      expect(pythonArgs).toContain(pythonFile);
      expect(pythonArgs).not.toContain(typescriptFile);
      expect(dispatch.exitCode).toBe(0);
      expect(recorded.status).toBe(TEST_RUN_STATE_STATUS.PASSED);

      const runs = await readTestingRuns(product.productDir, { fs: product.fs });
      expect(runs.ok).toBe(true);
      if (runs.ok) {
        expect(selectLatestTerminalTestRunForNode(runs.value.terminalRuns, [typescriptFile, pythonFile])).toBeDefined();
      }
    });
  });
});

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
