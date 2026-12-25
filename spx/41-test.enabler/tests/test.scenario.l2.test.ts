import { execa } from "execa";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { runTestsCommand, TEST_RESULT_KIND } from "@/commands/test";
import { SUCCESS_EXIT_CODE } from "@/domains/test";
import { TESTING_CLI } from "@/interfaces/cli/test";
import { createRunnerDepsFor } from "@/interfaces/cli/test-runner-deps";
import type { ProcessRunner } from "@/lib/process-lifecycle";
import {
  typescriptTestingLanguage,
  VITEST_FILE_NAME_KEY,
  VITEST_FILE_RESULTS_KEY,
  VITEST_FILE_STATUS,
  VITEST_FILE_STATUS_KEY,
} from "@/test/languages/typescript";
import { readTestingRuns, TEST_PATH_VERDICT } from "@/test/run-state";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import { CHANGED_SET_PLANNING_GENERATOR } from "@testing/generators/testing/changed-set-planning";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import { CLI_PATH, NODE_EXECUTABLE, PRODUCT_ROOT } from "@testing/harnesses/constants";
import {
  createRecordingProcessRunner,
  type RecordedProcess,
} from "@testing/harnesses/test-environment/recording-process-runner";
import { withInMemoryTestingProduct } from "@testing/harnesses/testing/in-memory-product";
import { VITEST_FIXTURE, withTempVitestProductAt } from "@testing/harnesses/testing/typescript-runner";

function silentWritable(): Writable {
  return new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
}

async function writeProductFile(productDir: string, relativePath: string, content: string): Promise<void> {
  const absolutePath = join(productDir, relativePath);
  await mkdir(dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, content);
}

function passingVitestReportFor(productDir: string, testFile: string): string {
  return JSON.stringify({
    [VITEST_FILE_RESULTS_KEY]: [{
      [VITEST_FILE_NAME_KEY]: posix.join(productDir.replaceAll("\\", "/"), testFile),
      [VITEST_FILE_STATUS_KEY]: VITEST_FILE_STATUS.PASSED,
    }],
  });
}

function createScriptedProcessRunner(received: RecordedProcess[]): ProcessRunner {
  return {
    spawn(command, args, options) {
      const runner = createRecordingProcessRunner([{
        command,
        args: [...args],
        exitCode: SUCCESS_EXIT_CODE,
        signal: null,
        stdout: "",
        stderr: "",
      }]);
      const child = runner.spawn(command, args, options);
      received.push(...runner.received);
      return child;
    },
  };
}

describe("spx test real boundary", () => {
  it("runs the single passing TypeScript test file and exits zero both in memory and through the built CLI", async () => {
    const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
    const testFile = sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodePath));
    const fixtureContent = CHANGED_SET_PLANNING_GENERATOR.content();
    const [packageJsonPath] = typescriptTestingLanguage.productInputPaths;

    let cliExitCode = -1;
    let cliExecutedPaths: readonly string[] = [];

    await withTempVitestProductAt(VITEST_FIXTURE.PASSING, testFile, async (productDir) => {
      await writeProductFile(productDir, packageJsonPath, fixtureContent.packageJson);
      await writeProductFile(productDir, TYPESCRIPT_MARKER, fixtureContent.tsconfigJson);

      const cliResult = await execa(
        NODE_EXECUTABLE,
        [CLI_PATH, "-C", productDir, TESTING_CLI.commandName],
        { cwd: PRODUCT_ROOT, reject: false },
      );
      cliExitCode = cliResult.exitCode ?? -1;

      const runs = await readTestingRuns(productDir);
      expect(runs.ok).toBe(true);
      if (!runs.ok) throw new Error(runs.error);
      expect(runs.value.terminalRuns).toHaveLength(1);
      const terminal = runs.value.terminalRuns[0];
      cliExecutedPaths = terminal.state.runnerOutcomes.flatMap((outcome) => outcome.testPaths);
      expect(terminal.state.runnerOutcomes.flatMap((outcome) => outcome.pathVerdicts)).toEqual([
        { testPath: testFile, verdict: TEST_PATH_VERDICT.PASSED },
      ]);
    });

    let memoryExitCode = -1;
    let memoryExecutedPaths: readonly string[] = [];
    const receivedSpawns: RecordedProcess[] = [];

    await withInMemoryTestingProduct(async (product) => {
      await product.writeFile(packageJsonPath, fixtureContent.packageJson);
      await product.writeFile(TYPESCRIPT_MARKER, fixtureContent.tsconfigJson);
      await product.writeTestFile(testFile);

      const processRunner = createScriptedProcessRunner(receivedSpawns);
      const baseRunnerDepsFor = createRunnerDepsFor(
        product.productDir,
        silentWritable(),
        processRunner,
        silentWritable(),
      );
      const executed = await runTestsCommand(
        { productDir: product.productDir, passing: false, requireExecution: true },
        {
          ...product.commandDeps({ runCommand: async () => ({ exitCode: SUCCESS_EXIT_CODE }) }),
          runnerDepsFor: (language) => ({
            ...baseRunnerDepsFor(language),
            isLanguagePresent: () => language === typescriptTestingLanguage,
            readReport: async () => passingVitestReportFor(product.productDir, testFile),
            removeReport: async () => undefined,
            resolveRealPath: async (path) => path,
          }),
        },
      );
      expect(executed.kind).toBe(TEST_RESULT_KIND.EXECUTED);
      memoryExitCode = executed.dispatch.exitCode;

      const runs = await readTestingRuns(product.productDir, { fs: product.fs });
      expect(runs.ok).toBe(true);
      if (!runs.ok) throw new Error(runs.error);
      expect(runs.value.terminalRuns).toHaveLength(1);
      memoryExecutedPaths = runs.value.terminalRuns[0].state.runnerOutcomes.flatMap((outcome) => outcome.testPaths);
    });

    expect(cliExitCode).toBe(SUCCESS_EXIT_CODE);
    expect(memoryExitCode).toBe(SUCCESS_EXIT_CODE);
    expect(cliExecutedPaths).toEqual([testFile]);
    expect(memoryExecutedPaths).toEqual([testFile]);
    expect(receivedSpawns).toHaveLength(1);
    expect(receivedSpawns[0].args).toContain(testFile);
  });
});
