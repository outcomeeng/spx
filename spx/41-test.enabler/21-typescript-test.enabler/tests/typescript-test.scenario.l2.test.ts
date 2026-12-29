import assert from "node:assert";
import { mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runTestsCommand } from "@/commands/test";
import { CONFIG_FILENAMES } from "@/config/index";
import { SPEC_TREE_CONFIG, SPEC_TREE_EVIDENCE_FILE } from "@/lib/spec-tree";
import { TESTING_CONFIG_FIELDS, TESTING_SECTION } from "@/test/config";
import { JOURNAL_RUN_TERMINAL_STATUS } from "@/test/languages/types";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { testingRegistry } from "@/test/registry";
import { TEST_PATH_VERDICT } from "@/test/run-state";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import { CONFIG_TEST_GENERATOR } from "@testing/generators/config/descriptors";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import { testingCommandDependencies } from "@testing/harnesses/testing/command-support";
import {
  createRecordingEvidenceSink,
  linkProductRunnerToolchain,
  stageMixedVitestProduct,
} from "@testing/harnesses/testing/journal-reporter";
import { stageDistinguishableProductVitest } from "@testing/harnesses/testing/typescript-custom-vitest";
import { oracleTypescriptExcludeFlag } from "@testing/harnesses/testing/typescript-recording-runner";
import {
  createRepoRootedRecordingCommandRunner,
  productRootedCommandRunner,
  VITEST_FIXTURE,
  writeVitestFixture,
} from "@testing/harnesses/testing/typescript-runner";
import { EXPECTED_TYPESCRIPT_LANGUAGE_NAME } from "@testing/harnesses/testing/typescript-stratum-oracle";
import {
  EXPECTED_MIXED_FIXTURE_FAILING_CASE,
  EXPECTED_VITEST_LEVEL_TEST_SUFFIX,
} from "@testing/harnesses/testing/typescript-vitest-oracle";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { VITEST_CONFIG_FILENAME, VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("typescript test runner drives real vitest", () => {
  let workspaceRoot: string | undefined;
  let streamingProductDir = "";
  let streamingTestFile = "";
  let multiProjectProductDir = "";
  let symlinkedMultiProjectProductDir = "";
  let markerlessProductDir = "";
  let customVitestProductDir = "";
  const [excludedNodePath, includedNodePath] = sampleDispatchValue(TEST_DISPATCH_GENERATOR.distinctNodePaths());
  const [excludedL1Stem, excludedL2Stem, includedL1Stem, includedL2Stem, customSentinelStem] = sampleGeneratedValue(
    fc.uniqueArray(CONFIG_TEST_GENERATOR.key(), { minLength: 5, maxLength: 5 }),
  );
  const excludedL1Path =
    `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${excludedNodePath}/${SPEC_TREE_EVIDENCE_FILE.DIRECTORY_NAME}/${excludedL1Stem}${EXPECTED_VITEST_LEVEL_TEST_SUFFIX.L1}`;
  const excludedL2Path =
    `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${excludedNodePath}/${SPEC_TREE_EVIDENCE_FILE.DIRECTORY_NAME}/${excludedL2Stem}${EXPECTED_VITEST_LEVEL_TEST_SUFFIX.L2}`;
  const includedL1Path =
    `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${includedNodePath}/${SPEC_TREE_EVIDENCE_FILE.DIRECTORY_NAME}/${includedL1Stem}${EXPECTED_VITEST_LEVEL_TEST_SUFFIX.L1}`;
  const includedL2Path =
    `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${includedNodePath}/${SPEC_TREE_EVIDENCE_FILE.DIRECTORY_NAME}/${includedL2Stem}${EXPECTED_VITEST_LEVEL_TEST_SUFFIX.L2}`;
  const customSentinelPath =
    `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${includedNodePath}/${SPEC_TREE_EVIDENCE_FILE.DIRECTORY_NAME}/${customSentinelStem}${EXPECTED_VITEST_LEVEL_TEST_SUFFIX.L1}`;

  beforeAll(async () => {
    const root = await createTempDir("spx-vitest-l2-");
    try {
      streamingProductDir = join(root, "streaming-product");
      multiProjectProductDir = join(root, "multi-project-product");
      symlinkedMultiProjectProductDir = join(root, "multi-project-product-link");
      markerlessProductDir = join(root, "markerless-product");
      customVitestProductDir = join(root, "custom-vitest-product");
      await Promise.all([
        mkdir(streamingProductDir, { recursive: true }),
        mkdir(multiProjectProductDir, { recursive: true }),
        mkdir(markerlessProductDir, { recursive: true }),
        mkdir(customVitestProductDir, { recursive: true }),
      ]);

      streamingTestFile = await stageMixedVitestProduct(streamingProductDir);
      await writeFile(join(streamingProductDir, TYPESCRIPT_MARKER), "{}");
      await stageDistinguishableProductVitest(customVitestProductDir);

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
      await symlink(await realpath(multiProjectProductDir), symlinkedMultiProjectProductDir, "dir");

      workspaceRoot = root;
    } catch (error) {
      await removeTempDir(root).catch(() => {});
      throw error;
    }
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    if (workspaceRoot !== undefined) await removeTempDir(workspaceRoot).catch(() => {});
  });

  it("excludes node files across inline l1 and l2 projects and exits zero for passing tests when run with excludedNodePaths", async () => {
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
  });

  it("exits non-zero and reports failed for the missing-import test alongside passed for the passing test without exclusion", async () => {
    const mixedWithoutExclusion = await typescriptTestingLanguage.runTests(
      {
        productDir: multiProjectProductDir,
        testPaths: [excludedL1Path, includedL1Path],
        excludedNodePaths: [],
      },
      productRootedCommandRunner(),
    );

    expect(mixedWithoutExclusion.invoked).toBe(true);
    assert(mixedWithoutExclusion.invoked);
    expect(mixedWithoutExclusion.exitCode).not.toBe(0);
    expect(mixedWithoutExclusion.pathVerdicts).toEqual([
      { testPath: excludedL1Path, verdict: TEST_PATH_VERDICT.FAILED },
      { testPath: includedL1Path, verdict: TEST_PATH_VERDICT.PASSED },
    ]);
  });

  it("invokes vitest with the independent exclusion flag and only included paths under spx test passing", async () => {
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
    expect(invokedArgs).toContain(oracleTypescriptExcludeFlag(excludedNodePath));
    expect(invokedArgs).toContain(includedL1Path);
    expect(invokedArgs).toContain(includedL2Path);
    expect(invokedArgs).not.toContain(excludedL1Path);
    expect(invokedArgs).not.toContain(excludedL2Path);
  });

  it("reports the verdict of a test path when the product directory is reached through a real symbolic link", async () => {
    const linked = await typescriptTestingLanguage.runTests(
      {
        productDir: symlinkedMultiProjectProductDir,
        testPaths: [includedL1Path],
        excludedNodePaths: [],
      },
      productRootedCommandRunner(),
    );

    expect(linked.invoked).toBe(true);
    assert(linked.invoked);
    expect(linked.exitCode).toBe(0);
    expect(linked.pathVerdicts).toEqual([{ testPath: includedL1Path, verdict: TEST_PATH_VERDICT.PASSED }]);
  });

  it("gates runs on the real tsconfig.json marker file when no detection override is supplied", async () => {
    const presentCalls: string[] = [];
    const present = await typescriptTestingLanguage.runTests(
      { productDir: multiProjectProductDir, testPaths: [includedL1Path], excludedNodePaths: [] },
      {
        runCommand: async (command) => {
          presentCalls.push(command);
          return { exitCode: 0 };
        },
        readReport: async () => JSON.stringify({ testResults: [] }),
        removeReport: async () => {},
      },
    );

    expect(present.invoked).toBe(true);
    expect(presentCalls).toHaveLength(1);

    const absentCalls: string[] = [];
    const absent = await typescriptTestingLanguage.runTests(
      { productDir: markerlessProductDir, testPaths: [includedL1Path], excludedNodePaths: [] },
      {
        runCommand: async (command) => {
          absentCalls.push(command);
          return { exitCode: 0 };
        },
      },
    );

    expect(absent).toEqual({ invoked: false });
    expect(absentCalls).toHaveLength(0);

    const sink = createRecordingEvidenceSink();
    const streamingRun = testingRegistry.languages.find(
      (language) => language.name === EXPECTED_TYPESCRIPT_LANGUAGE_NAME,
    )?.runTestsStreaming;
    expect(streamingRun).toBeDefined();
    if (streamingRun === undefined) return;
    const absentStreaming = await streamingRun(
      { productDir: markerlessProductDir, testPaths: [streamingTestFile] },
      { sink },
    );

    expect(absentStreaming).toEqual({ invoked: false });
    expect(sink.scopes).toEqual([]);
    expect(sink.findings).toEqual([]);
  });

  it("starts the Vitest Node API installed in the product directory rather than the harness install", async () => {
    const sink = createRecordingEvidenceSink();
    const streamingRun = testingRegistry.languages.find(
      (language) => language.name === EXPECTED_TYPESCRIPT_LANGUAGE_NAME,
    )?.runTestsStreaming;
    expect(streamingRun).toBeDefined();
    if (streamingRun === undefined) return;
    const invocation = await streamingRun(
      { productDir: customVitestProductDir, testPaths: [customSentinelPath] },
      { sink },
    );

    expect(invocation).toEqual({ invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.PASSED });
    expect(sink.scopes).toEqual([{ moduleId: customSentinelPath }]);
    expect(sink.findings).toEqual([]);
  });

  it("resolves the default vitest starter and streams evidence when driven with only a sink", async () => {
    const exitCodeBeforeRun = process.exitCode;
    const sink = createRecordingEvidenceSink();

    const streamingRun = testingRegistry.languages.find(
      (language) => language.name === EXPECTED_TYPESCRIPT_LANGUAGE_NAME,
    )?.runTestsStreaming;
    expect(streamingRun).toBeDefined();
    if (streamingRun === undefined) return;
    const invocation = await streamingRun(
      { productDir: streamingProductDir, testPaths: [streamingTestFile] },
      { sink },
    );

    const expectedModuleId = await realpath(join(streamingProductDir, streamingTestFile));
    expect(sink.scopes).toHaveLength(1);
    expect(sink.scopes[0]?.moduleId).toBe(expectedModuleId);
    expect(sink.findings).toHaveLength(1);
    expect(sink.findings[0]?.moduleId).toBe(expectedModuleId);
    expect(sink.findings[0]?.testName).toBe(EXPECTED_MIXED_FIXTURE_FAILING_CASE);
    expect(sink.findings[0]?.errors.length).toBeGreaterThan(0);
    expect(sink.findings[0]?.errors.some((message) => message.trim().length > 0)).toBe(true);
    expect(invocation).toEqual({ invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.FAILED });
    expect(process.exitCode).toBe(exitCodeBeforeRun);
  });
});
