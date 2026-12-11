import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { runTestsCommand } from "@/commands/test";
import { CONFIG_FILENAMES } from "@/config/index";
import type { GitDependencies } from "@/lib/git/root";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { TESTING_CONFIG_FIELDS, TESTING_SECTION } from "@/test/config";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { testingRegistry } from "@/test/registry";
import { VALIDATION_PATHS_SUBSECTION, VALIDATION_SECTION } from "@/validation/config/descriptor";
import { arbitraryDomainLiteral, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import { withTestingTempProductDir, writeTestFileFixture } from "@testing/harnesses/testing/harness";
import { createRecordingCommandRunner } from "@testing/harnesses/testing/typescript-recording-runner";

function invokedArgs(
  runner: { readonly calls: ReadonlyArray<{ readonly args: readonly string[] }> },
): readonly string[] {
  return runner.calls.flatMap((call) => call.args);
}

function gitIdentityStub(): GitDependencies {
  return {
    execa: async () => ({ exitCode: 0, stdout: sampleLiteralTestValue(arbitraryDomainLiteral()), stderr: "" }),
  };
}

async function writeMixedDomainConfig(
  productDir: string,
  validationOnlyNode: string,
  includedNode: string,
): Promise<void> {
  await writeFile(
    join(productDir, CONFIG_FILENAMES.json),
    JSON.stringify({
      [VALIDATION_SECTION]: {
        [VALIDATION_PATHS_SUBSECTION]: {
          include: [validationOnlyNode],
          exclude: [includedNode],
        },
      },
      [TESTING_SECTION]: {
        [TESTING_CONFIG_FIELDS.PASSING_SCOPE]: {
          include: [includedNode],
        },
      },
    }),
  );
}

describe("Compliance L2: domain path filter isolation across test command", () => {
  it("test passing scope does not inherit validate domain path filters", async () => {
    const [includedNodeName, excludedNodeName] = sampleGeneratedValue(TEST_DISPATCH_GENERATOR.distinctNodePaths());
    const includedNode = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${includedNodeName}`;
    const excludedNode = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/${excludedNodeName}`;
    const includedTestFile = sampleGeneratedValue(
      TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, includedNodeName),
    );
    const excludedByTestingTestFile = sampleGeneratedValue(
      TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, excludedNodeName),
    );
    const runner = createRecordingCommandRunner({ present: true, exitCode: 0 });

    await withTestingTempProductDir(async (productDir) => {
      await writeTestFileFixture(productDir, includedTestFile);
      await writeTestFileFixture(productDir, excludedByTestingTestFile);
      await writeMixedDomainConfig(productDir, excludedNode, includedNode);

      await runTestsCommand(
        { productDir, passing: true },
        { registry: testingRegistry, runnerDepsFor: () => runner, git: gitIdentityStub() },
      );

      expect(invokedArgs(runner)).toContain(includedTestFile);
      expect(invokedArgs(runner)).not.toContain(excludedByTestingTestFile);
    });
  });
});
