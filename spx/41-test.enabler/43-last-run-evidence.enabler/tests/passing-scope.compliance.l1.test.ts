import { describe, expect, it } from "vitest";

import { runTestsCommand } from "@/commands/test";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { TESTING_CONFIG_FIELDS, testingConfigDescriptor } from "@/test/config";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { readTestingRuns, testingRunsDir } from "@/test/run-state";
import { arbitraryDomainLiteral, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import { sampleTestRunStateValue, TEST_RUN_STATE_TEST_GENERATOR } from "@testing/generators/testing/run-state";
import { createStaticGitDeps, withInMemoryTestingProduct } from "@testing/harnesses/testing/in-memory-product";
import { createRecordingCommandRunner } from "@testing/harnesses/testing/typescript-recording-runner";

function invokedArgs(
  runner: { readonly calls: ReadonlyArray<{ readonly args: readonly string[] }> },
): readonly string[] {
  return runner.calls.flatMap((call) => call.args);
}

function resolvePassingScope(sectionValue: unknown): unknown {
  const result = testingConfigDescriptor.validate(sectionValue);
  if (!result.ok) throw new Error(result.error);
  return result.value.passingScope;
}

describe("passing scope is policy from config, never inferred from last-run state", () => {
  it("ALWAYS: stale or deleted state never changes the config-derived passing scope applied by `spx test passing`", async () => {
    const [excludedNode, includedNode] = sampleDispatchValue(TEST_DISPATCH_GENERATOR.distinctNodePaths());
    const excludedFile = sampleDispatchValue(
      TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, excludedNode),
    );
    const includedFile = sampleDispatchValue(
      TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, includedNode),
    );
    const excludedScope = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${excludedNode}`;
    const sectionValue = {
      [TESTING_CONFIG_FIELDS.PASSING_SCOPE]: { exclude: [excludedScope] },
    };
    const passingScopeBefore = resolvePassingScope(sectionValue);

    const runFileName = sampleTestRunStateValue(TEST_RUN_STATE_TEST_GENERATOR.runFileName());
    const state = sampleTestRunStateValue(TEST_RUN_STATE_TEST_GENERATOR.testRunState());

    await withInMemoryTestingProduct(async (product) => {
      const { productDir, fs } = product;
      const git = createStaticGitDeps(sampleLiteralTestValue(arbitraryDomainLiteral()));
      await product.writeTestingStateFile(runFileName, JSON.stringify(state));
      await product.writeTestFile(excludedFile);
      await product.writeTestFile(includedFile);
      await product.writeTestingConfig({ exclude: [excludedScope] });

      const withState = await readTestingRuns(productDir, { fs });
      expect(withState.ok).toBe(true);
      if (!withState.ok) throw new Error(withState.error);
      expect(withState.value.terminalRuns.length).toBe(1);
      expect(resolvePassingScope(sectionValue)).toEqual(passingScopeBefore);

      const withStateRunner = createRecordingCommandRunner({ present: true, exitCode: 0 });
      await runTestsCommand({ productDir, passing: true }, product.commandDeps(withStateRunner, { git }));
      expect(invokedArgs(withStateRunner)).not.toContain(excludedFile);
      expect(invokedArgs(withStateRunner)).toContain(includedFile);

      await fs.rm(testingRunsDir(productDir), { recursive: true, force: true });

      const afterDelete = await readTestingRuns(productDir, { fs });
      expect(afterDelete.ok).toBe(true);
      if (!afterDelete.ok) throw new Error(afterDelete.error);
      expect(afterDelete.value.terminalRuns.length).toBe(0);
      expect(resolvePassingScope(sectionValue)).toEqual(passingScopeBefore);

      const afterDeleteRunner = createRecordingCommandRunner({ present: true, exitCode: 0 });
      await runTestsCommand({ productDir, passing: true }, product.commandDeps(afterDeleteRunner, { git }));
      expect(invokedArgs(afterDeleteRunner)).not.toContain(excludedFile);
      expect(invokedArgs(afterDeleteRunner)).toContain(includedFile);
    });
  });
});
