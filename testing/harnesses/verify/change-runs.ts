/**
 * The change-runs repository: the production verify lifecycle, listing, and run comparison bound to
 * one repository over an injected git runner and file system, so the same operations run against an
 * in-memory repository at level 1 and a real repository at level 2.
 *
 * @module harnesses/verify/change-runs
 */

import { join } from "node:path";

import {
  verifyChangeRunsCommand,
  type VerifyChangeRunsDeps,
  verifyRunComparisonCommand,
} from "@/commands/verify/change-runs";
import {
  VERIFY_CLI_EXIT_CODE,
  verifyAppendFindingCommand,
  verifyAppendScopeCommand,
  type VerifyCliDeps,
  verifyFinishCommand,
  verifyRenderCommand,
  type VerifyRenderReport,
  verifyStartCommand,
  type VerifyStartReport,
  verifyStatusCommand,
  type VerifyStatusReport,
} from "@/commands/verify/cli";
import type { CliCommandResult } from "@/config/types";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import type { VerifyChangeRunsReport, VerifyRunComparisonReport } from "@/domains/verify/change-runs";
import {
  VERIFY_DRIVE_MODE,
  VERIFY_INPUT_SOURCE,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERB,
  VERIFY_VERIFICATION_TYPE,
  type VerifyDriveMode,
  verifyInputRecordPath,
  type VerifyScopeType,
  type VerifyVerificationType,
} from "@/domains/verify/verify";
import type { JsonValue } from "@/lib/agent-run-journal";
import { detectGitCommonDirProductRoot, getHeadSha, type GitDependencies } from "@/lib/git/root";
import { resolveVerificationBranchSlug, type StateStoreFileSystem } from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import type {
  ChangeRunsScenario,
  RunComparisonFile,
  RunComparisonScenario,
} from "@testing/generators/verify/change-runs";
import { type FindingWithKey, REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { sampleVerifyTestValue, type TerminalCase, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import { createRecordingStreamSink, reviewMetadataFor } from "@testing/harnesses/verify/harness";
import { IN_MEMORY_DEFAULT_BRANCH, inMemoryRealpath } from "@testing/harnesses/verify/in-memory-repository";
import { createScriptedRepository } from "@testing/harnesses/verify/scripted-repository";

/** The directory of the main checkout under the root that holds it and every linked worktree. */
export const CHANGE_RUNS_MAIN_CHECKOUT_DIRECTORY = "product";
/** The message of the commit that adds the scenario's file; the file holds it as its content. */
export const CHANGE_RUNS_HEAD_COMMIT_MESSAGE = "Add the verified file";
/** The message of each commit that commits the files a run comparison judges. */
export const CHANGE_RUNS_COMMIT_FILES_MESSAGE = "Commit files a run comparison judges";
const BASE_COMMIT_MESSAGE = "Initialize verify repository fixture";

/**
 * A run a test started: the selectors `start` received, the drive mode it was opened with, the run
 * token it reported, the checkout it ran in, and the branch scope its journal and recorded input
 * live under.
 */
export interface StartedChangeRun {
  readonly runToken: string;
  readonly verificationType: VerifyVerificationType;
  readonly driveMode: VerifyDriveMode;
  readonly scopeType: VerifyScopeType;
  readonly scope: string;
  readonly change?: string;
  readonly cwd: string;
  readonly branchSlug: string;
}

/**
 * Which run to start: its verification type and scope type, the Change it serves, the checkout to
 * start it from, the drive mode `start` records — caller-driven unless spx opens the run itself —
 * and, for a changeset scope, the commit the range ends at, the repository's head commit unless named.
 */
export interface ChangeRunRequest {
  readonly verificationType: VerifyVerificationType;
  readonly scopeType: VerifyScopeType;
  readonly driveMode?: VerifyDriveMode;
  readonly change?: string;
  readonly cwd?: string;
  readonly changesetHead?: string;
}

/**
 * A repository with a base commit and a head commit that adds the scenario's file, whose main checkout
 * has a branch checked out at the head commit: its git runner and file system, and the operations that
 * change it.
 */
export interface ChangeRunsWorld {
  readonly productDir: string;
  readonly git: GitDependencies;
  readonly fs: StateStoreFileSystem;
  readonly realpath?: (path: string) => Promise<string>;
  readonly baseCommit: string;
  readonly headCommit: string;
  checkoutNewBranch(branch: string): Promise<void>;
  detachHead(): Promise<void>;
  renameBranch(from: string, to: string): Promise<void>;
  /** Add a linked worktree at `directory` beside the main checkout, on a new `branch` at the head commit; returns its root. */
  addWorktree(directory: string, branch: string): Promise<string>;
  /** Write each file into the main checkout, commit them on its checked-out branch, and return the new commit. */
  commitFiles(files: readonly RunComparisonFile[]): Promise<string>;
}

/**
 * A repository with a base commit and a head commit that adds the scenario's file, plus the lifecycle
 * operations a listing or run-comparison test drives. Every operation runs the production verify
 * commands and returns their results or handles.
 */
export interface ChangeRunsRepository {
  readonly productDir: string;
  readonly baseCommit: string;
  readonly headCommit: string;
  readonly filePath: string;
  checkoutNewBranch(branch: string): Promise<void>;
  detachHead(): Promise<void>;
  renameBranch(from: string, to: string): Promise<void>;
  addWorktree(directory: string, branch: string): Promise<string>;
  /** Write each file into the main checkout, commit them on its checked-out branch, and return the new commit. */
  commitFiles(files: readonly RunComparisonFile[]): Promise<string>;
  startRun(request: ChangeRunRequest): Promise<StartedChangeRun>;
  /** Record `payload` as the run's scope evidence through the production `scope add` operation. */
  appendScope(run: StartedChangeRun, payload: JsonValue): Promise<void>;
  /** Record the judgment that holds `findings`, naming the run's Change, then each finding. */
  appendFindings(run: StartedChangeRun, findings: readonly FindingWithKey[]): Promise<void>;
  /** Record the scope evidence `terminalCase` names, when it names one, then finish the run with it. */
  finish(run: StartedChangeRun, terminalCase: TerminalCase): Promise<void>;
  status(run: StartedChangeRun): Promise<VerifyStatusReport>;
  render(run: StartedChangeRun): Promise<VerifyRenderReport>;
  /** Delete the run's recorded-input sidecar from the store, leaving its journal untouched. */
  removeRecordedInput(run: StartedChangeRun): Promise<void>;
  listChangeRuns(change: string, cwd?: string): Promise<CliCommandResult>;
  /** Compare two started runs of `change` through the production run-comparison command, from the main checkout. */
  compareRuns(change: string, first: StartedChangeRun, second: StartedChangeRun): Promise<CliCommandResult>;
}

function requireOk(result: CliCommandResult, operation: string): CliCommandResult {
  if (result.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`change-runs harness: ${operation} failed: ${result.output}`);
  }
  return result;
}

/** The change-runs repository over `world`, whose head commit adds `scenario.filePath`. */
export function createChangeRunsRepository(world: ChangeRunsWorld, scenario: ChangeRunsScenario): ChangeRunsRepository {
  const { productDir, baseCommit, headCommit, git, fs } = world;
  const inputContent = JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload()));
  const idempotencyKey = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey());
  const lifecycleDeps = (cwd: string, driveMode: VerifyDriveMode): VerifyCliDeps => ({
    cwd,
    driveMode,
    git,
    processEnv: {},
    fs,
    ...(world.realpath === undefined ? {} : { realpath: world.realpath }),
    readInputSource: async () => new TextEncoder().encode(inputContent),
    readPayloadSource: (source: string) => Promise.resolve(source),
    journalBinding: { localSink: createRecordingStreamSink().sink },
  });
  const listingDeps = (cwd: string): VerifyChangeRunsDeps => ({ cwd, git, fs });
  const lifecycleSelectors = (run: StartedChangeRun) => ({
    verificationType: run.verificationType,
    scopeType: run.scopeType,
    scope: run.scope,
    run: run.runToken,
  });
  const scopeFor = (scopeType: VerifyScopeType, changesetHead: string): string =>
    scopeType === VERIFY_SCOPE_TYPE.CHANGESET
      ? `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${changesetHead}`
      : scenario.filePath;
  /**
   * The branch slug `start` files a run under when started from `cwd` with no branch override: the
   * slug of the checked-out branch, or of the detached head's commit.
   */
  const branchSlugAt = async (cwd: string): Promise<string> => {
    if ((await getHeadSha(cwd, git)) === null) throw new Error(`change-runs harness: no HEAD commit at ${cwd}`);
    return resolveVerificationBranchSlug({ cwd, isGitRepo: true, git });
  };

  const repository: ChangeRunsRepository = {
    productDir,
    baseCommit,
    headCommit,
    filePath: scenario.filePath,
    checkoutNewBranch: (branch) => world.checkoutNewBranch(branch),
    detachHead: () => world.detachHead(),
    renameBranch: (from, to) => world.renameBranch(from, to),
    addWorktree: (directory, branch) => world.addWorktree(directory, branch),
    commitFiles: (files) => world.commitFiles(files),
    startRun: async (request) => {
      const cwd = request.cwd ?? productDir;
      const driveMode = request.driveMode ?? VERIFY_DRIVE_MODE.CALLER;
      const scope = scopeFor(request.scopeType, request.changesetHead ?? headCommit);
      const branchSlug = await branchSlugAt(cwd);
      const started = requireOk(
        await verifyStartCommand(
          {
            verificationType: request.verificationType,
            scopeType: request.scopeType,
            scope,
            input: VERIFY_INPUT_SOURCE.STDIN,
            ...(request.change === undefined ? {} : { change: request.change }),
          },
          lifecycleDeps(cwd, driveMode),
        ),
        VERIFY_VERB.START,
      );
      return {
        runToken: (JSON.parse(started.output) as VerifyStartReport).runToken,
        verificationType: request.verificationType,
        driveMode,
        scopeType: request.scopeType,
        scope,
        ...(request.change === undefined ? {} : { change: request.change }),
        cwd,
        branchSlug,
      };
    },
    appendScope: async (run, payload) => {
      requireOk(
        await verifyAppendScopeCommand(
          { ...lifecycleSelectors(run), payload: JSON.stringify(payload), idempotencyKey },
          lifecycleDeps(run.cwd, run.driveMode),
        ),
        VERIFY_VERB.APPEND_SCOPE,
      );
    },
    appendFindings: async (run, findings) => {
      const judged = findings.map((entry) => entry.judged);
      const judgment = sampleVerifyTestValue(REVIEW_TEST_GENERATOR.judgment(judged, run.change));
      await repository.appendScope(run, judgment as unknown as JsonValue);
      for (const entry of findings) {
        requireOk(
          await verifyAppendFindingCommand(
            {
              ...lifecycleSelectors(run),
              payload: JSON.stringify(entry.finding),
              idempotencyKey: entry.idempotencyKey,
            },
            lifecycleDeps(run.cwd, run.driveMode),
          ),
          VERIFY_VERB.APPEND_FINDING,
        );
      }
    },
    finish: async (run, { payload, terminalStatus, terminalMetadata }) => {
      if (payload !== undefined) await repository.appendScope(run, payload);
      requireOk(
        await verifyFinishCommand(
          {
            ...lifecycleSelectors(run),
            terminalStatus,
            ...(terminalMetadata === undefined ? {} : { terminalMetadata: JSON.stringify(terminalMetadata) }),
          },
          lifecycleDeps(run.cwd, run.driveMode),
        ),
        VERIFY_VERB.FINISH,
      );
    },
    status: async (run) => {
      const status = requireOk(
        await verifyStatusCommand(lifecycleSelectors(run), lifecycleDeps(run.cwd, run.driveMode)),
        VERIFY_VERB.STATUS,
      );
      return JSON.parse(status.output) as VerifyStatusReport;
    },
    render: async (run) => {
      const rendered = requireOk(
        await verifyRenderCommand(lifecycleSelectors(run), lifecycleDeps(run.cwd, run.driveMode)),
        VERIFY_VERB.RENDER,
      );
      return JSON.parse(rendered.output) as VerifyRenderReport;
    },
    removeRecordedInput: async (run) => {
      const product = await detectGitCommonDirProductRoot(run.cwd, git);
      const inputPath = verifyInputRecordPath({
        productDir: product.productDir,
        branchSlug: run.branchSlug,
        type: run.verificationType,
        runToken: run.runToken,
      });
      if (!inputPath.ok) throw new Error(`change-runs harness: input record path failed: ${inputPath.error}`);
      await fs.rm(inputPath.value);
    },
    listChangeRuns: (change, cwd) => verifyChangeRunsCommand({ change }, listingDeps(cwd ?? productDir)),
    compareRuns: (change, first, second) =>
      verifyRunComparisonCommand(
        { change, firstRun: first.runToken, secondRun: second.runToken },
        listingDeps(productDir),
      ),
  };
  return repository;
}

/**
 * The change-runs world over an in-memory repository: a drawn root holding the main checkout, whose
 * default branch carries an empty base commit and a head commit adding `scenario.filePath`.
 */
export function createInMemoryChangeRunsWorld(scenario: ChangeRunsScenario): ChangeRunsWorld {
  const root = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const productDir = join(root, CHANGE_RUNS_MAIN_CHECKOUT_DIRECTORY);
  const repository = createScriptedRepository(productDir, {
    branch: IN_MEMORY_DEFAULT_BRANCH,
    files: {},
    message: BASE_COMMIT_MESSAGE,
  });
  const baseCommit = repository.headCommit();
  const headCommit = repository.commit(
    { [scenario.filePath]: CHANGE_RUNS_HEAD_COMMIT_MESSAGE },
    CHANGE_RUNS_HEAD_COMMIT_MESSAGE,
  );
  return {
    productDir,
    git: repository.git,
    fs: createInMemoryStateStoreFileSystem(),
    realpath: inMemoryRealpath,
    baseCommit,
    headCommit,
    checkoutNewBranch: async (branch) => repository.checkoutNewBranch(branch),
    detachHead: async () => repository.detachHead(),
    renameBranch: async (from, to) => repository.renameBranch(from, to),
    addWorktree: async (directory, branch) => {
      const worktreeDir = join(root, directory);
      repository.addWorktree(worktreeDir, { branch, at: headCommit });
      return worktreeDir;
    },
    commitFiles: async (files) =>
      repository.commit(
        Object.fromEntries(files.map((file) => [file.path, file.content])),
        CHANGE_RUNS_COMMIT_FILES_MESSAGE,
      ),
  };
}

/** Build the change-runs repository in memory and hand it to the callback. */
export async function withInMemoryChangeRunsRepository<T>(
  scenario: ChangeRunsScenario,
  callback: (repository: ChangeRunsRepository) => Promise<T>,
): Promise<T> {
  return callback(createChangeRunsRepository(createInMemoryChangeRunsWorld(scenario), scenario));
}

/** What listing one Change's runs and comparing two of them reported, each run token and commit named by placeholder. */
export interface ChangeRunsReading {
  readonly listing: CliCommandResult;
  readonly comparison: CliCommandResult;
}

const RUN_PLACEHOLDER_PREFIX = "<run-";
const COMMIT_PLACEHOLDER_PREFIX = "<commit-";
const PLACEHOLDER_SUFFIX = ">";

function withPlaceholders(result: CliCommandResult, values: readonly (readonly [string, string])[]): CliCommandResult {
  let output = result.output;
  for (const [value, placeholder] of values) output = output.split(value).join(placeholder);
  return { ...result, output };
}

/**
 * Commit `comparison`'s files and then its revision on the default branch, start a `verificationType`
 * run of `scenario.change` on a first branch ending at the first commit and one on a second branch ending
 * at the revision, each judging its paths, start a run of the other Change, detach the head and start a
 * file-scoped `test` run of the Change there; then list the Change's runs and compare its two changeset
 * runs. Each run token and commit is replaced by a placeholder in recording order.
 */
export async function readChangeRunsAcrossBranches(
  repository: ChangeRunsRepository,
  scenario: ChangeRunsScenario,
  comparison: RunComparisonScenario,
  verificationType: VerifyVerificationType,
): Promise<ChangeRunsReading> {
  const firstHead = await repository.commitFiles(comparison.files);
  const secondHead = await repository.commitFiles([comparison.revision]);
  await repository.checkoutNewBranch(scenario.firstBranch);
  const firstRun = await repository.startRun({
    verificationType,
    scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
    change: scenario.change,
    changesetHead: firstHead,
  });
  await repository.appendScope(
    firstRun,
    sampleVerifyTestValue(
      VERIFY_TEST_GENERATOR.judgedScopeUnit(verificationType, firstRun.scope, comparison.firstJudgedPaths),
    ),
  );
  await repository.checkoutNewBranch(scenario.secondBranch);
  const secondRun = await repository.startRun({
    verificationType,
    scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
    change: scenario.change,
    changesetHead: secondHead,
  });
  await repository.appendScope(
    secondRun,
    sampleVerifyTestValue(
      VERIFY_TEST_GENERATOR.judgedScopeUnit(verificationType, secondRun.scope, comparison.secondJudgedPaths),
    ),
  );
  const otherRun = await repository.startRun({
    verificationType,
    scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
    change: scenario.otherChange,
  });
  await repository.detachHead();
  const detachedRun = await repository.startRun({
    verificationType: VERIFY_VERIFICATION_TYPE.TEST,
    scopeType: VERIFY_SCOPE_TYPE.FILE,
    change: scenario.change,
  });
  const placeholders = [
    ...[firstRun, secondRun, otherRun, detachedRun].map((run, index) =>
      [run.runToken, `${RUN_PLACEHOLDER_PREFIX}${index.toString()}${PLACEHOLDER_SUFFIX}`] as const
    ),
    ...[repository.baseCommit, repository.headCommit, firstHead, secondHead].map((commit, index) =>
      [commit, `${COMMIT_PLACEHOLDER_PREFIX}${index.toString()}${PLACEHOLDER_SUFFIX}`] as const
    ),
  ];
  return {
    listing: withPlaceholders(await repository.listChangeRuns(scenario.change), placeholders),
    comparison: withPlaceholders(await repository.compareRuns(scenario.change, firstRun, secondRun), placeholders),
  };
}

/** What finishes a review run whose judgment holds `findings`, at least one of which blocks. */
export function blockedReviewFinish(findings: readonly FindingWithKey[]): TerminalCase {
  const { REJECTED } = JOURNAL_RUN_STATE_STATUS;
  const metadata = reviewMetadataFor(REJECTED, findings.map(({ finding }) => finding));
  return { terminalStatus: REJECTED, terminalMetadata: metadata as unknown as JsonValue };
}

/** Parse a successful listing's JSON report. */
export function parseChangeRunsReport(output: string): VerifyChangeRunsReport {
  return JSON.parse(output) as VerifyChangeRunsReport;
}

/** Parse a successful run comparison's JSON report. */
export function parseRunComparisonReport(output: string): VerifyRunComparisonReport {
  return JSON.parse(output) as VerifyRunComparisonReport;
}

/**
 * Every value nested anywhere in a JSON document — the document itself, each array element, and
 * each object member value, recursively — so a test can ask whether a payload appears anywhere in it.
 */
export function jsonNodes(value: unknown): readonly unknown[] {
  if (Array.isArray(value)) return [value, ...value.flatMap((element) => jsonNodes(element))];
  if (typeof value === "object" && value !== null) {
    return [value, ...Object.values(value).flatMap((member) => jsonNodes(member))];
  }
  return [value];
}
