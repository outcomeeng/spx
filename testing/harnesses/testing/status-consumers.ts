/**
 * Harness that records testing evidence the way the product records it and hands back the production
 * status resolvers that read it, so evidence reaches the status path's own consumers of the
 * language-neutral evidence contract rather than the contract's functions in isolation.
 *
 * @module testing/harnesses/testing/status-consumers
 */
import { appendJournalEvent, type JournalStreamSink, openJournalRun, sealJournalRun } from "@/commands/journal/runtime";
import { createNodeOutcomeResolver } from "@/commands/spec/node-outcome-resolver";
import { createNodeStatusResolvers } from "@/commands/spec/node-status-resolvers";
import { currentStalenessInputs } from "@/commands/test";
import {
  buildAppendEvent,
  buildRunContextEvent,
  TEST_PAYLOAD_FIELD,
  VERIFY_APPEND_EVENT_TYPE,
  VERIFY_DRIVE_MODE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import type { NodeOutcomeResolver, NodeReadPathResolver } from "@/lib/node-status";
import { resolveVerificationBranchSlug } from "@/lib/state-store";
import { testingRegistry } from "@/test/registry";
import {
  createTestRunFile,
  formatTestRunTimestamp,
  type TestRunnerOutcome,
  type TestRunState,
  writeTerminalTestRunState,
} from "@/test/run-state";
import { NODE_STATUS_TEST_GENERATOR } from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { sampleTestRunStateValue, TEST_RUN_STATE_TEST_GENERATOR } from "@testing/generators/testing/run-state";
import { currentMethodologyConfig, withPinnedNodeRepository } from "@testing/harnesses/node-status/node-status";
import { withInMemoryTestingProduct } from "@testing/harnesses/testing/in-memory-product";

const RUN_CLOCK_ORIGIN_MS = Date.UTC(2026, 0, 1);
const RUN_CLOCK_STEP_MS = 1_000;

const NOOP_JOURNAL_STREAM_SINK: JournalStreamSink = {
  emit: async () => undefined,
};

/** Records terminal test runs in a product directory and answers the production outcome resolver over them. */
export interface RecordedTestRuns {
  /** Record one terminal run whose runner outcomes are `outcomes`; a later record supersedes an earlier one it covers. */
  record(outcomes: readonly TestRunnerOutcome[]): Promise<void>;
  /** The production node-outcome resolver, built fresh over the runs recorded so far. */
  resolverOverRecordedRuns(): NodeOutcomeResolver;
}

/**
 * Materialize `evidencePaths` as test files in an in-memory product directory and hand back a recorder
 * of terminal runs over them. Each run carries the staleness inputs the product computes for its
 * covered paths, so the production resolver treats it as fresh.
 */
export function withRecordedTestRuns(
  evidencePaths: readonly string[],
  callback: (runs: RecordedTestRuns) => Promise<void>,
): Promise<void> {
  return withInMemoryTestingProduct(async (product) => {
    const { productDir, fs, files } = product;
    for (const evidencePath of evidencePaths) await product.writeTestFile(evidencePath);
    let recorded = 0;
    await callback({
      record: async (outcomes) => {
        const covered = outcomes.flatMap((outcome) => outcome.testPaths);
        const inputs = await currentStalenessInputs(productDir, covered, { fs, files, registry: testingRegistry });
        const base = sampleTestRunStateValue(TEST_RUN_STATE_TEST_GENERATOR.testRunState());
        recorded += 1;
        const moment = formatTestRunTimestamp(new Date(RUN_CLOCK_ORIGIN_MS + recorded * RUN_CLOCK_STEP_MS));
        const state: TestRunState = {
          ...base,
          ...inputs,
          runnerOutcomes: outcomes,
          startedAt: moment,
          completedAt: moment,
        };
        const file = await createTestRunFile(productDir, { fs });
        if (!file.ok) throw new Error(file.error);
        const written = await writeTerminalTestRunState(file.value.runFilePath, state, { fs });
        if (!written.ok) throw new Error(written.error);
      },
      resolverOverRecordedRuns: () => createNodeOutcomeResolver({ productDir, registry: testingRegistry, fs, files }),
    });
  });
}

/** The production read-path resolver over a sealed test journal, with the paths the journal recorded for each module. */
export interface RecordedReadPaths {
  readonly resolveReadPaths: NodeReadPathResolver;
  /** The product-relative paths every recorded module read, all unchanged since the run's head commit. */
  readonly reportedReadPaths: readonly string[];
}

/**
 * Commit an in-memory node repository, seal a test run journal in it that records `evidencePaths` as modules each
 * reading the repository's committed source files, and hand back the production read-path resolver.
 */
export function withRecordedReadPaths(
  evidencePaths: readonly string[],
  callback: (read: RecordedReadPaths) => Promise<void>,
): Promise<void> {
  const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
  return withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
    const { productDir, files } = repository.env;
    const journalFs = repository.stateFiles;
    const branchSlug = await resolveVerificationBranchSlug({ cwd: productDir, isGitRepo: true, git: repository.git });
    const at = sampleTestRunStateValue(TEST_RUN_STATE_TEST_GENERATOR.timestampDate());
    const opened = await openJournalRun(
      { productDir, branchSlug, type: VERIFY_VERIFICATION_TYPE.TEST },
      { fs: journalFs },
    );
    if (!opened.ok) throw new Error(opened.error);
    const { ref } = opened.value;
    const events = [
      buildRunContextEvent({
        runToken: ref.runToken,
        driveMode: VERIFY_DRIVE_MODE.SPX,
        headCommit: repository.commit,
        at,
      }),
      ...evidencePaths.map((evidencePath) =>
        buildAppendEvent({
          eventType: VERIFY_APPEND_EVENT_TYPE.SCOPE,
          idempotencyKey: evidencePath,
          payload: {
            [TEST_PAYLOAD_FIELD.MODULE_ID]: evidencePath,
            [TEST_PAYLOAD_FIELD.READ_PATHS]: [...repository.subjectPaths],
          },
          at,
        })
      ),
    ];
    for (const event of events) {
      const appended = await appendJournalEvent(ref, event, NOOP_JOURNAL_STREAM_SINK, { fs: journalFs });
      if (!appended.ok) throw new Error(appended.error);
    }
    const sealed = await sealJournalRun(ref, { fs: journalFs });
    if (!sealed.ok) throw new Error(sealed.error);
    const { resolveReadPaths } = createNodeStatusResolvers({
      productDir,
      registry: testingRegistry,
      git: repository.git,
      files,
      fs: journalFs,
      journalFs,
    });
    await callback({ resolveReadPaths, reportedReadPaths: repository.subjectPaths });
  });
}
