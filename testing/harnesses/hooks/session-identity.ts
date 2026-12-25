/**
 * Level-1 harness for the session identity the `session-start` hook resolves: each case runs the
 * hook over an in-memory worktree pool.
 *
 * @module testing/harnesses/hooks/session-identity
 */

import { basename, join } from "node:path";

import type { Result } from "@/config/types";
import { AGENT_HOME_ENV } from "@/domains/agent/home";
import { AGENT_SESSION_KIND } from "@/domains/agent/protocol";
import { agentSessionJsonlName } from "@/domains/agent/resume";
import {
  HOOK_SESSION_START_ENV,
  HOOK_SESSION_START_PAYLOAD,
  type HookSessionStartEnv,
  type PiSessionStartRejectionKind,
} from "@/domains/hooks/session-start";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import {
  type HookTranscriptFileSystem,
  runSessionStartHook,
  type SessionStartHookResult,
} from "@/interfaces/hooks/session-start";
import {
  samplePathUnsafeAgentSessionIdentity,
  sampleWhitespaceAgentSessionIdentity,
} from "@testing/generators/session/session";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { piTranscript } from "@testing/harnesses/agent/pi-resume";
import {
  createInMemoryWorktreePool,
  type InMemoryWorktreePool,
} from "@testing/harnesses/hooks/in-memory-worktree-pool";
import {
  orderedDistinctTimestamps,
  PI_SESSION_START_REJECTION_SETUPS,
  type PiTranscriptFixtureSetup,
  untrustedPiTranscriptPath,
} from "@testing/harnesses/hooks/pi-transcripts";

export interface SessionStartIdentityEvidence {
  readonly result: Result<SessionStartHookResult>;
  readonly envContent: string;
  readonly payloadSessionId?: string;
  readonly claudeSessionId?: string;
  readonly codexSessionId?: string;
}

export interface UnsafePayloadSessionStartIdentityEvidence extends SessionStartIdentityEvidence {
  readonly payloadSessionId: string;
}

export interface PiSessionStartIdentityEvidence {
  readonly result: Result<SessionStartHookResult>;
  readonly sessionId: string;
  readonly decoySessionId: string;
  readonly canonicalTranscriptPath: string;
  readonly transcriptPath: string;
  readonly transcriptPathsRead: readonly string[];
}

export interface PiSessionStartRejectionEvidence {
  readonly result: Result<SessionStartHookResult>;
  readonly transcriptPathsRead: readonly string[];
}

export interface PiSessionStartRejectionMappingEvidence extends PiSessionStartRejectionEvidence {
  readonly rejectionKind: PiSessionStartRejectionKind;
}

interface DirectIdentityInput {
  readonly payloadSessionId?: string;
  readonly envOverlay: HookSessionStartEnv;
  readonly evidence: {
    readonly payloadSessionId?: string;
    readonly claudeSessionId?: string;
    readonly codexSessionId?: string;
  };
}

class RecordingHookTranscriptFileSystem implements HookTranscriptFileSystem {
  readonly pathsRead: string[] = [];

  constructor(private readonly delegate: HookTranscriptFileSystem) {}

  async realPath(path: string): Promise<string> {
    return this.delegate.realPath(path);
  }

  async readHead(path: string, maxBytes: number): Promise<string> {
    this.pathsRead.push(path);
    return this.delegate.readHead(path, maxBytes);
  }
}

function hookContent(pool: InMemoryWorktreePool, sessionId?: string): string {
  return JSON.stringify({
    ...(sessionId === undefined ? {} : { [HOOK_SESSION_START_PAYLOAD.SESSION_ID]: sessionId }),
    [HOOK_SESSION_START_PAYLOAD.CWD]: pool.worktreePath,
  });
}

async function runSessionStartIdentityScenario(
  pool: InMemoryWorktreePool,
  input: {
    readonly content: string;
    readonly env: HookSessionStartEnv;
    readonly transcriptFileSystem?: HookTranscriptFileSystem;
  },
): Promise<Result<SessionStartHookResult>> {
  return runSessionStartHook({
    claimRandomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()),
    compactStdout: false,
    content: input.content,
    cwd: pool.container,
    envFile: input.env[HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE],
    envFileSystem: pool.files.envFiles,
    fs: pool.files.claims,
    gitDeps: pool.gitDeps,
    worktreesDir: pool.worktreesDir,
    processTable: pool.processTable,
    selfPid: pool.holder.pid,
    env: { [CONTROLLING_PID_ENV]: String(pool.holder.pid), ...input.env },
    transcriptFileSystem: input.transcriptFileSystem ?? pool.files.transcripts,
  });
}

async function withDirectIdentityEvidence(
  input: DirectIdentityInput,
  callback: (evidence: SessionStartIdentityEvidence) => void | Promise<void>,
): Promise<void> {
  const pool = await createInMemoryWorktreePool();
  const envFile = join(pool.container, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()));
  const result = await runSessionStartIdentityScenario(pool, {
    content: hookContent(pool, input.payloadSessionId),
    env: { [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: envFile, ...input.envOverlay },
  });
  await callback({ ...input.evidence, result, envContent: await pool.files.readText(envFile) });
}

export async function withCodexSessionStartIdentityEvidence(
  callback: (evidence: SessionStartIdentityEvidence) => void | Promise<void>,
): Promise<void> {
  const codexSessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
  await withDirectIdentityEvidence(
    {
      envOverlay: { [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: codexSessionId },
      evidence: { codexSessionId },
    },
    callback,
  );
}

export async function withUnsafePayloadSessionStartIdentityEvidence(
  callback: (evidence: UnsafePayloadSessionStartIdentityEvidence) => void | Promise<void>,
): Promise<void> {
  const payloadSessionId = samplePathUnsafeAgentSessionIdentity();
  await withDirectIdentityEvidence(
    { payloadSessionId, envOverlay: {}, evidence: { payloadSessionId } },
    async (evidence) => callback({ ...evidence, payloadSessionId }),
  );
}

export async function withClaudePrecedenceSessionStartIdentityEvidence(
  callback: (evidence: SessionStartIdentityEvidence) => void | Promise<void>,
): Promise<void> {
  const [claudeSessionId, codexSessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
  await withDirectIdentityEvidence(
    {
      envOverlay: {
        [HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID]: claudeSessionId,
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: codexSessionId,
      },
      evidence: { claudeSessionId, codexSessionId },
    },
    callback,
  );
}

export async function withWhitespaceClaudeSessionStartIdentityEvidence(
  callback: (evidence: SessionStartIdentityEvidence) => void | Promise<void>,
): Promise<void> {
  const codexSessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
  await withDirectIdentityEvidence(
    {
      envOverlay: {
        [HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID]: sampleWhitespaceAgentSessionIdentity(),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: codexSessionId,
      },
      evidence: { codexSessionId },
    },
    callback,
  );
}

export async function withPayloadPrecedenceSessionStartIdentityEvidence(
  callback: (evidence: SessionStartIdentityEvidence) => void | Promise<void>,
): Promise<void> {
  const [payloadSessionId, claudeSessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
  await withDirectIdentityEvidence(
    {
      payloadSessionId,
      envOverlay: { [HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID]: claudeSessionId },
      evidence: { payloadSessionId, claudeSessionId },
    },
    callback,
  );
}

function piHookContent(pool: InMemoryWorktreePool, transcriptPath: string | undefined): string {
  return JSON.stringify({
    [HOOK_SESSION_START_PAYLOAD.AGENT]: AGENT_SESSION_KIND.PI,
    [HOOK_SESSION_START_PAYLOAD.CWD]: pool.worktreePath,
    ...(transcriptPath === undefined ? {} : { [HOOK_SESSION_START_PAYLOAD.TRANSCRIPT_PATH]: transcriptPath }),
  });
}

export async function withPiSessionStartIdentityEvidence(
  callback: (evidence: PiSessionStartIdentityEvidence) => void | Promise<void>,
): Promise<void> {
  const pool = await createInMemoryWorktreePool();
  const [sessionId, decoySessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
  const [timestamp, decoyTimestamp] = orderedDistinctTimestamps();
  const sessionStoreDir = join(pool.container, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()));
  const canonicalTranscriptPath = join(sessionStoreDir, agentSessionJsonlName(sessionId));
  const transcriptPath = join(sessionStoreDir, `${basename(canonicalTranscriptPath)}.link`);
  await pool.files.writeFile(
    canonicalTranscriptPath,
    piTranscript({ sessionId, cwd: pool.worktreePath, timestamp }),
  );
  await pool.files.writeLink(canonicalTranscriptPath, transcriptPath);
  await pool.files.writeFile(
    join(sessionStoreDir, agentSessionJsonlName(decoySessionId)),
    piTranscript({ sessionId: decoySessionId, cwd: pool.worktreePath, timestamp: decoyTimestamp }),
  );
  const transcriptFileSystem = new RecordingHookTranscriptFileSystem(pool.files.transcripts);
  const result = await runSessionStartIdentityScenario(pool, {
    content: piHookContent(pool, transcriptPath),
    env: { [AGENT_HOME_ENV.PI_SESSIONS]: sessionStoreDir },
    transcriptFileSystem,
  });
  await callback({
    sessionId,
    decoySessionId,
    canonicalTranscriptPath,
    transcriptPath,
    transcriptPathsRead: transcriptFileSystem.pathsRead,
    result,
  });
}

async function withPiSessionStartRejectionEvidence(
  setup: PiTranscriptFixtureSetup,
  callback: (evidence: PiSessionStartRejectionEvidence) => void | Promise<void>,
): Promise<void> {
  const pool = await createInMemoryWorktreePool();
  const sessionStoreDir = join(pool.container, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()));
  await pool.files.writeDirectory(sessionStoreDir);
  const transcriptPath = await setup(
    { files: pool.files, productDir: pool.worktreePath, sessionStoreDir, untrustedDir: pool.container },
    sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId()),
  );
  const transcriptFileSystem = new RecordingHookTranscriptFileSystem(pool.files.transcripts);
  const result = await runSessionStartIdentityScenario(pool, {
    content: piHookContent(pool, transcriptPath),
    env: { [AGENT_HOME_ENV.PI_SESSIONS]: sessionStoreDir },
    transcriptFileSystem,
  });
  await callback({ result, transcriptPathsRead: transcriptFileSystem.pathsRead });
}

export async function withPiSessionStartRejectionMappingEvidence(
  rejectionKind: PiSessionStartRejectionKind,
  callback: (evidence: PiSessionStartRejectionMappingEvidence) => void | Promise<void>,
): Promise<void> {
  await withPiSessionStartRejectionEvidence(
    PI_SESSION_START_REJECTION_SETUPS[rejectionKind],
    async (evidence) => callback({ ...evidence, rejectionKind }),
  );
}

export async function withUntrustedPiTranscriptPathEvidence(
  callback: (evidence: PiSessionStartRejectionEvidence) => void | Promise<void>,
): Promise<void> {
  await withPiSessionStartRejectionEvidence(untrustedPiTranscriptPath, callback);
}
