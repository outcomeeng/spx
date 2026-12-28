/**
 * The verify run lifecycle bound to one product directory, and the finish repository built on it,
 * over an injected git runner and file system, so the same operations run against an in-memory
 * repository at level 1 and against a real repository at level 2.
 *
 * @module harnesses/verify/finish-repository
 */

import { dirname, join } from "node:path";

import { journalAppendCommand, journalOpenCommand, journalReadCommand } from "@/commands/journal/cli";
import {
  VERIFY_CLI_EXIT_CODE,
  verifyAppendFindingCommand,
  verifyAppendScopeCommand,
  type VerifyCliDeps,
  verifyFinishCommand,
  verifyPathsCommand,
  verifyReconcileCommand,
  verifyRenderCommand,
  verifyStartCommand,
  type VerifyStartReport,
  verifyStatusCommand,
} from "@/commands/verify/cli";
import type { CliCommandResult } from "@/config/types";
import {
  VERIFY_APPEND_EVENT_FIELD,
  VERIFY_APPEND_EVENT_TYPE,
  VERIFY_EXPECTATIONS_FIELD,
  VERIFY_EXPECTATIONS_SCHEMA_VERSION,
  VERIFY_INPUT_RECORD,
  VERIFY_INPUT_SOURCE,
  VERIFY_RUN_CONTEXT_EVENT_FIELD,
  VERIFY_RUN_CONTEXT_EVENT_ID_PREFIX,
  VERIFY_RUN_CONTEXT_EVENT_TYPE,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
} from "@/domains/verify/verify";
import { JOURNAL_SEQ_BASE, type JournalEvent, type JsonValue } from "@/lib/agent-run-journal";
import type { GitDependencies } from "@/lib/git/root";
import { STATE_STORE_TEXT_ENCODING, type StateStoreFileSystem } from "@/lib/state-store";
import {
  sampleVerifyTestValue,
  type TerminalCase,
  VERIFY_TEST_GENERATOR,
  type VerifyFinishRepositoryPaths,
} from "@testing/generators/verify/verify";
import { createRecordingStreamSink, eventDataRecord } from "@testing/harnesses/verify/harness";

/**
 * What one `start` produced: the selector it was invoked with, the command result, and, when it
 * succeeded, the run token it reported and the data of the run's run-context events.
 */
export interface StartedRepositoryRun {
  readonly verificationType: string;
  readonly scopeType: string;
  readonly scope: string;
  readonly started: CliCommandResult;
  readonly runToken: string | undefined;
  readonly runContextData: readonly Readonly<Record<string, unknown>>[];
}

/** What one `scope add` produced: the command result and the payload of every scope event the run's journal then holds. */
export interface AppendedRepositoryScope {
  readonly appended: CliCommandResult;
  readonly scopePayloads: readonly JsonValue[];
}

/**
 * The production lifecycle bound to one product directory: `startRun`, which opens a run of the
 * given scope type and scope through the production `start` operation and observes its run-context
 * events, and `appendScope`, which records scope evidence on a started run through the production
 * `scope add` operation and observes the scope events the run's journal then holds.
 */
export interface VerifyRunStarter {
  startRun(
    scopeType: string,
    scope: string,
    verificationType?: string,
    expectations?: string,
  ): Promise<StartedRepositoryRun>;
  appendScope(run: StartedRepositoryRun, payload: JsonValue, key?: string): Promise<AppendedRepositoryScope>;
  /** Record `payload` as a finding of a started run through the production `finding add` operation. */
  appendFinding(run: StartedRepositoryRun, payload: JsonValue, key: string): Promise<CliCommandResult>;
  reportWritePaths(scopeType: string, scope: string, verificationType?: string): Promise<CliCommandResult>;
  reconcile(run: StartedRepositoryRun): Promise<CliCommandResult>;
  /** Record the evidence of `terminalCase` on a started run, throwing when the run refuses it. */
  recordEvidence(run: StartedRepositoryRun, terminalCase: TerminalCase): Promise<void>;
  /** Finish a started run with the terminal status and metadata of `terminalCase`. */
  finish(run: StartedRepositoryRun, terminalCase: TerminalCase): Promise<CliCommandResult>;
  status(run: StartedRepositoryRun): Promise<CliCommandResult>;
  render(run: StartedRepositoryRun): Promise<CliCommandResult>;
  readEvents(run: StartedRepositoryRun): Promise<readonly JournalEvent[]>;
  startRunRecordingContext(
    template: StartedRepositoryRun,
    recordContext: (recorded: Readonly<Record<string, JsonValue>>) => Readonly<Record<string, JsonValue>>,
  ): Promise<StartedRepositoryRun>;
}

/** The product directory a run starter runs from, and the git runner and file system it runs against. */
export interface VerifyRunBinding {
  readonly cwd: string;
  readonly git: GitDependencies;
  readonly fs: StateStoreFileSystem;
  /** Resolves symbolic links of an existing path; absent means the production resolver. */
  readonly realpath?: (path: string) => Promise<string>;
}

export function createVerifyRunStarter({ cwd, git, fs, realpath }: VerifyRunBinding): VerifyRunStarter {
  const inputContent = JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload()));
  const drawnVerificationType = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.verificationType());
  const idempotencyKey = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey());
  const deps: VerifyCliDeps = {
    cwd,
    git,
    processEnv: {},
    fs,
    ...(realpath === undefined ? {} : { realpath }),
    readInputSource: async (source) =>
      new TextEncoder().encode(source === VERIFY_INPUT_SOURCE.STDIN ? inputContent : source),
    readPayloadSource: async (source) => source,
    journalBinding: { localSink: createRecordingStreamSink().sink },
  };
  const readRunEvents = async (verificationType: string, runToken: string): Promise<readonly JournalEvent[]> => {
    const read = await journalReadCommand({ type: verificationType, runToken }, String(JOURNAL_SEQ_BASE), deps);
    if (read.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
      throw new Error(`verify repository harness: journal read failed: ${read.output}`);
    }
    return JSON.parse(read.output) as readonly JournalEvent[];
  };
  const requireRunToken = (run: StartedRepositoryRun, operation: string): string => {
    if (run.runToken === undefined) {
      throw new Error(`verify repository harness: ${operation} needs a started run: ${run.started.output}`);
    }
    return run.runToken;
  };
  const starter: VerifyRunStarter = {
    reportWritePaths: async (scopeType, scope, verificationType = drawnVerificationType) =>
      verifyPathsCommand({ verificationType, scopeType, scope }, deps),
    finish: async (run, { terminalStatus, terminalMetadata }) =>
      verifyFinishCommand(
        {
          verificationType: run.verificationType,
          scopeType: run.scopeType,
          scope: run.scope,
          run: requireRunToken(run, "finish"),
          terminalStatus,
          ...(terminalMetadata === undefined ? {} : { terminalMetadata: JSON.stringify(terminalMetadata) }),
        },
        deps,
      ),
    render: async (run) =>
      verifyRenderCommand(
        {
          verificationType: run.verificationType,
          scopeType: run.scopeType,
          scope: run.scope,
          run: requireRunToken(run, "render"),
        },
        deps,
      ),
    status: async (run) =>
      verifyStatusCommand(
        {
          verificationType: run.verificationType,
          scopeType: run.scopeType,
          scope: run.scope,
          run: requireRunToken(run, "status"),
        },
        deps,
      ),
    reconcile: async (run) =>
      verifyReconcileCommand(
        {
          verificationType: run.verificationType,
          scopeType: run.scopeType,
          scope: run.scope,
          run: requireRunToken(run, "reconcile"),
        },
        deps,
      ),
    readEvents: async (run) => readRunEvents(run.verificationType, requireRunToken(run, "journal read")),
    startRunRecordingContext: async (template, recordContext) => {
      const templateToken = requireRunToken(template, "recording a run context");
      const templateContext = (await readRunEvents(template.verificationType, templateToken)).find((event) =>
        event.type === VERIFY_RUN_CONTEXT_EVENT_TYPE
      );
      if (templateContext === undefined || deps.journalBinding === undefined) {
        throw new Error("verify repository harness: the template run holds no run-context event to re-record");
      }
      const opened = await journalOpenCommand({ type: template.verificationType }, deps);
      if (opened.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
        throw new Error(`verify repository harness: journal open failed: ${opened.output}`);
      }
      const { runToken, runFile } = JSON.parse(opened.output) as {
        readonly runToken: string;
        readonly runFile: string;
      };
      const runsDir = dirname(runFile);
      const templateRecord = (await fs.readdir(runsDir, { withFileTypes: true })).map((entry) => entry.name).find((
        name,
      ) => name.includes(templateToken) && name.endsWith(VERIFY_INPUT_RECORD.SUFFIX));
      if (templateRecord === undefined) {
        throw new Error("verify repository harness: the template run holds no recorded input to carry over");
      }
      await fs.writeFile(
        join(runsDir, templateRecord.replace(templateToken, runToken)),
        await fs.readFile(join(runsDir, templateRecord), STATE_STORE_TEXT_ENCODING),
      );
      const appended = await journalAppendCommand(
        { type: template.verificationType, runToken },
        {
          id: `${VERIFY_RUN_CONTEXT_EVENT_ID_PREFIX}${runToken}`,
          source: templateContext.source,
          type: templateContext.type,
          time: templateContext.time,
          attempt: templateContext.attempt,
          data: recordContext(eventDataRecord(templateContext) as Readonly<Record<string, JsonValue>>),
        },
        deps.journalBinding,
        deps,
      );
      if (appended.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
        throw new Error(`verify repository harness: run-context append failed: ${appended.output}`);
      }
      return {
        verificationType: template.verificationType,
        scopeType: template.scopeType,
        scope: template.scope,
        started: {
          exitCode: VERIFY_CLI_EXIT_CODE.OK,
          output: JSON.stringify({ ...JSON.parse(template.started.output), runToken }),
        },
        runToken,
        runContextData: (await readRunEvents(template.verificationType, runToken))
          .filter((event) => event.type === VERIFY_RUN_CONTEXT_EVENT_TYPE)
          .map(eventDataRecord),
      };
    },
    recordEvidence: async (run, { payload, finding }) => {
      const results = [
        ...(payload === undefined ? [] : [(await starter.appendScope(run, payload)).appended]),
        ...(finding === undefined ? [] : [await starter.appendFinding(run, finding, idempotencyKey)]),
      ];
      for (const { exitCode, output } of results) {
        if (exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
          throw new Error(`verify repository harness: evidence append failed: ${output}`);
        }
      }
    },
    appendScope: async (run, payload, key = idempotencyKey) => {
      if (run.runToken === undefined) {
        throw new Error(`verify repository harness: scope add needs a started run: ${run.started.output}`);
      }
      const appended = await verifyAppendScopeCommand(
        {
          verificationType: run.verificationType,
          scopeType: run.scopeType,
          scope: run.scope,
          run: run.runToken,
          payload: JSON.stringify(payload),
          idempotencyKey: key,
        },
        deps,
      );
      return {
        appended,
        scopePayloads: (await readRunEvents(run.verificationType, run.runToken))
          .filter((event) => event.type === VERIFY_APPEND_EVENT_TYPE.SCOPE)
          .map((event) => eventDataRecord(event)[VERIFY_APPEND_EVENT_FIELD.PAYLOAD] as JsonValue),
      };
    },
    appendFinding: async (run, payload, key) =>
      verifyAppendFindingCommand(
        {
          verificationType: run.verificationType,
          scopeType: run.scopeType,
          scope: run.scope,
          run: requireRunToken(run, "finding add"),
          payload: JSON.stringify(payload),
          idempotencyKey: key,
        },
        deps,
      ),
    startRun: async (scopeType, scope, verificationType = drawnVerificationType, expectations) => {
      const started = await verifyStartCommand(
        {
          verificationType,
          scopeType,
          scope,
          input: VERIFY_INPUT_SOURCE.STDIN,
          ...(expectations === undefined ? {} : { expectations }),
        },
        deps,
      );
      const selector = { verificationType, scopeType, scope, started };
      if (started.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
        return { ...selector, runToken: undefined, runContextData: [] };
      }
      const { runToken } = JSON.parse(started.output) as VerifyStartReport;
      return {
        ...selector,
        runToken,
        runContextData: (await readRunEvents(verificationType, runToken))
          .filter((event) => event.type === VERIFY_RUN_CONTEXT_EVENT_TYPE)
          .map(eventDataRecord),
      };
    },
  };
  return starter;
}

/** A repository's product directory, and the git runner, file system and path resolver the production operations run against. */
export interface VerifyRepositoryBinding {
  readonly productDir: string;
  readonly git: GitDependencies;
  readonly fs: StateStoreFileSystem;
  readonly realpath?: (path: string) => Promise<string>;
}

/**
 * A repository, in memory or real, whose changeset `<changedBase>..<headBranch>` changes exactly one path,
 * `sourcePath`, while `unchangedPath` is held by both commits. The checkout is detached at the base
 * commit and `headBranch` names the head commit. `startChangesetRun` opens a run over the changed
 * changeset and `startEmptyChangesetRun` opens a run over a changeset whose base and head name the
 * same commit, so its change inventory is empty; either run is bound to the empty expectations
 * document when `bound` is true. `advanceHead` commits `advancedPath` on top of the head commit and
 * moves `headBranch` there, so an inventory the changeset selector resolves to afterwards differs
 * from the inventory a run recorded at start.
 */
export interface VerifyFinishRepository {
  readonly productDir: string;
  /** The repository's git runner, file system and path resolver, for another run in the same repository. */
  readonly binding: VerifyRepositoryBinding;
  readonly sourcePath: string;
  readonly unchangedPath: string;
  readonly advancedPath: string;
  startChangesetRun(verificationType: string, bound: boolean): Promise<StartedRepositoryRun>;
  startEmptyChangesetRun(verificationType: string, bound: boolean): Promise<StartedRepositoryRun>;
  /**
   * Open a changeset run over the changed changeset whose run-context event, appended through the
   * production journal, carries `expectations` as its recorded expectations value.
   */
  startChangesetRunRecordingExpectations(
    verificationType: string,
    expectations: JsonValue,
  ): Promise<StartedRepositoryRun>;
  /**
   * Open a changeset run over the changed changeset whose run-context event, appended through the
   * production journal, records the changeset's real inventory followed by `entry`.
   */
  startChangesetRunRecordingInventoryEntry(verificationType: string, entry: JsonValue): Promise<StartedRepositoryRun>;
  appendScope(run: StartedRepositoryRun, payload: JsonValue): Promise<AppendedRepositoryScope>;
  /** Record `payload` as a finding of a started run, under the idempotency key `key`. */
  appendFinding(run: StartedRepositoryRun, payload: JsonValue, key: string): Promise<CliCommandResult>;
  /** Render a started run through the production `render` operation. */
  render(run: StartedRepositoryRun): Promise<CliCommandResult>;
  /** Reconcile a started run's judged scope through the production reconciliation operation. */
  reconcile(run: StartedRepositoryRun): Promise<CliCommandResult>;
  /** Record the evidence of `terminalCase` on a started run, throwing when the run refuses it. */
  recordEvidence(run: StartedRepositoryRun, terminalCase: TerminalCase): Promise<void>;
  /** Finish a started run with `terminalCase` through the production `finish` operation. */
  finish(run: StartedRepositoryRun, terminalCase: TerminalCase): Promise<CliCommandResult>;
  /** Report a started run's status through the production `status` operation. */
  status(run: StartedRepositoryRun): Promise<CliCommandResult>;
  /** Commit `advancedPath` on top of the head commit and move the head branch to that commit. */
  advanceHead(): Promise<void>;
  /** Read the journal events of a started run. */
  readEvents(run: StartedRepositoryRun): Promise<readonly JournalEvent[]>;
}

/**
 * The repository a finish repository is built on: its product directory, the git runner and file
 * system the production operations run against, and the two writes the repository's layout needs.
 */
export interface VerifyFinishRepositoryWorld {
  readonly productDir: string;
  readonly git: GitDependencies;
  readonly fs: StateStoreFileSystem;
  readonly realpath?: (path: string) => Promise<string>;
  /** The commit the checkout stands at, detached, holding `unchangedPath`. */
  readonly checkoutCommit: string;
  /** Commit `path` holding `content` on top of `parent`, leaving the checkout where it stands; returns the commit. */
  commitOn(parent: string, path: string, content: string): Promise<string>;
  /** Point `branch` at `commit`, creating it when absent. */
  setBranch(branch: string, commit: string): Promise<void>;
}

/** Draw the paths and head branch of one finish repository. */
export function sampleFinishRepositoryLayout(): VerifyFinishRepositoryPaths {
  return sampleVerifyTestValue(VERIFY_TEST_GENERATOR.finishRepository());
}

/**
 * Build the finish repository on `world`, whose checkout holds `layout.unchangedPath`: commit
 * `layout.sourcePath` on top of the checkout's commit and point `layout.headBranch` there.
 */
export async function createVerifyFinishRepository(
  world: VerifyFinishRepositoryWorld,
  layout: VerifyFinishRepositoryPaths,
): Promise<VerifyFinishRepository> {
  const { productDir } = world;
  const headCommit = await world.commitOn(world.checkoutCommit, layout.sourcePath, layout.sourcePath);
  await world.setBranch(layout.headBranch, headCommit);
  const {
    appendFinding,
    appendScope,
    finish,
    readEvents,
    reconcile,
    recordEvidence,
    render,
    startRun,
    startRunRecordingContext,
    status,
  } = createVerifyRunStarter({
    cwd: productDir,
    git: world.git,
    fs: world.fs,
    ...(world.realpath === undefined ? {} : { realpath: world.realpath }),
  });
  const changedScope = `${world.checkoutCommit}${VERIFY_SCOPE_SEPARATOR}${layout.headBranch}`;
  const emptyScope = `${headCommit}${VERIFY_SCOPE_SEPARATOR}${layout.headBranch}`;
  const expectationsFor = (bound: boolean): string | undefined =>
    bound
      ? JSON.stringify({ [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION })
      : undefined;
  let branchHead = headCommit;

  return {
    productDir,
    binding: {
      productDir,
      git: world.git,
      fs: world.fs,
      ...(world.realpath === undefined ? {} : { realpath: world.realpath }),
    },
    sourcePath: layout.sourcePath,
    unchangedPath: layout.unchangedPath,
    advancedPath: layout.advancedPath,
    startChangesetRun: async (verificationType, bound) =>
      startRun(VERIFY_SCOPE_TYPE.CHANGESET, changedScope, verificationType, expectationsFor(bound)),
    startEmptyChangesetRun: async (verificationType, bound) =>
      startRun(VERIFY_SCOPE_TYPE.CHANGESET, emptyScope, verificationType, expectationsFor(bound)),
    startChangesetRunRecordingExpectations: async (verificationType, expectations) =>
      startRunRecordingContext(
        await startRun(VERIFY_SCOPE_TYPE.CHANGESET, changedScope, verificationType, undefined),
        (recorded) => ({ ...recorded, [VERIFY_RUN_CONTEXT_EVENT_FIELD.EXPECTATIONS]: expectations }),
      ),
    startChangesetRunRecordingInventoryEntry: async (verificationType, entry) =>
      startRunRecordingContext(
        await startRun(VERIFY_SCOPE_TYPE.CHANGESET, changedScope, verificationType, undefined),
        (recorded) => ({
          ...recorded,
          [VERIFY_RUN_CONTEXT_EVENT_FIELD.CHANGE_INVENTORY]: [
            ...(recorded[VERIFY_RUN_CONTEXT_EVENT_FIELD.CHANGE_INVENTORY] as readonly JsonValue[]),
            entry,
          ],
        }),
      ),
    appendScope,
    appendFinding,
    recordEvidence,
    reconcile,
    finish,
    render,
    status,
    readEvents,
    advanceHead: async () => {
      branchHead = await world.commitOn(branchHead, layout.advancedPath, layout.advancedPath);
      await world.setBranch(layout.headBranch, branchHead);
    },
  };
}

/**
 * A repository whose checkout stands at the commit that adds `filePath`, so a file-scoped run started on
 * `filePath` records a head commit that holds it. Each `appendScope` records a new event under its own
 * idempotency key.
 */
export interface VerifyCommittedFileRepository {
  readonly productDir: string;
  readonly filePath: string;
  startFileRun(verificationType: string): Promise<StartedRepositoryRun>;
  appendScope(run: StartedRepositoryRun, payload: JsonValue): Promise<AppendedRepositoryScope>;
  finish(run: StartedRepositoryRun, terminalCase: TerminalCase): Promise<CliCommandResult>;
  status(run: StartedRepositoryRun): Promise<CliCommandResult>;
  render(run: StartedRepositoryRun): Promise<CliCommandResult>;
  readEvents(run: StartedRepositoryRun): Promise<readonly JournalEvent[]>;
}

/** The committed-file repository over `binding`, whose checkout's head commit holds `filePath`. */
export function createVerifyCommittedFileRepository(
  binding: VerifyRunBinding,
  filePath: string,
): VerifyCommittedFileRepository {
  const starter = createVerifyRunStarter(binding);
  let appended = 0;
  return {
    productDir: binding.cwd,
    filePath,
    startFileRun: async (verificationType) => starter.startRun(VERIFY_SCOPE_TYPE.FILE, filePath, verificationType),
    appendScope: async (run, payload) => {
      appended += 1;
      return starter.appendScope(run, payload, `committed-file-scope-${appended.toString()}`);
    },
    finish: starter.finish,
    status: starter.status,
    render: starter.render,
    readEvents: starter.readEvents,
  };
}
