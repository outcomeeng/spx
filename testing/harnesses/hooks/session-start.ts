import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { WORKTREE_STATUS_FORMAT } from "@/commands/worktree/status";
import { AGENT_HOME_ENV } from "@/domains/agent/home";
import { AGENT_SESSION_KIND, AGENT_SESSION_STORE } from "@/domains/agent/protocol";
import { agentSessionJsonlName } from "@/domains/agent/resume";
import { HOOK_ENV_FILE, HOOK_SESSION_START_ENV, HOOK_SESSION_START_PAYLOAD } from "@/domains/hooks/session-start";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import { OCCUPANCY_CLAIM, readClaim, type WorktreeClaimRecord } from "@/domains/worktree/occupancy-store";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { HOOK_CLI } from "@/interfaces/cli/hook";
import { WORKTREE_CLI } from "@/interfaces/cli/worktree";
import { HOOK_EVENT } from "@/interfaces/hooks/registry";
import { defaultOccupancyFileSystem } from "@/lib/worktree-occupancy-file-system";
import { defaultProcessTable } from "@/lib/worktree-process-table";
import { arbitraryUnknownHookEvent } from "@testing/generators/hooks/session-start";
import { sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { piTranscript } from "@testing/harnesses/agent/pi-resume";
import {
  orderedDistinctTimestamps,
  type PiTranscriptFiles,
  untrustedPiTranscriptPath,
} from "@testing/harnesses/hooks/pi-transcripts";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import {
  createWorktreeLayoutEnv,
  type DisposableWorktreeLayoutEnv,
} from "@testing/harnesses/worktree-layout/worktree-layout";
import { runWorktreeCli, type SpxCliResult } from "@testing/harnesses/worktree/boundary-harness";

/** Writes transcript states to the real file system. */
const nodePiTranscriptFiles: PiTranscriptFiles = {
  writeFile: (path, content) => writeFile(path, content, AGENT_SESSION_STORE.TEXT_ENCODING),
  writeLink: symlink,
};

export interface SharedSessionStartCliWorkspace {
  readonly worktreePath: string;
  readonly worktreesRoot: string;
  readonly layout: DisposableWorktreeLayoutEnv;
  dispose(): Promise<void>;
}

export interface SessionStartCliAcceptanceEvidence {
  readonly acceptedResult: SpxCliResult;
  readonly rejectedResult: SpxCliResult;
}

export interface SessionStartCliClaimEvidence {
  readonly result: SpxCliResult;
  readonly sessionId: string;
  readonly claim: WorktreeClaimRecord | undefined;
  readonly envContent: string;
  readonly originalEnvLine: string;
  readonly claimPath: string;
  readonly host: string;
  readonly pid: number;
  readonly startedAt: string | undefined;
  readonly productDir: string;
}

export interface PiSessionStartCliClaimEvidence {
  readonly hookResult: SpxCliResult;
  readonly statusResult: SpxCliResult;
  readonly sessionId: string;
  readonly decoySessionId: string;
}

export interface PiSessionStartCliRejectionEvidence {
  readonly hookResult: SpxCliResult;
  readonly statusResult: SpxCliResult;
  readonly envContent: string;
}

/** Builds one shared bare-pool git worktree and root temp dir for all session-start L2 scenarios. */
export async function createSharedSessionStartCliWorkspace(): Promise<SharedSessionStartCliWorkspace> {
  const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
  const layout = await createWorktreeLayoutEnv({ bare: true, worktrees: [{ name: worktreeName }] });
  let worktreesRoot: string | undefined;
  try {
    worktreesRoot = await createTempDir(sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix()));
    const capturedRoot = worktreesRoot;
    return {
      worktreePath: layout.worktree(worktreeName),
      worktreesRoot: capturedRoot,
      layout,
      async dispose() {
        await removeTempDir(capturedRoot).catch(() => {});
        await layout.cleanup();
      },
    };
  } catch (error) {
    if (worktreesRoot !== undefined) {
      await removeTempDir(worktreesRoot).catch(() => {});
    }
    await layout.cleanup();
    throw error;
  }
}

async function createSubScope(
  workspace: SharedSessionStartCliWorkspace,
  scopeName: string,
): Promise<{ readonly worktreesDir: string; readonly envFile: string }> {
  const worktreesDir = join(workspace.worktreesRoot, scopeName);
  await mkdir(worktreesDir, { recursive: true });
  return {
    worktreesDir,
    envFile: join(worktreesDir, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName())),
  };
}

export async function observeSessionStartCliAcceptance(
  workspace: SharedSessionStartCliWorkspace,
): Promise<SessionStartCliAcceptanceEvidence> {
  const { worktreesDir, envFile } = await createSubScope(workspace, "acceptance");
  const cliEnv = {
    [CONTROLLING_PID_ENV]: String(process.pid),
    [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: envFile,
  };
  const acceptedResult = await runWorktreeCli(
    [
      HOOK_CLI.COMMAND,
      HOOK_CLI.RUN,
      HOOK_EVENT.SESSION_START,
      HOOK_CLI.WORKTREES_DIR_FLAG,
      worktreesDir,
    ],
    cliEnv,
    workspace.worktreePath,
    JSON.stringify({
      [HOOK_SESSION_START_PAYLOAD.SESSION_ID]: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId()),
      [HOOK_SESSION_START_PAYLOAD.CWD]: workspace.worktreePath,
    }),
  );
  const rejectedResult = await runWorktreeCli(
    [
      HOOK_CLI.COMMAND,
      HOOK_CLI.RUN,
      sampleLiteralTestValue(arbitraryUnknownHookEvent()),
      HOOK_CLI.WORKTREES_DIR_FLAG,
      worktreesDir,
    ],
    cliEnv,
    workspace.worktreePath,
  );
  return { acceptedResult, rejectedResult };
}

export async function observeSessionStartCliClaim(
  workspace: SharedSessionStartCliWorkspace,
): Promise<SessionStartCliClaimEvidence> {
  const { worktreesDir, envFile } = await createSubScope(workspace, "claim");
  const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
  const originalEnvLine = `${HOOK_ENV_FILE.EXPORT_PREFIX}${CONTROLLING_PID_ENV}=${
    sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId())
  }\n`;
  await writeFile(envFile, originalEnvLine, HOOK_ENV_FILE.ENCODING);
  const result = await runWorktreeCli(
    [
      HOOK_CLI.COMMAND,
      HOOK_CLI.RUN,
      HOOK_EVENT.SESSION_START,
      HOOK_CLI.ENV_FILE_FLAG,
      envFile,
      HOOK_CLI.WORKTREES_DIR_FLAG,
      worktreesDir,
    ],
    { [CONTROLLING_PID_ENV]: String(process.pid) },
    workspace.worktreePath,
    JSON.stringify({
      [HOOK_SESSION_START_PAYLOAD.SESSION_ID]: sessionId,
      [HOOK_SESSION_START_PAYLOAD.CWD]: workspace.worktreePath,
    }),
  );
  const claimName = worktreeClaimName(basename(workspace.worktreePath));
  const claimResult = await readClaim(worktreesDir, claimName, { fs: defaultOccupancyFileSystem });
  if (!claimResult.ok) throw new Error(claimResult.error);
  return {
    result,
    sessionId,
    claim: claimResult.value,
    envContent: await readFile(envFile, HOOK_ENV_FILE.ENCODING),
    originalEnvLine,
    claimPath: join(worktreesDir, `${claimName}${OCCUPANCY_CLAIM.FILE_EXTENSION}`),
    host: defaultProcessTable.currentHost(),
    pid: process.pid,
    startedAt: defaultProcessTable.startTimeOf(process.pid),
    productDir: workspace.worktreePath,
  };
}

export async function observePiSessionStartCliClaim(
  workspace: SharedSessionStartCliWorkspace,
): Promise<PiSessionStartCliClaimEvidence> {
  const { worktreesDir } = await createSubScope(workspace, "pi-claim");
  const [sessionId, decoySessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
  const [timestamp, decoyTimestamp] = orderedDistinctTimestamps();
  const sessionStoreDir = join(
    worktreesDir,
    sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
  );
  await mkdir(sessionStoreDir, { recursive: true });
  const transcriptPath = join(sessionStoreDir, agentSessionJsonlName(sessionId));
  await writeFile(
    transcriptPath,
    piTranscript({ sessionId, cwd: workspace.worktreePath, timestamp }),
    AGENT_SESSION_STORE.TEXT_ENCODING,
  );
  await writeFile(
    join(sessionStoreDir, agentSessionJsonlName(decoySessionId)),
    piTranscript({ sessionId: decoySessionId, cwd: workspace.worktreePath, timestamp: decoyTimestamp }),
    AGENT_SESSION_STORE.TEXT_ENCODING,
  );
  const hookResult = await runWorktreeCli(
    [
      HOOK_CLI.COMMAND,
      HOOK_CLI.RUN,
      HOOK_EVENT.SESSION_START,
      HOOK_CLI.WORKTREES_DIR_FLAG,
      worktreesDir,
    ],
    {
      [AGENT_HOME_ENV.PI_SESSIONS]: sessionStoreDir,
      [CONTROLLING_PID_ENV]: String(process.pid),
    },
    workspace.worktreePath,
    JSON.stringify({
      [HOOK_SESSION_START_PAYLOAD.AGENT]: AGENT_SESSION_KIND.PI,
      [HOOK_SESSION_START_PAYLOAD.CWD]: workspace.worktreePath,
      [HOOK_SESSION_START_PAYLOAD.TRANSCRIPT_PATH]: transcriptPath,
    }),
  );
  const statusResult = await runWorktreeCli(
    [
      WORKTREE_CLI.COMMAND,
      WORKTREE_CLI.STATUS,
      WORKTREE_CLI.FORMAT_FLAG,
      WORKTREE_STATUS_FORMAT.JSON,
      WORKTREE_CLI.WORKTREES_DIR_FLAG,
      worktreesDir,
    ],
    {},
    workspace.worktreePath,
  );
  return { hookResult, statusResult, sessionId, decoySessionId };
}

export async function observeLinkedPiTranscriptCliRejection(
  workspace: SharedSessionStartCliWorkspace,
): Promise<PiSessionStartCliRejectionEvidence> {
  const { worktreesDir, envFile } = await createSubScope(workspace, "linked-pi-rejection");
  const sessionStoreDir = join(
    worktreesDir,
    sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
  );
  await mkdir(sessionStoreDir, { recursive: true });
  const transcriptPath = await untrustedPiTranscriptPath(
    {
      files: nodePiTranscriptFiles,
      productDir: workspace.worktreePath,
      sessionStoreDir,
      untrustedDir: worktreesDir,
    },
    sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId()),
  );
  const hookResult = await runWorktreeCli(
    [
      HOOK_CLI.COMMAND,
      HOOK_CLI.RUN,
      HOOK_EVENT.SESSION_START,
      HOOK_CLI.ENV_FILE_FLAG,
      envFile,
      HOOK_CLI.WORKTREES_DIR_FLAG,
      worktreesDir,
    ],
    {
      [AGENT_HOME_ENV.PI_SESSIONS]: sessionStoreDir,
      [CONTROLLING_PID_ENV]: String(process.pid),
    },
    workspace.worktreePath,
    JSON.stringify({
      [HOOK_SESSION_START_PAYLOAD.AGENT]: AGENT_SESSION_KIND.PI,
      [HOOK_SESSION_START_PAYLOAD.CWD]: workspace.worktreePath,
      [HOOK_SESSION_START_PAYLOAD.TRANSCRIPT_PATH]: transcriptPath,
    }),
  );
  const statusResult = await runWorktreeCli(
    [
      WORKTREE_CLI.COMMAND,
      WORKTREE_CLI.STATUS,
      WORKTREE_CLI.FORMAT_FLAG,
      WORKTREE_STATUS_FORMAT.JSON,
      WORKTREE_CLI.WORKTREES_DIR_FLAG,
      worktreesDir,
    ],
    {},
    workspace.worktreePath,
  );
  return {
    hookResult,
    statusResult,
    envContent: await readFile(envFile, HOOK_ENV_FILE.ENCODING),
  };
}
