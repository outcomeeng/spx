/**
 * The spx-driven verification executor core.
 *
 * The executor drives a verification type's deterministic runner over a scope and records the run
 * only through the verify recorder lifecycle operations.
 * Within one invocation it opens a run in spx drive mode, backs the streaming runner's evidence sink
 * with the recorder's scope-append and finding-append operations behind a single-writer queue, maps
 * the runner's terminal status onto the recorder terminal-status vocabulary through a total function,
 * and finishes and seals the run — constructing no journal event and performing no journal I/O
 * itself. The runner and recorder operations arrive through injected parameters, so the executor
 * names no language and verifies against controlled implementations.
 */
import { JOURNAL_RUN_STATE_STATUS, type JournalRunStateStatus } from "@/domains/journal/run-state";
import type { RunLocator } from "@/domains/verify/verify";
import {
  JOURNAL_RUN_TERMINAL_STATUS,
  type JournalRunInvocation,
  type JournalRunRequest,
  type JournalRunTerminalStatus,
  type JournalStreamRunDependencies,
  type TestFinding,
  type TestRunEvidenceSink,
  type TestScopeUnit,
} from "@/test/languages/types";

/**
 * A verification type's streaming runner: drives a run over a scope, streaming per-module scope and
 * per-failing-case findings into the injected sink and yielding the run's terminal status. The
 * executor reaches one of these through the verification type's registry without naming a language.
 */
export interface JournalStreamingRunner {
  runTestsStreaming(
    request: JournalRunRequest,
    deps: JournalStreamRunDependencies,
  ): Promise<JournalRunInvocation>;
}

/**
 * The verify recorder lifecycle operations the executor composes to record an spx-driven run. Each
 * operation records through the verify recorder; the executor constructs
 * no journal event of its own.
 */
export interface ExecutorRecorderOperations {
  /** Opens a run in spx drive mode over the scope, returning its locator. */
  open(request: ExecutorRunRequest): Promise<RunLocator>;
  /** Records one inspected test module as run scope. */
  appendScope(run: RunLocator, unit: TestScopeUnit): Promise<void>;
  /** Records one failing test case as a run finding. */
  appendFinding(run: RunLocator, finding: TestFinding): Promise<void>;
  /** Records terminal completion with the run's terminal status and seals the run. */
  finish(run: RunLocator, terminalStatus: JournalRunStateStatus): Promise<void>;
}

/** The scope an spx-driven run covers: the verification type, the run scope, and the runner's inputs. */
export interface ExecutorRunRequest {
  readonly verificationType: string;
  readonly scopeType: string;
  readonly scope: string;
  readonly productDir: string;
  readonly testPaths: readonly string[];
  /** When true and `testPaths` is empty (e.g. an empty shard partition), skip the runner and seal `passed`. */
  readonly skipRunnerWhenEmpty?: boolean;
}

/** The executor's dependencies: the verification-type→runner resolver and the recorder operations it composes. */
export interface ExecutorDependencies {
  readonly resolveRunner: (verificationType: string) => JournalStreamingRunner | undefined;
  readonly recorder: ExecutorRecorderOperations;
}

/** The product directory a runner searched and found no runner in. */
export interface UnresolvedRunner {
  readonly productDir: string;
}

/**
 * The outcome of an spx-driven run: an unsupported verification type opens no run, otherwise the run
 * executes and yields its locator and the terminal status the executor recorded. A run whose product
 * directory supplied no runner seals `interrupted` and, when no other language streamed, names the
 * directory searched, so a caller distinguishes it from a run detection gated out and from a run that
 * started and failed.
 */
export type ExecutorRunResult =
  | { readonly executed: false }
  | {
    readonly executed: true;
    readonly run: RunLocator;
    readonly terminalStatus: JournalRunStateStatus;
    readonly unresolvedRunner?: UnresolvedRunner;
  };

/**
 * Map a runner's terminal status onto the recorder terminal-status vocabulary through a total,
 * information-preserving function. The runner reports `passed`, `failed`, or `interrupted`; the
 * recorder shares those three, so each maps to exactly one recorder status and a deterministic test
 * pass records as `passed` rather than routing through the agentic `approved` disposition.
 */
const RUNNER_TO_RECORDER_STATUS: Readonly<Record<JournalRunTerminalStatus, JournalRunStateStatus>> = {
  [JOURNAL_RUN_TERMINAL_STATUS.PASSED]: JOURNAL_RUN_STATE_STATUS.PASSED,
  [JOURNAL_RUN_TERMINAL_STATUS.FAILED]: JOURNAL_RUN_STATE_STATUS.FAILED,
  [JOURNAL_RUN_TERMINAL_STATUS.INTERRUPTED]: JOURNAL_RUN_STATE_STATUS.INTERRUPTED,
};

/** The recorder terminal status a gated-out or unresolved-runner run seals with: the runner completed no work. */
const GATED_OUT_TERMINAL_STATUS: JournalRunStateStatus = JOURNAL_RUN_STATE_STATUS.INTERRUPTED;

export function recorderTerminalStatusFor(status: JournalRunTerminalStatus): JournalRunStateStatus {
  return RUNNER_TO_RECORDER_STATUS[status];
}

/**
 * Settles the queue tail after a rejected append: the outcome of the previous append is the previous
 * caller's to observe, never the queue's, so the tail always fulfils and the next append always runs.
 */
const settle = (): void => undefined;

/**
 * A single-writer sink over the recorder's append operations: each append starts once the previous
 * append has settled, in arrival order, and each caller observes its own append's outcome. The
 * recorder dedups a repeated idempotency key and validates each finding against the scope recorded
 * before it by reading the run's history ahead of every append, which holds for one sequential
 * driver only, while a runner reporting from parallel workers fires appends that overlap; the
 * executor is the run's driver, so this is where that premise is kept true. Sequence allocation is
 * the journal's, resolved beneath the recorder even under contention, so the queue protects the
 * recorder's checks, never the sequence. A rejected append rejects its own caller and leaves the
 * queue running, so one refused unit neither hides behind a neighbour nor blocks the units queued
 * after it.
 */
function createSingleWriterSink(sink: TestRunEvidenceSink): TestRunEvidenceSink {
  let tail: Promise<void> = Promise.resolve();
  const enqueue = (append: () => void | Promise<void>): Promise<void> => {
    const turn = tail.then(append);
    tail = turn.catch(settle);
    return turn;
  };
  return {
    appendScope: (unit) => enqueue(() => sink.appendScope(unit)),
    appendFinding: (finding) => enqueue(() => sink.appendFinding(finding)),
  };
}

/**
 * Execute a verification run: resolve the type's runner, open a run in spx drive mode, drive the
 * runner while streaming its scope and findings into the run through the recorder, and finish the
 * run with the mapped terminal status. An unsupported verification type opens no run.
 */
export async function executeVerificationRun(
  request: ExecutorRunRequest,
  deps: ExecutorDependencies,
): Promise<ExecutorRunResult> {
  const runner = deps.resolveRunner(request.verificationType);
  if (runner === undefined) return { executed: false };

  const run = await deps.recorder.open(request);
  if (request.skipRunnerWhenEmpty === true && request.testPaths.length === 0) {
    await deps.recorder.finish(run, JOURNAL_RUN_STATE_STATUS.PASSED);
    return { executed: true, run, terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED };
  }
  const sink = createSingleWriterSink({
    appendScope: (unit) => deps.recorder.appendScope(run, unit),
    appendFinding: (finding) => deps.recorder.appendFinding(run, finding),
  });
  let invocation: JournalRunInvocation;
  try {
    invocation = await runner.runTestsStreaming(
      { productDir: request.productDir, testPaths: request.testPaths },
      { sink },
    );
  } catch (failure) {
    // The executor owns the open-stream-seal lifecycle, so a runner failure finishes the opened run
    // interrupted before the failure surfaces rather than leaving an unsealed run behind. The seal is
    // best-effort: a finish failure during cleanup (a degraded recorder) must not mask the runner
    // failure the caller needs, so it is contained here and the original failure is what surfaces.
    try {
      await deps.recorder.finish(run, GATED_OUT_TERMINAL_STATUS);
    } catch {
      // A degraded recorder cannot seal the run; the runner failure remains the surfaced error.
    }
    throw failure;
  }
  const terminalStatus = invocation.invoked
    ? recorderTerminalStatusFor(invocation.terminalStatus)
    : GATED_OUT_TERMINAL_STATUS;
  await deps.recorder.finish(run, terminalStatus);
  const unresolvedRunner = unresolvedRunnerOf(invocation);
  return unresolvedRunner === undefined
    ? { executed: true, run, terminalStatus }
    : { executed: true, run, terminalStatus, unresolvedRunner };
}

/** The unresolved-runner outcome an invocation carries, or `undefined` for a gated-out or invoked run. */
function unresolvedRunnerOf(invocation: JournalRunInvocation): UnresolvedRunner | undefined {
  return !invocation.invoked && "unresolvedRunner" in invocation ? invocation.unresolvedRunner : undefined;
}
