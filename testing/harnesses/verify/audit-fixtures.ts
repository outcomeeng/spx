/**
 * Inert audit payload fixtures and a file-scoped verify run that records them through the production
 * operations, over an injected git runner and file system: an in-memory repository at level 1, a real
 * repository at level 2.
 *
 * @module harnesses/verify/audit-fixtures
 */

import { randomUUID } from "node:crypto";

import { journalReadCommand } from "@/commands/journal/cli";
import {
  verifyAppendFindingCommand,
  verifyAppendScopeCommand,
  type VerifyCliDeps,
  type VerifyFinishCliOptions,
  verifyFinishCommand,
  type VerifyInputCliOptions,
  verifyRenderCommand,
} from "@/commands/verify/cli";
import { type AuditScopeUnit, VERIFY_VERIFICATION_TYPE, type VerifyVerificationType } from "@/domains/verify/verify";
import { JOURNAL_SEQ_BASE, type JournalEvent, type JsonValue } from "@/lib/agent-run-journal";
import type { GitDependencies } from "@/lib/git/root";
import type { StateStoreFileSystem } from "@/lib/state-store";
import childFixture from "@testing/fixtures/verify/audit/child.json";
import emptyEvidenceFixture from "@testing/fixtures/verify/audit/empty-evidence.json";
import missingClassFixture from "@testing/fixtures/verify/audit/missing-class.json";
import missingMessageFixture from "@testing/fixtures/verify/audit/missing-message.json";
import orphanFixture from "@testing/fixtures/verify/audit/orphan.json";
import rootFixture from "@testing/fixtures/verify/audit/root.json";
import terminalDuplicateRootFixture from "@testing/fixtures/verify/audit/terminal-duplicate-root.json";
import terminalMetadataFixture from "@testing/fixtures/verify/audit/terminal-metadata.json";
import terminalValidFixture from "@testing/fixtures/verify/audit/terminal-valid.json";
import unknownUnitFixture from "@testing/fixtures/verify/audit/unknown-unit.json";
import {
  createRecordingStreamSink,
  createVerifyRunContextScenario,
  startedRunToken,
  verifyAppendOptions,
  withFileScope,
  withVerificationType,
} from "@testing/harnesses/verify/harness";
import { createInMemoryVerifyRepository, inMemoryRealpath } from "@testing/harnesses/verify/in-memory-repository";

/** The name of each inert audit payload fixture; a fixture run reads a payload source by this name. */
export const AUDIT_FIXTURE = {
  TERMINAL_VALID: "terminal-valid",
  TERMINAL_METADATA: "terminal-metadata",
  TERMINAL_DUPLICATE_ROOT: "terminal-duplicate-root",
  ROOT: "root",
  CHILD: "child",
  ORPHAN: "orphan",
  MISSING_CLASS: "missing-class",
  MISSING_MESSAGE: "missing-message",
  UNKNOWN_UNIT: "unknown-unit",
  EMPTY_EVIDENCE: "empty-evidence",
} as const;

export type AuditFixture = (typeof AUDIT_FIXTURE)[keyof typeof AUDIT_FIXTURE];

const AUDIT_FIXTURE_PAYLOADS: Readonly<Record<AuditFixture, unknown>> = {
  [AUDIT_FIXTURE.TERMINAL_VALID]: terminalValidFixture,
  [AUDIT_FIXTURE.TERMINAL_METADATA]: terminalMetadataFixture,
  [AUDIT_FIXTURE.TERMINAL_DUPLICATE_ROOT]: terminalDuplicateRootFixture,
  [AUDIT_FIXTURE.ROOT]: rootFixture,
  [AUDIT_FIXTURE.CHILD]: childFixture,
  [AUDIT_FIXTURE.ORPHAN]: orphanFixture,
  [AUDIT_FIXTURE.MISSING_CLASS]: missingClassFixture,
  [AUDIT_FIXTURE.MISSING_MESSAGE]: missingMessageFixture,
  [AUDIT_FIXTURE.UNKNOWN_UNIT]: unknownUnitFixture,
  [AUDIT_FIXTURE.EMPTY_EVIDENCE]: emptyEvidenceFixture,
};

function isAuditFixture(name: string): name is AuditFixture {
  return Object.hasOwn(AUDIT_FIXTURE_PAYLOADS, name);
}

/** The text of a fixture payload, as a payload source read returns it. */
function auditFixtureText(name: string): string {
  if (!isAuditFixture(name)) throw new Error(`no audit fixture is named ${name}`);
  return JSON.stringify(AUDIT_FIXTURE_PAYLOADS[name]);
}

/** Read a complete inert payload; the caller owns all expectations about it. */
export async function readVerificationFixture<T>(name: AuditFixture): Promise<T> {
  return JSON.parse(auditFixtureText(name)) as T;
}

/** What a fixture run runs against: the product directory, its git runner and file system, and the path resolver. */
export interface VerificationFixtureBinding {
  readonly productDir: string;
  readonly git: GitDependencies;
  readonly fs: StateStoreFileSystem;
  readonly realpath?: (path: string) => Promise<string>;
}

/** The operations of one started file-scoped fixture run, each returning the production result. */
export interface VerificationFixtureRun {
  readonly runToken: string;
  /** Render the run through the production `render` operation. */
  render(): ReturnType<typeof verifyRenderCommand>;
  appendScope(name: AuditFixture): ReturnType<typeof verifyAppendScopeCommand>;
  appendFinding(name: AuditFixture): ReturnType<typeof verifyAppendFindingCommand>;
  /** Record `payload` as a finding through the production `finding add` with an inline payload. */
  appendFindingPayload(payload: JsonValue): ReturnType<typeof verifyAppendFindingCommand>;
  finish(options: Omit<VerifyFinishCliOptions, keyof VerifyInputCliOptions>): ReturnType<typeof verifyFinishCommand>;
  events(): Promise<readonly JournalEvent[]>;
}

/**
 * Start a file-scoped run of `verificationType` on the root fixture's subject over `binding`, reading
 * each payload and terminal-metadata source by fixture name.
 */
export async function startVerificationFixtureRun(
  binding: VerificationFixtureBinding,
  verificationType: VerifyVerificationType = VERIFY_VERIFICATION_TYPE.AUDIT,
): Promise<VerificationFixtureRun> {
  const root = await readVerificationFixture<AuditScopeUnit>(AUDIT_FIXTURE.ROOT);
  const scenario = {
    ...withFileScope(withVerificationType(createVerifyRunContextScenario(), verificationType), root.subject),
    productDir: binding.productDir,
  };
  const deps: VerifyCliDeps = {
    cwd: binding.productDir,
    git: binding.git,
    processEnv: {},
    fs: binding.fs,
    ...(binding.realpath === undefined ? {} : { realpath: binding.realpath }),
    readInputSource: async () => new TextEncoder().encode(scenario.inputContent),
    readPayloadSource: async (name) => auditFixtureText(name),
    journalBinding: { localSink: createRecordingStreamSink().sink },
  };
  const run = await startedRunToken(scenario, deps);
  return {
    runToken: run,
    render: () =>
      verifyRenderCommand({
        verificationType: scenario.verificationType,
        scopeType: scenario.scopeType,
        scope: scenario.scope,
        run,
      }, deps),
    finish: (options) =>
      verifyFinishCommand({
        verificationType: scenario.verificationType,
        scopeType: scenario.scopeType,
        scope: scenario.scope,
        run,
        ...options,
      }, deps),
    appendScope: (payload) =>
      verifyAppendScopeCommand(verifyAppendOptions(scenario, { run, payload, idempotencyKey: randomUUID() }), deps),
    appendFinding: (payload) =>
      verifyAppendFindingCommand(verifyAppendOptions(scenario, { run, payload, idempotencyKey: randomUUID() }), deps),
    appendFindingPayload: (payload) =>
      verifyAppendFindingCommand(
        verifyAppendOptions(scenario, { run, payload: JSON.stringify(payload), idempotencyKey: randomUUID() }),
        { ...deps, readPayloadSource: async (source) => source },
      ),
    events: async () => {
      const result = await journalReadCommand(
        { type: scenario.verificationType, runToken: run },
        String(JOURNAL_SEQ_BASE),
        deps,
      );
      if (result.exitCode !== 0) throw new Error(result.output);
      return JSON.parse(result.output) as readonly JournalEvent[];
    },
  };
}

/** Start a fixture run over an in-memory repository and hand it to the callback. */
export async function withVerificationFixtureRun<T>(
  callback: (env: VerificationFixtureRun) => Promise<T>,
  verificationType: VerifyVerificationType = VERIFY_VERIFICATION_TYPE.AUDIT,
): Promise<T> {
  const { repository, fs } = createInMemoryVerifyRepository();
  return callback(
    await startVerificationFixtureRun(
      { productDir: repository.productDir, git: repository.git, fs, realpath: inMemoryRealpath },
      verificationType,
    ),
  );
}
