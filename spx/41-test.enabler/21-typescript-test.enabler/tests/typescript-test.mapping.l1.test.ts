import { describe, expect, it } from "vitest";

import { runTestsCommand } from "@/commands/test";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import {
  sampleTypescriptRunnerValue,
  TYPESCRIPT_RUNNER_TEST_GENERATOR,
} from "@testing/generators/testing/typescript-runner";
import { withInMemoryTestingProduct } from "@testing/harnesses/testing/in-memory-product";
import {
  createRecordingCommandRunner,
  generatedTestPathForPattern,
  oracleTypescriptExcludeFlag,
} from "@testing/harnesses/testing/typescript-recording-runner";
import { EXPECTED_TYPESCRIPT_DEFAULT_SHARD_STRATUM } from "@testing/harnesses/testing/typescript-stratum-oracle";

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

        expect(runner.calls.flatMap((call) => call.args)).toContain(
          oracleTypescriptExcludeFlag(nodePath),
        );
      });
    },
  );

  it.each([
    ["spx/10-foo.enabler/tests/foo.l1.test.ts", "l1"],
    ["spx/10-foo.enabler/tests/foo.l1.test.tsx", "l1"],
    ["spx/10-foo.enabler/tests/foo.l2.test.ts", "l2"],
    ["spx/10-foo.enabler/tests/foo.l2.test.tsx", "l2"],
    ["spx/10-foo.enabler/tests/foo.l3.test.ts", EXPECTED_TYPESCRIPT_DEFAULT_SHARD_STRATUM],
    ["spx/10-foo.enabler/tests/foo.test.ts", EXPECTED_TYPESCRIPT_DEFAULT_SHARD_STRATUM],
    ["spx/10-foo.enabler/tests/foo.test.tsx", EXPECTED_TYPESCRIPT_DEFAULT_SHARD_STRATUM],
  ])("classifies %s into shard stratum %s", (filePath, expectedStratum) => {
    expect(typescriptTestingLanguage.shardStratum?.(filePath)).toBe(expectedStratum);
  });
});
