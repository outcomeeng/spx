import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { currentStalenessInputs, runTestsCommand, TEST_RESULT_KIND } from "@/commands/test";
import { SUCCESS_EXIT_CODE } from "@/domains/test";
import {
  getCurrentBranch,
  getHeadSha,
  GIT_CURRENT_BRANCH_ARGS,
  GIT_HEAD_SHA_ARGS,
  GIT_ROOT_COMMAND,
  GIT_STATUS_PORCELAIN_ARGS,
  type GitDependencies,
} from "@/lib/git/root";
import { STATE_STORE_SCOPE_PATH } from "@/lib/state-store";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { testingRegistry } from "@/test/registry";
import { extractStalenessInputs, isStalenessMatch, readTestingRuns, type TestRunState } from "@/test/run-state";
import { arbitraryDomainLiteral, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import { sampleTestRunStateValue, TEST_RUN_STATE_TEST_GENERATOR } from "@testing/generators/testing/run-state";
import { GIT_TEST_CONFIG, GIT_TEST_SUBCOMMANDS, runGit } from "@testing/harnesses/git-test-constants";
import { withTestingTempProductDir } from "@testing/harnesses/testing/harness";
import { withInMemoryTestingProduct } from "@testing/harnesses/testing/in-memory-product";
import { createRecordingCommandRunner } from "@testing/harnesses/testing/typescript-recording-runner";
import { realVerifyGitDependencies } from "@testing/harnesses/verify/repository";

interface ObservedBoundaryOutcome {
  readonly state: TestRunState;
  readonly freshBeforeChange: boolean;
  readonly freshAfterChange: boolean;
}

function fixedSequenceClock(dates: readonly Date[]): () => Date {
  let index = 0;
  return () => {
    const selected = dates[Math.min(index, dates.length - 1)];
    index += 1;
    return selected;
  };
}

function argsEqual(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function scriptedGitAnswers(branchName: string, headSha: string): GitDependencies {
  return {
    execa: async (_command, args) => {
      if (argsEqual(args, GIT_CURRENT_BRANCH_ARGS)) {
        return { exitCode: SUCCESS_EXIT_CODE, stdout: branchName, stderr: "" };
      }
      if (argsEqual(args, GIT_HEAD_SHA_ARGS)) {
        return { exitCode: SUCCESS_EXIT_CODE, stdout: headSha, stderr: "" };
      }
      if (argsEqual(args, GIT_STATUS_PORCELAIN_ARGS)) {
        return { exitCode: SUCCESS_EXIT_CODE, stdout: "", stderr: "" };
      }
      throw new Error(`Unexpected git invocation: git ${args.join(" ")}`);
    },
  };
}

async function writeDiskFile(productDir: string, relativePath: string, content: string): Promise<void> {
  const absolute = join(productDir, relativePath);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, content);
}

describe("last-run evidence real boundary", () => {
  it("reads back identical recorded fields and staleness verdicts in memory and in a temporary git repository", async () => {
    const [nodeA, nodeB] = sampleDispatchValue(TEST_DISPATCH_GENERATOR.distinctNodePaths());
    const fileA = sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodeA));
    const fileB = sampleDispatchValue(TEST_DISPATCH_GENERATOR.testFileUnder(typescriptTestingLanguage, nodeB));
    const initialContentA = sampleLiteralTestValue(arbitraryDomainLiteral());
    const initialContentB = sampleLiteralTestValue(arbitraryDomainLiteral());
    let changedContentA = sampleLiteralTestValue(arbitraryDomainLiteral());
    while (changedContentA === initialContentA) {
      changedContentA = sampleLiteralTestValue(arbitraryDomainLiteral());
    }
    const commitMessage = sampleLiteralTestValue(arbitraryDomainLiteral());
    const startedDate = sampleTestRunStateValue(TEST_RUN_STATE_TEST_GENERATOR.timestampDate());
    const completedDate = new Date(startedDate.getTime() + 1);
    const clockDates = [startedDate, completedDate] as const;

    let realBranchName = "";
    let realHeadSha = "";
    let realOutcome: ObservedBoundaryOutcome | undefined;

    await withTestingTempProductDir(async (productDir) => {
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.INIT]);
      await runGit(productDir, [GIT_ROOT_COMMAND.CONFIG, GIT_TEST_CONFIG.EMAIL_KEY, GIT_TEST_CONFIG.EMAIL]);
      await runGit(productDir, [GIT_ROOT_COMMAND.CONFIG, GIT_TEST_CONFIG.USER_NAME_KEY, GIT_TEST_CONFIG.USER_NAME]);
      await writeFile(join(productDir, GIT_TEST_CONFIG.GITIGNORE_FILE), `${STATE_STORE_SCOPE_PATH.SPX_DIR}/\n`);
      await writeDiskFile(productDir, fileA, initialContentA);
      await writeDiskFile(productDir, fileB, initialContentB);
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, "."]);
      await runGit(productDir, [GIT_TEST_SUBCOMMANDS.COMMIT, "-m", commitMessage]);

      const realGit = realVerifyGitDependencies();
      const resolvedBranch = await getCurrentBranch(productDir, realGit);
      const resolvedHead = await getHeadSha(productDir, realGit);
      if (resolvedBranch === null || resolvedHead === null) {
        throw new Error("Expected temporary git repository to resolve branch and head SHA");
      }
      realBranchName = resolvedBranch;
      realHeadSha = resolvedHead;

      const realRunner = createRecordingCommandRunner({ present: true, exitCode: SUCCESS_EXIT_CODE });
      const executed = await runTestsCommand(
        { productDir, passing: false, requireExecution: true },
        {
          registry: testingRegistry,
          runnerDepsFor: () => realRunner,
          git: realGit,
          now: fixedSequenceClock(clockDates),
        },
      );
      expect(executed.kind).toBe(TEST_RESULT_KIND.EXECUTED);

      const runsBefore = await readTestingRuns(productDir);
      expect(runsBefore.ok).toBe(true);
      if (!runsBefore.ok) throw new Error(runsBefore.error);
      expect(runsBefore.value.terminalRuns).toHaveLength(1);
      const recordedBefore = runsBefore.value.terminalRuns[0].state;
      const coveredPaths = recordedBefore.runnerOutcomes.flatMap((outcome) => outcome.testPaths);
      const stalenessBefore = await currentStalenessInputs(productDir, coveredPaths, {
        registry: testingRegistry,
      });

      await writeDiskFile(productDir, fileA, changedContentA);

      const runsAfter = await readTestingRuns(productDir);
      expect(runsAfter.ok).toBe(true);
      if (!runsAfter.ok) throw new Error(runsAfter.error);
      expect(runsAfter.value.terminalRuns).toHaveLength(1);
      const stalenessAfter = await currentStalenessInputs(productDir, coveredPaths, {
        registry: testingRegistry,
      });

      realOutcome = {
        state: recordedBefore,
        freshBeforeChange: isStalenessMatch(extractStalenessInputs(recordedBefore), stalenessBefore),
        freshAfterChange: isStalenessMatch(extractStalenessInputs(recordedBefore), stalenessAfter),
      };
    });

    let memoryOutcome: ObservedBoundaryOutcome | undefined;

    await withInMemoryTestingProduct(async (product) => {
      await product.writeTestFile(fileA, initialContentA);
      await product.writeTestFile(fileB, initialContentB);

      const memoryRunner = createRecordingCommandRunner({ present: true, exitCode: SUCCESS_EXIT_CODE });
      const executed = await runTestsCommand(
        { productDir: product.productDir, passing: false, requireExecution: true },
        product.commandDeps(memoryRunner, {
          git: scriptedGitAnswers(realBranchName, realHeadSha),
          now: fixedSequenceClock(clockDates),
        }),
      );
      expect(executed.kind).toBe(TEST_RESULT_KIND.EXECUTED);

      const runsBefore = await readTestingRuns(product.productDir, { fs: product.fs });
      expect(runsBefore.ok).toBe(true);
      if (!runsBefore.ok) throw new Error(runsBefore.error);
      expect(runsBefore.value.terminalRuns).toHaveLength(1);
      const recordedBefore = runsBefore.value.terminalRuns[0].state;
      const coveredPaths = recordedBefore.runnerOutcomes.flatMap((outcome) => outcome.testPaths);
      const stalenessBefore = await currentStalenessInputs(product.productDir, coveredPaths, {
        fs: product.fs,
        files: product.files,
        registry: testingRegistry,
      });

      await product.writeTestFile(fileA, changedContentA);

      const runsAfter = await readTestingRuns(product.productDir, { fs: product.fs });
      expect(runsAfter.ok).toBe(true);
      if (!runsAfter.ok) throw new Error(runsAfter.error);
      expect(runsAfter.value.terminalRuns).toHaveLength(1);
      const stalenessAfter = await currentStalenessInputs(product.productDir, coveredPaths, {
        fs: product.fs,
        files: product.files,
        registry: testingRegistry,
      });

      memoryOutcome = {
        state: recordedBefore,
        freshBeforeChange: isStalenessMatch(extractStalenessInputs(recordedBefore), stalenessBefore),
        freshAfterChange: isStalenessMatch(extractStalenessInputs(recordedBefore), stalenessAfter),
      };
    });

    expect(realOutcome).toBeDefined();
    expect(memoryOutcome).toBeDefined();
    expect(memoryOutcome?.state).toEqual(realOutcome?.state);
    expect(realOutcome?.freshBeforeChange).toBe(true);
    expect(memoryOutcome?.freshBeforeChange).toBe(true);
    expect(realOutcome?.freshAfterChange).toBe(false);
    expect(memoryOutcome?.freshAfterChange).toBe(false);
  });
});
