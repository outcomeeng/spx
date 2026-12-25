import { join } from "node:path";

import {
  RECORDED_RUN_UNSATISFIED_REASON,
  runTestsCommand,
  TEST_RESULT_KIND,
  type TestCommandDependencies,
  type TestsCommandResult,
} from "@/commands/test";
import type { TestingCliDependencies } from "@/interfaces/cli/test";
import {
  GIT_CURRENT_BRANCH_ARGS,
  GIT_HEAD_SHA_ARGS,
  GIT_STATUS_PORCELAIN_ARGS,
  type GitDependencies,
} from "@/lib/git/root";
import { compareAsciiStrings, hasErrorCode } from "@/lib/state-store";
import type { TargetSelection } from "@/lib/test-targeting";
import {
  createTestRunFile,
  formatTestRunTimestamp,
  TEST_RUN_STATE_STATUS,
  TESTING_RUN_STATE_ERROR_CODE,
  testingRunsDir,
  writeTerminalTestRunState,
} from "@/test/run-state";
import { sampleTestRunStateValue, TEST_RUN_STATE_TEST_GENERATOR } from "@testing/generators/testing/run-state";
import { createDelegatingStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import {
  createInMemoryTestingProduct,
  type InMemoryTestingProduct,
} from "@testing/harnesses/testing/in-memory-product";
import { SIMULATED_REPORT } from "@testing/harnesses/testing/simulated-report";
import {
  createRecordingCommandRunner,
  type RecordingCommandRunner,
} from "@testing/harnesses/testing/typescript-recording-runner";

const UNTRACKED_FILENAME = "untracked-change.txt";
const FILE_ENCODING = "utf8";
const PASSING_RUNNER_EXIT_CODE = 0;
const FAILING_RUNNER_EXIT_CODE = 1;
const GIT_UNRESOLVED_EXIT_CODE = 128;
const CLOCK_STEP_MILLIS = 1000;

interface MutableGitState {
  branchName: string;
  headSha: string;
  dirty: boolean;
}

/** An in-memory checkout holding one committed test file, with scripted git answers. */
export interface RecordedRunRepository {
  readonly productDir: string;
  readonly testFile: string;
  readonly product: InMemoryTestingProduct;
  readonly deps: TestCommandDependencies;
  /** The strictly increasing clock `deps` records runs by. */
  readonly now: () => Date;
  /** The recording runner every dispatch through `deps` reaches; its calls show whether a runner was invoked. */
  readonly runner: RecordingCommandRunner;
  /** Advances the scripted head commit and marks the worktree clean. */
  readonly advanceCommit: () => void;
  /** Marks the scripted worktree dirty. */
  readonly markDirty: () => void;
}

/**
 * The states a request's recorded runs can be in while none of them satisfies the request. The failed,
 * interrupted, incomplete, and partial-coverage members are the states the evidence-reuse rule names;
 * the remaining members are the further conditions under which a recorded passed run is not reused.
 */
export const UNSATISFIED_REQUEST_CASE = {
  NO_RECORDED_RUN: RECORDED_RUN_UNSATISFIED_REASON.NO_COVERING_RUN,
  PARTIAL_COVERAGE: "partial-coverage",
  FAILED_RUN: TEST_RUN_STATE_STATUS.FAILED,
  INTERRUPTED_RUN: TEST_RUN_STATE_STATUS.INTERRUPTED,
  INCOMPLETE_RUN: "incomplete-run",
  FILE_NOT_PASSED: RECORDED_RUN_UNSATISFIED_REASON.FILE_NOT_PASSED,
  GIT_IDENTITY_UNRESOLVED: RECORDED_RUN_UNSATISFIED_REASON.GIT_IDENTITY_UNRESOLVED,
  HEAD_DIFFERS: RECORDED_RUN_UNSATISFIED_REASON.HEAD_DIFFERS,
  WORKTREE_DIRTY: RECORDED_RUN_UNSATISFIED_REASON.WORKTREE_DIRTY,
  STALE_RUN: RECORDED_RUN_UNSATISFIED_REASON.STALE,
} as const;

export type UnsatisfiedRequestCase = (typeof UNSATISFIED_REQUEST_CASE)[keyof typeof UNSATISFIED_REQUEST_CASE];

/** Run file name to run file content for every file under the run directory. */
export type RunDirectorySnapshot = ReadonlyMap<string, string>;

function argsMatch(actual: readonly string[], expected: readonly string[]): boolean {
  return actual.length === expected.length && actual.every((arg, index) => arg === expected[index]);
}

function nextDistinctHeadSha(current: string): string {
  let candidate = sampleTestRunStateValue(TEST_RUN_STATE_TEST_GENERATOR.headSha());
  while (candidate === current) {
    candidate = sampleTestRunStateValue(TEST_RUN_STATE_TEST_GENERATOR.headSha());
  }
  return candidate;
}

function createScriptedGitDependencies(state: MutableGitState): GitDependencies {
  return {
    execa: async (_command, args) => {
      if (argsMatch(args, GIT_CURRENT_BRANCH_ARGS)) {
        return { exitCode: PASSING_RUNNER_EXIT_CODE, stdout: state.branchName, stderr: "" };
      }
      if (argsMatch(args, GIT_HEAD_SHA_ARGS)) {
        return { exitCode: PASSING_RUNNER_EXIT_CODE, stdout: state.headSha, stderr: "" };
      }
      if (argsMatch(args, GIT_STATUS_PORCELAIN_ARGS)) {
        return {
          exitCode: PASSING_RUNNER_EXIT_CODE,
          stdout: state.dirty ? `?? ${UNTRACKED_FILENAME}\n` : "",
          stderr: "",
        };
      }
      throw new Error(`Unexpected git invocation in recorded-run harness: git ${args.join(" ")}`);
    },
  };
}

/** Provides an in-memory checkout that holds `testFile` committed at its scripted head. */
export async function withRecordedRunRepository(
  testFile: string,
  callback: (repository: RecordedRunRepository) => Promise<void>,
): Promise<void> {
  const product = await createInMemoryTestingProduct();
  await product.writeTestFile(testFile, "");
  const gitState: MutableGitState = {
    branchName: sampleTestRunStateValue(TEST_RUN_STATE_TEST_GENERATOR.branchName()),
    headSha: sampleTestRunStateValue(TEST_RUN_STATE_TEST_GENERATOR.headSha()),
    dirty: false,
  };
  const runner = createRecordingCommandRunner({ present: true, exitCode: PASSING_RUNNER_EXIT_CODE });
  const now = strictlyIncreasingClock();
  const git = createScriptedGitDependencies(gitState);
  await callback({
    productDir: product.productDir,
    testFile,
    product,
    deps: product.commandDeps(runner, { git, now }),
    now,
    runner,
    advanceCommit: () => {
      gitState.headSha = nextDistinctHeadSha(gitState.headSha);
      gitState.dirty = false;
    },
    markDirty: () => {
      gitState.dirty = true;
    },
  });
}

// Successive runs recorded within one millisecond would tie on their timestamps and fall back
// to the random run-file-name order, so each clock reading advances past the previous one.
function strictlyIncreasingClock(): () => Date {
  let millis = Date.now();
  return () => {
    millis += CLOCK_STEP_MILLIS;
    return new Date(millis);
  };
}

/** Commits one more empty test file, so a later recorded run covers it beside the repository's test file. */
export async function commitAdditionalTestFile(repository: RecordedRunRepository, testFile: string): Promise<void> {
  await repository.product.writeTestFile(testFile, "");
  repository.advanceCommit();
}

/** Executes the checkout's tests through the command, which records one passed run. */
export async function recordPassedRun(
  repository: RecordedRunRepository,
  targets?: TargetSelection,
): Promise<TestsCommandResult> {
  return await runTestsCommand(
    { productDir: repository.productDir, passing: false, targets, requireExecution: true },
    repository.deps,
  );
}

/**
 * The testing CLI's dependencies wired to the real command over the repository's recording runner,
 * so an invocation through the CLI reaches the same dispatch a caller's does.
 */
export function recordedRunCliDependencies(repository: RecordedRunRepository): TestingCliDependencies {
  const run: TestingCliDependencies["runTests"] = (productDir, passing, targets, changed, requireExecution) =>
    runTestsCommand({ productDir, passing, targets, changed, requireExecution }, repository.deps);
  return {
    resolveProductDir: () => Promise.resolve(repository.productDir),
    runTests: run,
    runAgentTests: run,
    writeStdout: () => undefined,
    writeWarning: () => undefined,
    setExitCode: () => undefined,
    exit: () => {
      throw new Error("Unexpected testing CLI process exit in recorded run fixture");
    },
  };
}

/** Records one run in which the runner exits non-zero, so the run's status is `failed`. */
async function recordFailedRun(repository: RecordedRunRepository): Promise<void> {
  const failing = createRecordingCommandRunner({ present: true, exitCode: FAILING_RUNNER_EXIT_CODE });
  await runTestsCommand(
    { productDir: repository.productDir, passing: false, requireExecution: true },
    { ...repository.deps, runnerDepsFor: () => failing },
  );
}

/** Records one run that passes while the runner's report omits every test file, so each file's verdict is `not-run`. */
async function recordRunWithOmittedVerdicts(repository: RecordedRunRepository): Promise<void> {
  const omitting = createRecordingCommandRunner({
    present: true,
    exitCode: PASSING_RUNNER_EXIT_CODE,
    report: SIMULATED_REPORT.MISSING,
  });
  await runTestsCommand(
    { productDir: repository.productDir, passing: false, requireExecution: true },
    { ...repository.deps, runnerDepsFor: () => omitting },
  );
}

/** Records a run that executed the selection and ended `interrupted`, later than every run recorded before it. */
async function recordInterruptedRun(repository: RecordedRunRepository): Promise<void> {
  const executed = await recordPassedRun(repository);
  if (executed.kind !== TEST_RESULT_KIND.EXECUTED) throw new Error("Expected the required execution to run");
  const runFile = await createTestRunFile(repository.productDir, {
    fs: repository.product.fs,
    now: repository.now,
  });
  if (!runFile.ok) throw new Error(runFile.error);
  const written = await writeTerminalTestRunState(
    runFile.value.runFilePath,
    {
      ...executed.recorded,
      startedAt: runFile.value.startedAt,
      completedAt: formatTestRunTimestamp(repository.now()),
      status: TEST_RUN_STATE_STATUS.INTERRUPTED,
    },
    { fs: repository.product.fs },
  );
  if (!written.ok) throw new Error(written.error);
}

/** Leaves a run file that no terminal state was ever written to, as a run that ended before it completed. */
async function recordIncompleteRun(repository: RecordedRunRepository): Promise<void> {
  const runFile = await createTestRunFile(repository.productDir, {
    fs: repository.product.fs,
    now: repository.now,
  });
  if (!runFile.ok) throw new Error(runFile.error);
}

/** Records one passed run per file, so each file is covered by a run and no run covers both. */
async function recordPassedRunPerFile(
  repository: RecordedRunRepository,
  additionalFile: string,
): Promise<void> {
  await commitAdditionalTestFile(repository, additionalFile);
  for (const operand of [repository.testFile, additionalFile]) {
    await recordPassedRun(repository, { operands: [operand], recursive: false });
  }
}

function unresolvedGitDependencies(): GitDependencies {
  return { execa: async () => ({ exitCode: GIT_UNRESOLVED_EXIT_CODE, stdout: "", stderr: "" }) };
}

/** Changes the test file's content while the scripted git state still reports a clean worktree. */
async function changeTestFileHiddenFromGit(repository: RecordedRunRepository, content: string): Promise<void> {
  await repository.product.writeTestFile(repository.testFile, content);
}

/**
 * Brings the checkout to the one state in which the recorded runs fail to satisfy a request for the
 * checkout's test files in the stated way alone, and returns the dependencies the request runs under.
 * `additionalFile` is a second test file, committed only where the state needs one.
 */
export async function arrangeUnsatisfiedRequest(
  repository: RecordedRunRepository,
  unsatisfiedCase: UnsatisfiedRequestCase,
  changedContent: string,
  additionalFile: string,
): Promise<TestCommandDependencies> {
  switch (unsatisfiedCase) {
    case UNSATISFIED_REQUEST_CASE.NO_RECORDED_RUN:
      return repository.deps;
    case UNSATISFIED_REQUEST_CASE.PARTIAL_COVERAGE:
      await recordPassedRunPerFile(repository, additionalFile);
      return repository.deps;
    // A passed run precedes the failed, interrupted, and omitted-verdict run, so the later covering
    // run alone decides the request and the earlier passed run never stands in for it.
    case UNSATISFIED_REQUEST_CASE.FAILED_RUN:
      await recordPassedRun(repository);
      await recordFailedRun(repository);
      return repository.deps;
    case UNSATISFIED_REQUEST_CASE.INTERRUPTED_RUN:
      await recordInterruptedRun(repository);
      return repository.deps;
    case UNSATISFIED_REQUEST_CASE.INCOMPLETE_RUN:
      await recordIncompleteRun(repository);
      return repository.deps;
    case UNSATISFIED_REQUEST_CASE.FILE_NOT_PASSED:
      await recordPassedRun(repository);
      await recordRunWithOmittedVerdicts(repository);
      return repository.deps;
    case UNSATISFIED_REQUEST_CASE.GIT_IDENTITY_UNRESOLVED:
      await recordPassedRun(repository);
      return { ...repository.deps, git: unresolvedGitDependencies() };
    case UNSATISFIED_REQUEST_CASE.HEAD_DIFFERS:
      await recordPassedRun(repository);
      await commitWithoutFileChange(repository);
      return repository.deps;
    case UNSATISFIED_REQUEST_CASE.WORKTREE_DIRTY:
      await recordPassedRun(repository);
      await leaveUntrackedFile(repository);
      return repository.deps;
    case UNSATISFIED_REQUEST_CASE.STALE_RUN:
      await recordPassedRun(repository);
      await changeTestFileHiddenFromGit(repository, changedContent);
      return repository.deps;
  }
}

/** Leaves an untracked, git-visible file in the worktree. */
export async function leaveUntrackedFile(repository: RecordedRunRepository): Promise<void> {
  await repository.product.writeFile(UNTRACKED_FILENAME, "");
  repository.markDirty();
}

/** Commits a content change to the test file, moving the head commit. */
export async function commitTestFileChange(repository: RecordedRunRepository, content: string): Promise<void> {
  await repository.product.writeTestFile(repository.testFile, content);
  repository.advanceCommit();
}

/** Moves the head commit without changing any file, so no file the four staleness digests read changes. */
export function commitWithoutFileChange(repository: RecordedRunRepository): Promise<void> {
  repository.advanceCommit();
  return Promise.resolve();
}

/**
 * Returns the dependencies of a request during which `lateFile` appears in the spec tree once the
 * request first reads the recorded runs, which follows the discovery that selected the request's files.
 * The scripted worktree stays clean for the request. A second discovery within the request lists the
 * file; a single discovery never does.
 */
export function arrangeLateArrivingTestFile(
  repository: RecordedRunRepository,
  lateFile: string,
): Promise<TestCommandDependencies> {
  const runsDir = testingRunsDir(repository.productDir);
  let arrived = false;
  return Promise.resolve({
    ...repository.deps,
    fs: createDelegatingStateStoreFileSystem(repository.product.fs, {
      readdir: async (path, options) => {
        if (!arrived && path === runsDir) {
          arrived = true;
          await repository.product.writeTestFile(lateFile, "");
        }
        return await repository.product.fs.readdir(path, options);
      },
    }),
  });
}

/** Reads every file under the run directory, keyed by file name; a run directory not yet created holds none. */
export async function snapshotRunDirectory(repository: RecordedRunRepository): Promise<RunDirectorySnapshot> {
  const runsDir = testingRunsDir(repository.productDir);
  const dirents = await repository.product.fs.readdir(runsDir, { withFileTypes: true }).catch((error: unknown) => {
    if (hasErrorCode(error, TESTING_RUN_STATE_ERROR_CODE.NOT_FOUND)) return [];
    throw error;
  });
  const names = dirents.filter((entry) => entry.isFile()).map((entry) => entry.name).sort(compareAsciiStrings);
  const entries = await Promise.all(
    names.map(async (name) =>
      [name, await repository.product.fs.readFile(join(runsDir, name), FILE_ENCODING)] as const
    ),
  );
  return new Map(entries);
}
