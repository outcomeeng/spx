import assert from "node:assert";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runTestsCommand } from "@/commands/test";
import { CONFIG_FILENAMES } from "@/config/index";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { TESTING_CONFIG_FIELDS, TESTING_SECTION } from "@/test/config";
import { JOURNAL_RUN_TERMINAL_STATUS } from "@/test/languages/types";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { TEST_PATH_VERDICT } from "@/test/run-state";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import {
  sampleTypescriptRunnerValue,
  TYPESCRIPT_RUNNER_TEST_GENERATOR,
} from "@testing/generators/testing/typescript-runner";
import { testingCommandDependencies } from "@testing/harnesses/testing/command-support";
import {
  createRecordingEvidenceSink,
  linkProductRunnerToolchain,
  stageMixedVitestProduct,
} from "@testing/harnesses/testing/journal-reporter";
import {
  COPIED_SUITE_NAME,
  createRepoRootedRecordingCommandRunner,
  productRootedCommandRunner,
  VITEST_FIXTURE,
  writeVitestFixture,
} from "@testing/harnesses/testing/typescript-runner";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { VITEST_CONFIG_FILENAME, VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("typescript test runner drives real vitest", () => {
  let workspaceRoot: string | undefined;
  let cliProductDir = "";
  let passingCliPath = "";
  let failingCliPath = "";
  let verdictsProductDir = "";
  let verdictsFailingSuite = "";
  let verdictsPassingSuite = "";
  let streamingProductDir = "";
  let streamingTestFile = "";
  let detectProductDir = "";
  let multiProjectProductDir = "";
  const [excludedNodePath, includedNodePath] = sampleDispatchValue(TEST_DISPATCH_GENERATOR.distinctNodePaths());
  const excludedL1Path = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${excludedNodePath}/tests/excluded.l1.test.ts`;
  const excludedL2Path = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${excludedNodePath}/tests/excluded.l2.test.ts`;
  const includedL1Path = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${includedNodePath}/tests/included.l1.test.ts`;
  const includedL2Path = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${includedNodePath}/tests/included.l2.test.ts`;

  beforeAll(async () => {
    const [passingPath, failingPath] = sampleTypescriptRunnerValue(
      TYPESCRIPT_RUNNER_TEST_GENERATOR.testPathPair(),
    );
    const root = await createTempDir("spx-vitest-l2-");
    try {
      cliProductDir = join(root, "cli-product");
      verdictsProductDir = join(root, "verdicts-product");
      streamingProductDir = join(root, "streaming-product");
      detectProductDir = join(root, "detect-product");
      multiProjectProductDir = join(root, "multi-project-product");
      await Promise.all([
        mkdir(cliProductDir, { recursive: true }),
        mkdir(verdictsProductDir, { recursive: true }),
        mkdir(streamingProductDir, { recursive: true }),
        mkdir(detectProductDir, { recursive: true }),
        mkdir(multiProjectProductDir, { recursive: true }),
      ]);
      passingCliPath = passingPath;
      failingCliPath = failingPath;
      await writeVitestFixture(cliProductDir, passingCliPath, VITEST_FIXTURE.PASSING);
      await writeVitestFixture(cliProductDir, failingCliPath, VITEST_FIXTURE.FAILING);

      verdictsFailingSuite = `failing-${COPIED_SUITE_NAME}`;
      verdictsPassingSuite = `passing-${COPIED_SUITE_NAME}`;
      await writeVitestFixture(verdictsProductDir, verdictsFailingSuite, VITEST_FIXTURE.FAILING);
      await writeVitestFixture(verdictsProductDir, verdictsPassingSuite, VITEST_FIXTURE.PASSING);

      streamingTestFile = await stageMixedVitestProduct(streamingProductDir);

      await linkProductRunnerToolchain(multiProjectProductDir);
      await writeFile(
        join(multiProjectProductDir, VITEST_CONFIG_FILENAME),
        `import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    {
      name: "spx:propagate-cli-excludes",
      configureVitest({ project, vitest }) {
        for (const pattern of vitest.config.exclude) {
          if (!project.config.exclude.includes(pattern)) {
            project.config.exclude.push(pattern);
          }
        }
      },
    },
  ],
  test: {
    environment: "node",
    exclude: ["**/node_modules/**", "**/dist/**"],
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
`,
      );
      await writeFile(join(multiProjectProductDir, TYPESCRIPT_MARKER), "{}");
      await writeFile(
        join(multiProjectProductDir, CONFIG_FILENAMES.json),
        JSON.stringify({
          [TESTING_SECTION]: {
            [TESTING_CONFIG_FIELDS.PASSING_SCOPE]: {
              exclude: [`${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${excludedNodePath}`],
            },
          },
        }),
      );
      await writeVitestFixture(multiProjectProductDir, excludedL1Path, VITEST_FIXTURE.FAILING);
      await writeVitestFixture(multiProjectProductDir, excludedL2Path, VITEST_FIXTURE.FAILING);
      await writeVitestFixture(multiProjectProductDir, includedL1Path, VITEST_FIXTURE.PASSING);
      await writeVitestFixture(multiProjectProductDir, includedL2Path, VITEST_FIXTURE.PASSING);

      workspaceRoot = root;
    } catch (error) {
      await removeTempDir(root).catch(() => {});
      throw error;
    }
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    if (workspaceRoot !== undefined) await removeTempDir(workspaceRoot).catch(() => {});
  });

  it("invokes vitest against a passing product and exits zero", async () => {
    const runner = createRepoRootedRecordingCommandRunner();
    const result = await runTestsCommand(
      {
        requireExecution: true,
        productDir: cliProductDir,
        passing: false,
        targets: { operands: [passingCliPath], recursive: false },
      },
      testingCommandDependencies(runner),
    );

    expect(result.dispatch.exitCode).toBe(0);
    expect(runner.calls.flatMap((call) => call.args)).toContain(passingCliPath);
  });

  it("invokes vitest against a failing product and exits non-zero", async () => {
    const runner = createRepoRootedRecordingCommandRunner();
    const result = await runTestsCommand(
      {
        requireExecution: true,
        productDir: cliProductDir,
        passing: false,
        targets: { operands: [failingCliPath], recursive: false },
      },
      testingCommandDependencies(runner),
    );

    expect(result.dispatch.exitCode).not.toBe(0);
    expect(runner.calls.flatMap((call) => call.args)).toContain(failingCliPath);
  });

  it("maps the failing file to failed and the passing file to passed from one real vitest JSON report", async () => {
    const result = await typescriptTestingLanguage.runTests(
      {
        productDir: verdictsProductDir,
        testPaths: [verdictsFailingSuite, verdictsPassingSuite],
        excludedNodePaths: [],
      },
      productRootedCommandRunner(),
    );

    expect(result.invoked).toBe(true);
    assert(result.invoked);
    expect(result.pathVerdicts).toEqual([
      { testPath: verdictsFailingSuite, verdict: TEST_PATH_VERDICT.FAILED },
      { testPath: verdictsPassingSuite, verdict: TEST_PATH_VERDICT.PASSED },
    ]);
  });

  it("resolves the default vitest starter and streams evidence when driven with only a sink", async () => {
    const exitCodeBeforeRun = process.exitCode;
    const sink = createRecordingEvidenceSink();

    const streamingRun = typescriptTestingLanguage.runTestsStreaming;
    expect(streamingRun).toBeDefined();
    if (streamingRun === undefined) return;
    const invocation = await streamingRun(
      { productDir: streamingProductDir, testPaths: [streamingTestFile] },
      { sink, isLanguagePresent: () => true },
    );

    expect(sink.scopes).toHaveLength(1);
    expect(sink.findings).toHaveLength(1);
    expect(sink.findings[0]?.moduleId).toBe(sink.scopes[0]?.moduleId);
    expect(invocation).toEqual({ invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.FAILED });
    expect(process.exitCode).toBe(exitCodeBeforeRun);
  });

  it("falls back to marker-based TypeScript detection on disk without an override", async () => {
    expect(typescriptTestingLanguage.detect(detectProductDir)).toBe(false);
    await writeFile(join(detectProductDir, TYPESCRIPT_MARKER), "");
    expect(typescriptTestingLanguage.detect(detectProductDir)).toBe(true);
  });

  it("propagates invocation-time --exclude flags across inline l1 and l2 projects for direct runTests and spx test passing", async () => {
    const direct = await typescriptTestingLanguage.runTests(
      {
        productDir: multiProjectProductDir,
        testPaths: [includedL1Path, includedL2Path, excludedL1Path, excludedL2Path],
        excludedNodePaths: [excludedNodePath],
      },
      productRootedCommandRunner(),
    );

    expect(direct.invoked).toBe(true);
    assert(direct.invoked);
    expect(direct.exitCode).toBe(0);
    expect(direct.pathVerdicts).toEqual([
      { testPath: includedL1Path, verdict: TEST_PATH_VERDICT.PASSED },
      { testPath: includedL2Path, verdict: TEST_PATH_VERDICT.PASSED },
      { testPath: excludedL1Path, verdict: TEST_PATH_VERDICT.NOT_RUN },
      { testPath: excludedL2Path, verdict: TEST_PATH_VERDICT.NOT_RUN },
    ]);

    const runner = createRepoRootedRecordingCommandRunner();
    const passing = await runTestsCommand(
      {
        requireExecution: true,
        productDir: multiProjectProductDir,
        passing: true,
      },
      testingCommandDependencies(runner),
    );

    expect(passing.dispatch.exitCode).toBe(0);
    const invokedArgs = runner.calls.flatMap((call) => call.args);
    expect(invokedArgs).toContain(typescriptTestingLanguage.excludeFlag(excludedNodePath));
    expect(invokedArgs).toContain(includedL1Path);
    expect(invokedArgs).toContain(includedL2Path);
    expect(invokedArgs).not.toContain(excludedL1Path);
    expect(invokedArgs).not.toContain(excludedL2Path);
  });
});
