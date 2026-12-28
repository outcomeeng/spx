/**
 * The payload-directory lifecycle of one file-scoped verify run, over an injected git runner and file
 * system, so the same operations run against an in-memory repository at level 1 and a real repository
 * at level 2.
 *
 * @module harnesses/verify/payload-run
 */

import { basename, dirname, join, sep } from "node:path";

import { journalAppendCommand, journalSealCommand } from "@/commands/journal/cli";
import type { JournalStreamSink } from "@/commands/journal/runtime";
import {
  VERIFY_CLI_ENV,
  VERIFY_CLI_EXIT_CODE,
  verifyAppendFindingCommand,
  verifyAppendScopeCommand,
  type VerifyCliDeps,
  verifyStartCommand,
  type VerifyStartReport,
  verifyStatusCommand,
} from "@/commands/verify/cli";
import type { CliCommandResult } from "@/config/types";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { REVIEW_TERMINAL_STATE } from "@/domains/verify/review-payload";
import {
  buildTerminalEvent,
  VERIFY_PAYLOAD_PATH,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
  type VerifyVerificationType,
} from "@/domains/verify/verify";
import type { GitDependencies } from "@/lib/git/root";
import { STATE_STORE_PATH, STATE_STORE_SCOPE_PATH, type StateStoreFileSystem } from "@/lib/state-store";
import { STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { type FindingWithKey, REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { createDelegatingStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";

const PAYLOAD_FILE_EXTENSION = ".json";

let distinctDraws = 0;

/**
 * A generated value suffixed with the draw count, so two draws in one process never collide even when
 * the pinned-seed sampler repeats a value.
 */
function distinctDraw(value: string): string {
  distinctDraws += 1;
  return `${value}-${distinctDraws.toString()}`;
}

function sampleDistinctToken(): string {
  return distinctDraw(sampleVerifyTestValue(STATE_STORE_TEST_GENERATOR.scopeToken()));
}

/** A generated name for a payload file, distinct on each draw. */
export function samplePayloadFileName(): string {
  return `${sampleDistinctToken()}${PAYLOAD_FILE_EXTENSION}`;
}

/** A generated name for a directory, distinct on each draw. */
export function sampleDirectoryName(): string {
  return sampleDistinctToken();
}

/** A generated branch name, distinct on each draw. */
export function sampleBranchName(): string {
  return sampleDistinctToken();
}

/**
 * A generated idempotency key, distinct on each draw, so two evidence appends of one run never replay
 * each other through the idempotency check that precedes the payload read.
 */
export function sampleIdempotencyKey(): string {
  return distinctDraw(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey()));
}

/** The selectors every existing-run command of one run takes. */
export interface PayloadRunSelectors {
  readonly verificationType: string;
  readonly scopeType: string;
  readonly scope: string;
  readonly run: string;
}

/**
 * One run started through the production `start` over the repository's file: the `start` result, the
 * report it carries when it succeeded, and the selectors that address the run afterward. The harness
 * returns the result without a verdict; the caller judges it.
 */
export interface PayloadRun {
  readonly started: CliCommandResult;
  readonly report: VerifyStartReport | undefined;
  readonly selectors: PayloadRunSelectors;
  /** The branch the run was started under, when it names one other than the checkout's. */
  readonly branch?: string;
}

/** How a payload-directory run is started: its verification type, its branch, and the lifecycle dependencies to apply. */
export interface PayloadRunStart {
  readonly verificationType?: VerifyVerificationType;
  readonly branch?: string;
  readonly deps?: Partial<VerifyCliDeps>;
}

/**
 * The payload directory `start` reported for `run`. A run whose `start` reported none fails here as a
 * setup error carrying the `start` output, so no staging step writes outside a payload directory.
 */
export function payloadDirectoryOf(run: PayloadRun): string {
  if (run.report === undefined) {
    throw new Error(`start reported no payload directory: ${run.started.output}`);
  }
  return run.report.payloadDirectory;
}

/**
 * `fs`, except that every removal of a run payload directory refuses with a generated reason, so a sealed
 * run's payload directory stays while every other store operation proceeds.
 */
export function payloadRemovalRefusingFileSystem(fs: StateStoreFileSystem): StateStoreFileSystem {
  const isPayloadDirectory = (path: string): boolean =>
    basename(dirname(path)) === VERIFY_PAYLOAD_PATH.ROOT
    && basename(path).startsWith(VERIFY_PAYLOAD_PATH.RUN_DIRECTORY_PREFIX);
  return createDelegatingStateStoreFileSystem(fs, {
    rm: async (path, options) => {
      if (isPayloadDirectory(path)) {
        throw new Error(`${sampleVerifyTestValue(STATE_STORE_TEST_GENERATOR.scopeToken())}: ${path}`);
      }
      return fs.rm(path, options);
    },
  });
}

/** `fs`, except that every write into a journal runs directory refuses, so a run's journal cannot open. */
export function journalRefusingFileSystem(fs: StateStoreFileSystem): StateStoreFileSystem {
  const runsSegment = `${sep}${STATE_STORE_PATH.RUNS_DIR}`;
  const inRunsDirectory = (path: string): boolean =>
    path.endsWith(runsSegment) || path.includes(`${runsSegment}${sep}`);
  const refuse = async (path: string): Promise<never> => {
    throw new Error(`journal write refused: ${path}`);
  };
  return createDelegatingStateStoreFileSystem(fs, {
    mkdir: async (path, options) => (inRunsDirectory(path) ? refuse(path) : fs.mkdir(path, options)),
    writeFile: async (path, data, options) => inRunsDirectory(path) ? refuse(path) : fs.writeFile(path, data, options),
    appendFile: async (path, data) => (inRunsDirectory(path) ? refuse(path) : fs.appendFile(path, data)),
    link: async (existingPath, newPath) => inRunsDirectory(newPath) ? refuse(newPath) : fs.link(existingPath, newPath),
  });
}

/** A stream sink that receives each appended event and keeps none: the payload evidence reads the journal back instead. */
const discardingStreamSink: JournalStreamSink = {
  emit: async () => undefined,
};

/**
 * What a payload-directory lifecycle runs against: the checkout and its committed file, the git runner
 * and file system, the path resolver, and the reader of an evidence or terminal-metadata source.
 */
export interface PayloadRunBinding {
  readonly productDir: string;
  readonly filePath: string;
  readonly git: GitDependencies;
  readonly fs: StateStoreFileSystem;
  readonly realpath?: (path: string) => Promise<string>;
  readonly readPayloadSource: (source: string) => Promise<string>;
}

/**
 * The production lifecycle bound to one checkout. `deps` reads the run input as generated bytes and every
 * evidence or terminal-metadata source through the binding's reader, so a run-relative payload is read
 * from the file a name resolves to. Every operation returns the production result without a verdict.
 */
export interface PayloadRunLifecycle {
  /** The production lifecycle dependencies rooted at the checkout, with `overrides` applied. */
  deps(overrides?: Partial<VerifyCliDeps>): VerifyCliDeps;
  /** Lifecycle dependencies whose file system refuses every removal of a run payload directory. */
  payloadRemovalRefusingDeps(): VerifyCliDeps;
  /** Lifecycle dependencies whose file system refuses every write into a journal runs directory. */
  journalRefusingDeps(): VerifyCliDeps;
  /** Start a file-scoped run of the checkout's file, a review run unless another type is named. */
  startRun(start?: PayloadRunStart): Promise<PayloadRun>;
  /** Record one generated scope unit on `run` through the production `scope add` with an inline `--payload`. */
  addScopeUnit(run: PayloadRun): Promise<CliCommandResult>;
  /** Record `entry`'s finding on `run` through the production `finding add` with an inline `--payload`. */
  addFinding(run: PayloadRun, entry: FindingWithKey): Promise<CliCommandResult>;
  /** Record the judgment that holds `findings` on `run` through the production `scope add` with an inline `--payload`. */
  addJudgment(run: PayloadRun, findings: readonly FindingWithKey[]): Promise<CliCommandResult>;
  /** Append a terminal-completion event to `run`'s journal through the production event builder, leaving it unsealed. */
  recordTerminalEventOnly(run: PayloadRun): Promise<CliCommandResult>;
  /** Seal `run`'s journal through the journal substrate without recording terminal completion. */
  sealOnly(run: PayloadRun): Promise<CliCommandResult>;
  /** Read `run`'s status through the production `status`. */
  status(run: PayloadRun): Promise<CliCommandResult>;
}

/** A payload-directory lifecycle that also stages a payload file in a run's payload directory. */
export interface StagingPayloadRunLifecycle extends PayloadRunLifecycle {
  /** Write `content` as a generated file name in `run`'s payload directory, and return that run-relative name. */
  stageRunPayload(run: PayloadRun, content: string): Promise<string>;
  /**
   * Record on the review `run` the judgment that holds `findings` and each finding, stage the terminal metadata
   * in its payload directory, and return what finishes the run `rejected`. The default batch holds findings that block.
   */
  recordBlockedReview(run: PayloadRun, findings?: readonly FindingWithKey[]): Promise<ReviewFinishOptions>;
}

/** The terminal status a review run finishes with, and the run-relative name of its terminal metadata. */
export interface ReviewFinishOptions {
  readonly terminalStatus: string;
  readonly runPayload: string;
}

/**
 * The payload directories of one repository, in memory or real: the staging lifecycle over its checkout,
 * with what a test stages beside a run's payloads and reads back from the file system.
 */
export interface PayloadDirectoryRepository extends StagingPayloadRunLifecycle {
  readonly productDir: string;
  readonly filePath: string;
  /** Whether `path` names a directory that exists. */
  isDirectory(path: string): Promise<boolean>;
  /** Whether `path` names a file that exists. */
  isFile(path: string): Promise<boolean>;
  /** Every run payload directory the repository-shared store holds, under every branch scope and verification type. */
  payloadDirectories(): Promise<readonly string[]>;
  /** Create an empty payload directory named for a run no journal names, inside the payload root of `run`, and return its path. */
  stageUnjournaledPayloadDirectory(run: PayloadRun): Promise<string>;
  /**
   * Stage `content` in a file of the product directory outside `run`'s payload directory, plus a symbolic
   * link to it inside the payload directory, and return the outside file's path and the link's name.
   */
  stageEscapingPayload(
    run: PayloadRun,
    content: string,
  ): Promise<{ readonly outsidePath: string; readonly linkName: string }>;
}

/** What a payload-directory repository needs of its world beyond the lifecycle's binding. */
export interface PayloadDirectoryWorld extends PayloadRunBinding {
  /** Make `path` a symbolic link to `target`. */
  symlink(target: string, path: string): Promise<void>;
}

/** The payload-directory repository on `world`. */
export function createPayloadDirectoryRepository(world: PayloadDirectoryWorld): PayloadDirectoryRepository {
  const { fs, productDir } = world;
  const kindAt = async (path: string): Promise<{ readonly directory: boolean; readonly file: boolean }> => {
    try {
      const stats = await fs.lstat(path);
      return { directory: stats.isDirectory(), file: stats.isFile() };
    } catch {
      return { directory: false, file: false };
    }
  };
  const directoryNames = async (path: string): Promise<readonly string[]> => {
    if (!(await kindAt(path)).directory) return [];
    return (await fs.readdir(path, { withFileTypes: true }))
      .filter((entry) => !entry.isFile())
      .map((entry) => entry.name);
  };
  return {
    productDir,
    filePath: world.filePath,
    ...createStagingPayloadRunLifecycle(world),
    isDirectory: async (path) => (await kindAt(path)).directory,
    isFile: async (path) => (await kindAt(path)).file,
    payloadDirectories: async () => {
      const branchScopes = join(productDir, STATE_STORE_SCOPE_PATH.SPX_DIR, STATE_STORE_SCOPE_PATH.BRANCH_SCOPE);
      const directories: string[] = [];
      for (const branch of await directoryNames(branchScopes)) {
        for (const type of await directoryNames(join(branchScopes, branch))) {
          const root = join(branchScopes, branch, type, VERIFY_PAYLOAD_PATH.ROOT);
          directories.push(
            ...(await directoryNames(root))
              .filter((name) => name.startsWith(VERIFY_PAYLOAD_PATH.RUN_DIRECTORY_PREFIX))
              .map((name) => join(root, name)),
          );
        }
      }
      return directories;
    },
    stageUnjournaledPayloadDirectory: async (run) => {
      const directory = join(
        dirname(payloadDirectoryOf(run)),
        `${VERIFY_PAYLOAD_PATH.RUN_DIRECTORY_PREFIX}${sampleDirectoryName()}`,
      );
      await fs.mkdir(directory);
      return directory;
    },
    stageEscapingPayload: async (run, content) => {
      const outsidePath = join(productDir, samplePayloadFileName());
      await fs.writeFile(outsidePath, content);
      const linkName = samplePayloadFileName();
      await world.symlink(outsidePath, join(payloadDirectoryOf(run), linkName));
      return { outsidePath, linkName };
    },
  };
}

/** The payload-directory lifecycle over `binding`, staging each payload file through the binding's file system. */
export function createStagingPayloadRunLifecycle(binding: PayloadRunBinding): StagingPayloadRunLifecycle {
  const lifecycle = createPayloadRunLifecycle(binding);
  const stageRunPayload = async (run: PayloadRun, content: string): Promise<string> => {
    const name = samplePayloadFileName();
    await binding.fs.writeFile(join(payloadDirectoryOf(run), name), content);
    return name;
  };
  return {
    ...lifecycle,
    stageRunPayload,
    recordBlockedReview: async (
      run,
      findings = sampleVerifyTestValue(REVIEW_TEST_GENERATOR.blockingFindingBatch()),
    ) => {
      const results = [await lifecycle.addJudgment(run, findings)];
      for (const entry of findings) results.push(await lifecycle.addFinding(run, entry));
      for (const { exitCode, output } of results) {
        if (exitCode !== VERIFY_CLI_EXIT_CODE.OK) throw new Error(`payload run harness: ${output}`);
      }
      const metadata = sampleVerifyTestValue(
        REVIEW_TEST_GENERATOR.terminalMetadata({
          state: REVIEW_TERMINAL_STATE.CHANGES_REQUESTED,
          findings: findings.map(({ finding }) => finding),
        }),
      );
      return {
        terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
        runPayload: await stageRunPayload(run, JSON.stringify(metadata)),
      };
    },
  };
}

/** The payload-directory lifecycle over `binding`. */
export function createPayloadRunLifecycle(binding: PayloadRunBinding): PayloadRunLifecycle {
  const input = new TextEncoder().encode(JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())));
  const deps = (overrides: Partial<VerifyCliDeps> = {}): VerifyCliDeps => ({
    cwd: binding.productDir,
    git: binding.git,
    processEnv: {},
    fs: binding.fs,
    ...(binding.realpath === undefined ? {} : { realpath: binding.realpath }),
    readInputSource: async () => input,
    readPayloadSource: binding.readPayloadSource,
    journalBinding: { localSink: discardingStreamSink },
    ...overrides,
  });
  const branchDeps = (branch: string | undefined, overrides: Partial<VerifyCliDeps> = {}): VerifyCliDeps =>
    deps({ ...overrides, ...(branch === undefined ? {} : { processEnv: { [VERIFY_CLI_ENV.BRANCH]: branch } }) });
  const journalScope = (run: PayloadRun) => ({ type: run.selectors.verificationType, runToken: run.selectors.run });
  return {
    deps,
    payloadRemovalRefusingDeps: () => deps({ fs: payloadRemovalRefusingFileSystem(binding.fs) }),
    journalRefusingDeps: () => deps({ fs: journalRefusingFileSystem(binding.fs) }),
    startRun: async ({ verificationType = VERIFY_VERIFICATION_TYPE.REVIEW, branch, deps: overrides } = {}) => {
      const started = await verifyStartCommand(
        {
          verificationType,
          scopeType: VERIFY_SCOPE_TYPE.FILE,
          scope: binding.filePath,
          input: binding.filePath,
        },
        branchDeps(branch, overrides),
      );
      const report = started.exitCode === VERIFY_CLI_EXIT_CODE.OK
        ? (JSON.parse(started.output) as VerifyStartReport)
        : undefined;
      return {
        started,
        report,
        selectors: {
          verificationType,
          scopeType: VERIFY_SCOPE_TYPE.FILE,
          scope: binding.filePath,
          run: report?.runToken ?? "",
        },
        ...(branch === undefined ? {} : { branch }),
      };
    },
    addScopeUnit: async (run) =>
      verifyAppendScopeCommand(
        {
          ...run.selectors,
          payload: JSON.stringify(
            sampleVerifyTestValue(
              VERIFY_TEST_GENERATOR.unjudgedScopeUnit(
                run.selectors.verificationType as VerifyVerificationType,
                binding.filePath,
              ),
            ),
          ),
          idempotencyKey: sampleIdempotencyKey(),
        },
        branchDeps(run.branch, { readPayloadSource: async (source) => source }),
      ),
    addJudgment: async (run, findings) =>
      verifyAppendScopeCommand(
        {
          ...run.selectors,
          payload: JSON.stringify(
            sampleVerifyTestValue(REVIEW_TEST_GENERATOR.judgment(findings.map(({ judged }) => judged))),
          ),
          idempotencyKey: sampleIdempotencyKey(),
        },
        branchDeps(run.branch, { readPayloadSource: async (source) => source }),
      ),
    addFinding: async (run, entry) =>
      verifyAppendFindingCommand(
        { ...run.selectors, payload: JSON.stringify(entry.finding), idempotencyKey: entry.idempotencyKey },
        branchDeps(run.branch, { readPayloadSource: async (source) => source }),
      ),
    recordTerminalEventOnly: async (run) =>
      journalAppendCommand(
        journalScope(run),
        buildTerminalEvent({
          runToken: run.selectors.run,
          terminalStatus: JOURNAL_RUN_STATE_STATUS.INTERRUPTED,
          at: new Date(),
        }),
        { localSink: discardingStreamSink },
        branchDeps(run.branch),
      ),
    sealOnly: async (run) => journalSealCommand(journalScope(run), branchDeps(run.branch)),
    status: async (run) => verifyStatusCommand(run.selectors, branchDeps(run.branch)),
  };
}
