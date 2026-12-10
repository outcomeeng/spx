/**
 * Harness that records sealed `test` run journals the way a verification run records them, so the production
 * status resolvers read a journal rather than a double of one.
 *
 * @module testing/harnesses/testing/status-journal
 */
import { join } from "node:path";

import { appendJournalEvent, openJournalRun, sealJournalRun } from "@/commands/journal/runtime";
import { createNodeStatusResolvers, type NodeStatusResolvers } from "@/commands/spec/node-status-resolvers";
import { JOURNAL_RUN_STATE_STATUS, type JournalRunStateStatus } from "@/domains/journal/run-state";
import {
  buildAppendEvent,
  buildRunContextEvent,
  buildTerminalEvent,
  TEST_PAYLOAD_FIELD,
  VERIFY_APPEND_EVENT_TYPE,
  VERIFY_DRIVE_MODE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { resolveVerificationBranchSlug } from "@/lib/state-store";
import type { TestFinding, TestScopeUnit } from "@/test/languages/types";
import { testingRegistry } from "@/test/registry";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { NODE_STATUS_TEST_GENERATOR } from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import {
  currentMethodologyConfig,
  type PinnedNodeRepository,
  withPinnedNodeRepository,
} from "@testing/harnesses/node-status/node-status";
import { type JournalStore, UNWATCHED_SINK } from "@testing/harnesses/node-status/sealed-audit-journal";
import type { StatusProductProvider } from "@testing/harnesses/node-status/status-product";

/** What a sealed `test` run journal records: the commit it judged, the modules it covered, the findings, and how it ended. */
export interface TestJournalRecord {
  /** The head commit the run recorded; absent when the run recorded none. */
  readonly headCommit: string | undefined;
  readonly scopes: readonly TestScopeUnit[];
  readonly findings: readonly TestFinding[];
  readonly terminalStatus: JournalRunStateStatus;
  /** The moment the run opened, which orders it among the product's runs. */
  readonly at: Date;
}

/** The store a repository's runs record in. */
export function journalStoreOf({ env, git, stateFiles }: PinnedNodeRepository): JournalStore {
  return { productDir: env.productDir, git, files: stateFiles };
}

/** A branch scope slug other than the one checked out in the repository. */
export function otherBranchSlug(): string {
  return sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.branchSlug());
}

/** Record `journal` as one sealed `test` run in the store, under `branchSlug` or the branch checked out there. */
export async function recordSealedTestJournal(
  { productDir, git, files }: JournalStore,
  journal: TestJournalRecord,
  branchSlug?: string,
): Promise<void> {
  const scopeSlug = branchSlug ?? await resolveVerificationBranchSlug({ cwd: productDir, isGitRepo: true, git });
  const opened = await openJournalRun(
    { productDir, branchSlug: scopeSlug, type: VERIFY_VERIFICATION_TYPE.TEST },
    { now: () => journal.at, fs: files },
  );
  if (!opened.ok) throw new Error(opened.error);
  const { ref } = opened.value;
  const events = [
    buildRunContextEvent({
      runToken: ref.runToken,
      driveMode: VERIFY_DRIVE_MODE.SPX,
      ...(journal.headCommit === undefined ? {} : { headCommit: journal.headCommit }),
      at: journal.at,
    }),
    ...journal.scopes.map((scope) =>
      buildAppendEvent({
        eventType: VERIFY_APPEND_EVENT_TYPE.SCOPE,
        idempotencyKey: scope.moduleId,
        payload: {
          [TEST_PAYLOAD_FIELD.MODULE_ID]: scope.moduleId,
          ...(scope.readPaths === undefined ? {} : { [TEST_PAYLOAD_FIELD.READ_PATHS]: [...scope.readPaths] }),
        },
        at: journal.at,
      })
    ),
    ...journal.findings.map((finding) =>
      buildAppendEvent({
        eventType: VERIFY_APPEND_EVENT_TYPE.FINDING,
        idempotencyKey: `${finding.moduleId}:${finding.testName}`,
        payload: {
          [TEST_PAYLOAD_FIELD.MODULE_ID]: finding.moduleId,
          [TEST_PAYLOAD_FIELD.TEST_NAME]: finding.testName,
          [TEST_PAYLOAD_FIELD.ERRORS]: [...finding.errors],
        },
        at: journal.at,
      })
    ),
    buildTerminalEvent({ runToken: ref.runToken, terminalStatus: journal.terminalStatus, at: journal.at }),
  ];
  for (const event of events) {
    const appended = await appendJournalEvent(ref, event, UNWATCHED_SINK, { fs: files });
    if (!appended.ok) throw new Error(appended.error);
  }
  const sealed = await sealJournalRun(ref, { fs: files });
  if (!sealed.ok) throw new Error(sealed.error);
}

/** The terminal status a run that passed seals with. */
export const PASSED_TERMINAL_STATUS: JournalRunStateStatus = JOURNAL_RUN_STATE_STATUS.PASSED;

const NODE_RECORD_CLOCK_ORIGIN_MS = Date.UTC(2026, 0, 1);
const NODE_RECORD_CLOCK_STEP_MS = 1_000;

/** A committed single-node repository with the production status resolvers over the journals recorded in it. */
export interface JournaledNode {
  readonly repository: PinnedNodeRepository;
  readonly resolvers: NodeStatusResolvers;
  /** The module identity a run reports for a product-relative test path: the absolute path. */
  moduleIdOf(testPath: string): string;
  /** A failing case in the module of `testPath`, its name and messages drawn from a generator. */
  failingCaseIn(testPath: string): TestFinding;
  /** Record one sealed `test` run, later than every run recorded before it, in `branchSlug` or the checked-out branch's scope. */
  record(journal: Omit<TestJournalRecord, "at">, branchSlug?: string): Promise<void>;
}

/**
 * Commit a node repository whose spec links two tests, and hand back the production status resolvers
 * together with a recorder of sealed `test` run journals in it.
 */
export function withJournaledNode(
  callback: (node: JournaledNode) => Promise<void>,
  withProduct?: StatusProductProvider,
): Promise<void> {
  const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
  return withPinnedNodeRepository(
    fixture,
    currentMethodologyConfig(),
    async (repository) => {
      const { env: { files, productDir }, git, stateFiles } = repository;
      let recorded = 0;
      const moduleIdOf = (testPath: string): string => join(productDir, testPath);
      await callback({
        repository,
        resolvers: createNodeStatusResolvers({
          productDir,
          registry: testingRegistry,
          git,
          files,
          fs: stateFiles,
          journalFs: stateFiles,
          processEnv: {},
        }),
        moduleIdOf,
        failingCaseIn: (testPath) => ({
          moduleId: moduleIdOf(testPath),
          testName: sampleGeneratedValue(arbitraryDomainLiteral()),
          errors: [sampleGeneratedValue(arbitraryDomainLiteral())],
        }),
        record: (journal, branchSlug) => {
          recorded += 1;
          return recordSealedTestJournal(journalStoreOf(repository), {
            ...journal,
            at: new Date(NODE_RECORD_CLOCK_ORIGIN_MS + recorded * NODE_RECORD_CLOCK_STEP_MS),
          }, branchSlug);
        },
      });
    },
    undefined,
    withProduct,
  );
}
