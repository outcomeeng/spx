import { describe, expect, it } from "vitest";

import { runTestsCommand } from "@/commands/test";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { testingRegistry } from "@/test/registry";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import { arbitrarySpecTreeTestStem } from "@testing/generators/testing/runner-paths";
import {
  sampleTypescriptRunnerValue,
  TYPESCRIPT_RUNNER_TEST_GENERATOR,
} from "@testing/generators/testing/typescript-runner";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";
import { withInMemoryTestingProduct } from "@testing/harnesses/testing/in-memory-product";
import {
  createRecordingCommandRunner,
  generatedTestPathForPattern,
  oracleTypescriptExcludeFlag,
} from "@testing/harnesses/testing/typescript-recording-runner";
import {
  EXPECTED_TYPESCRIPT_LANGUAGE_NAME,
  EXPECTED_TYPESCRIPT_SHARD_STRATUM_SUFFIXES,
} from "@testing/harnesses/testing/typescript-stratum-oracle";

describe("typescript test runner file matching and exclusion flags", () => {
  it("declares every spec-defined TypeScript test-file pattern", () => {
    expect(typescriptTestingLanguage.testFilePatterns).toEqual([
      "*.test.ts",
      "*.test.tsx",
    ]);
  });

  it.each(["*.test.ts", "*.test.tsx"])(
    "routes registered test-file pattern %s through spx test",
    async (pattern) => {
      const testPath = generatedTestPathForPattern(pattern);
      const runner = createRecordingCommandRunner({ present: true, exitCode: 0 });
      expect(
        typescriptTestingLanguage.matchesTestFile(testPath),
      ).toBe(true);
      await withInMemoryTestingProduct(async (product) => {
        await product.writeTestFile(testPath);

        await runTestsCommand(
          { requireExecution: true, productDir: product.productDir, passing: false },
          product.commandDeps(runner),
        );

        expect(runner.calls.flatMap((call) => call.args)).toContain(testPath);
      });
    },
  );

  it("does not match files outside the TypeScript test-file patterns", () => {
    assertProperty(
      TYPESCRIPT_RUNNER_TEST_GENERATOR.nonTestFilePath(),
      (filePath) => {
        expect(typescriptTestingLanguage.matchesTestFile(filePath)).toBe(false);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it.each(
    sampleTypescriptRunnerValue(
      TYPESCRIPT_RUNNER_TEST_GENERATOR.nodePathPair(),
    ),
  )(
    "maps excluded node %s to the independent CLI flag oracle",
    async (nodePath) => {
      const includedNodePath = sampleDispatchValue(
        TEST_DISPATCH_GENERATOR.distinctNodePaths(),
      ).find((candidate) => candidate !== nodePath);
      expect(includedNodePath).toBeDefined();
      if (includedNodePath === undefined) return;
      const excludedTestPath = sampleDispatchValue(
        TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodePath),
      );
      const includedTestPath = sampleDispatchValue(
        TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, includedNodePath),
      );
      const runner = createRecordingCommandRunner({ present: true, exitCode: 0 });

      await withInMemoryTestingProduct(async (product) => {
        await product.writeTestFile(excludedTestPath);
        await product.writeTestFile(includedTestPath);
        await product.writeTestingConfig({
          exclude: [`${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${nodePath}`],
        });

        await runTestsCommand(
          { requireExecution: true, productDir: product.productDir, passing: true },
          product.commandDeps(runner),
        );

        const expectedFlag = oracleTypescriptExcludeFlag(nodePath);
        expect(runner.calls.flatMap((call) => call.args).filter((arg) => arg === expectedFlag)).toHaveLength(1);
      });
    },
  );

  it.each(EXPECTED_TYPESCRIPT_SHARD_STRATUM_SUFFIXES)(
    "classifies a generated test path ending in %s into shard stratum %s",
    (suffix, expectedStratum) => {
      const descriptor = testingRegistry.languages.find(
        (language) => language.name === EXPECTED_TYPESCRIPT_LANGUAGE_NAME,
      );
      expect(descriptor?.shardStratum).toBeDefined();
      const stem = sampleGeneratedValue(arbitrarySpecTreeTestStem());
      expect(descriptor?.shardStratum?.(`${stem}${suffix}`)).toBe(expectedStratum);
    },
  );
});
