import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { WORKTREE_STATUS_FORMAT } from "@/commands/worktree/status";
import { AGENT_HOME_ENV } from "@/domains/agent/home";
import { AGENT_SESSION_KIND, AGENT_SESSION_STORE } from "@/domains/agent/protocol";
import { agentSessionJsonlName } from "@/domains/agent/resume";
import {
  HOOK_ENV_FILE,
  HOOK_SESSION_START_ENV,
  HOOK_SESSION_START_PAYLOAD,
  type PiSessionStartRejectionKind,
} from "@/domains/hooks/session-start";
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
import { withHookCliWorktreeEnv } from "@testing/harnesses/hook-cli";
import {
  orderedDistinctTimestamps,
  PI_SESSION_START_REJECTION_SETUPS,
  type PiTranscriptFiles,
  type PiTranscriptFixtureSetup,
} from "@testing/harnesses/hooks/pi-transcripts";
import { runWorktreeCli, type SpxCliResult } from "@testing/harnesses/worktree/boundary-harness";

/** Writes transcript states to the real file system. */
const nodePiTranscriptFiles: PiTranscriptFiles = {
  writeFile: (path, content) => writeFile(path, content, AGENT_SESSION_STORE.TEXT_ENCODING),
  writeLink: symlink,
};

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

export interface PiSessionStartCliRejectionMappingEvidence extends PiSessionStartCliRejectionEvidence {
  readonly rejectionKind: PiSessionStartRejectionKind;
}

export async function withSessionStartCliAcceptanceEvidence(
  callback: (evidence: SessionStartCliAcceptanceEvidence) => void | Promise<void>,
): Promise<void> {
  await withHookCliWorktreeEnv(
    {
      envFileName: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()),
      prefix: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix()),
      worktreeName: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
    },
    async (env) => {
      const cliEnv = {
        [CONTROLLING_PID_ENV]: String(process.pid),
        [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: env.envFile,
      };
      await callback({
        acceptedResult: await runWorktreeCli(
          [
            HOOK_CLI.COMMAND,
            HOOK_CLI.RUN,
            HOOK_EVENT.SESSION_START,
            HOOK_CLI.WORKTREES_DIR_FLAG,
            env.worktreesDir,
          ],
          cliEnv,
          env.worktreePath,
          JSON.stringify({
            [HOOK_SESSION_START_PAYLOAD.SESSION_ID]: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId()),
            [HOOK_SESSION_START_PAYLOAD.CWD]: env.worktreePath,
          }),
        ),
        rejectedResult: await runWorktreeCli(
          [
            HOOK_CLI.COMMAND,
            HOOK_CLI.RUN,
            sampleLiteralTestValue(arbitraryUnknownHookEvent()),
            HOOK_CLI.WORKTREES_DIR_FLAG,
            env.worktreesDir,
          ],
          cliEnv,
          env.worktreePath,
        ),
      });
    },
  );
}

export async function withSessionStartCliClaimEvidence(
  callback: (evidence: SessionStartCliClaimEvidence) => void | Promise<void>,
): Promise<void> {
  await withHookCliWorktreeEnv(
    {
      envFileName: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()),
      prefix: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix()),
      worktreeName: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
    },
    async (env) => {
      const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
      const originalEnvLine = `${HOOK_ENV_FILE.EXPORT_PREFIX}${CONTROLLING_PID_ENV}=${
        sampleWorktreeTestValue(
          WORKTREE_TEST_GENERATOR.sessionId(),
        )
      }\n`;
      await writeFile(env.envFile, originalEnvLine, HOOK_ENV_FILE.ENCODING);
      const result = await runWorktreeCli(
        [
          HOOK_CLI.COMMAND,
          HOOK_CLI.RUN,
          HOOK_EVENT.SESSION_START,
          HOOK_CLI.ENV_FILE_FLAG,
          env.envFile,
          HOOK_CLI.WORKTREES_DIR_FLAG,
          env.worktreesDir,
        ],
        { [CONTROLLING_PID_ENV]: String(process.pid) },
        env.worktreePath,
        JSON.stringify({
          [HOOK_SESSION_START_PAYLOAD.SESSION_ID]: sessionId,
          [HOOK_SESSION_START_PAYLOAD.CWD]: env.worktreePath,
        }),
      );
      const claimName = worktreeClaimName(basename(env.worktreePath));
      const claimResult = await readClaim(env.worktreesDir, claimName, { fs: defaultOccupancyFileSystem });
      if (!claimResult.ok) throw new Error(claimResult.error);
      await callback({
        result,
        sessionId,
        claim: claimResult.value,
        envContent: await readFile(env.envFile, HOOK_ENV_FILE.ENCODING),
        originalEnvLine,
        claimPath: join(env.worktreesDir, `${claimName}${OCCUPANCY_CLAIM.FILE_EXTENSION}`),
        host: defaultProcessTable.currentHost(),
        pid: process.pid,
        startedAt: defaultProcessTable.startTimeOf(process.pid),
        productDir: env.worktreePath,
      });
    },
  );
}

export async function withPiSessionStartCliClaimEvidence(
  callback: (evidence: PiSessionStartCliClaimEvidence) => void | Promise<void>,
): Promise<void> {
  await withHookCliWorktreeEnv(
    {
      envFileName: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()),
      prefix: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix()),
      worktreeName: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
    },
    async (env) => {
      const [sessionId, decoySessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
      const [timestamp, decoyTimestamp] = orderedDistinctTimestamps();
      const sessionStoreDir = join(
        env.worktreesDir,
        sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
      );
      await mkdir(sessionStoreDir);
      const transcriptPath = join(sessionStoreDir, agentSessionJsonlName(sessionId));
      await writeFile(
        transcriptPath,
        piTranscript({ sessionId, cwd: env.worktreePath, timestamp }),
        AGENT_SESSION_STORE.TEXT_ENCODING,
      );
      await writeFile(
        join(sessionStoreDir, agentSessionJsonlName(decoySessionId)),
        piTranscript({ sessionId: decoySessionId, cwd: env.worktreePath, timestamp: decoyTimestamp }),
        AGENT_SESSION_STORE.TEXT_ENCODING,
      );
      const hookResult = await runWorktreeCli(
        [
          HOOK_CLI.COMMAND,
          HOOK_CLI.RUN,
          HOOK_EVENT.SESSION_START,
          HOOK_CLI.WORKTREES_DIR_FLAG,
          env.worktreesDir,
        ],
        {
          [AGENT_HOME_ENV.PI_SESSIONS]: sessionStoreDir,
          [CONTROLLING_PID_ENV]: String(process.pid),
        },
        env.worktreePath,
        JSON.stringify({
          [HOOK_SESSION_START_PAYLOAD.AGENT]: AGENT_SESSION_KIND.PI,
          [HOOK_SESSION_START_PAYLOAD.CWD]: env.worktreePath,
          [HOOK_SESSION_START_PAYLOAD.TRANSCRIPT_PATH]: transcriptPath,
        }),
      );
      await callback({
        hookResult,
        statusResult: await runWorktreeCli(
          [
            WORKTREE_CLI.COMMAND,
            WORKTREE_CLI.STATUS,
            WORKTREE_CLI.FORMAT_FLAG,
            WORKTREE_STATUS_FORMAT.JSON,
            WORKTREE_CLI.WORKTREES_DIR_FLAG,
            env.worktreesDir,
          ],
          {},
          env.worktreePath,
        ),
        sessionId,
        decoySessionId,
      });
    },
  );
}

async function withPiSessionStartCliRejectionEvidence(
  setup: PiTranscriptFixtureSetup,
  callback: (evidence: PiSessionStartCliRejectionEvidence) => void | Promise<void>,
): Promise<void> {
  await withHookCliWorktreeEnv(
    {
      envFileName: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()),
      prefix: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix()),
      worktreeName: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
    },
    async (env) => {
      const sessionStoreDir = join(
        env.worktreesDir,
        sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
      );
      await mkdir(sessionStoreDir);
      const transcriptPath = await setup(
        {
          files: nodePiTranscriptFiles,
          productDir: env.worktreePath,
          sessionStoreDir,
          untrustedDir: env.worktreesDir,
        },
        sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId()),
      );
      const hookResult = await runWorktreeCli(
        [
          HOOK_CLI.COMMAND,
          HOOK_CLI.RUN,
          HOOK_EVENT.SESSION_START,
          HOOK_CLI.ENV_FILE_FLAG,
          env.envFile,
          HOOK_CLI.WORKTREES_DIR_FLAG,
          env.worktreesDir,
        ],
        {
          [AGENT_HOME_ENV.PI_SESSIONS]: sessionStoreDir,
          [CONTROLLING_PID_ENV]: String(process.pid),
        },
        env.worktreePath,
        JSON.stringify({
          [HOOK_SESSION_START_PAYLOAD.AGENT]: AGENT_SESSION_KIND.PI,
          [HOOK_SESSION_START_PAYLOAD.CWD]: env.worktreePath,
          ...(transcriptPath === undefined ? {} : { [HOOK_SESSION_START_PAYLOAD.TRANSCRIPT_PATH]: transcriptPath }),
        }),
      );
      await callback({
        hookResult,
        statusResult: await runWorktreeCli(
          [
            WORKTREE_CLI.COMMAND,
            WORKTREE_CLI.STATUS,
            WORKTREE_CLI.FORMAT_FLAG,
            WORKTREE_STATUS_FORMAT.JSON,
            WORKTREE_CLI.WORKTREES_DIR_FLAG,
            env.worktreesDir,
          ],
          {},
          env.worktreePath,
        ),
        envContent: await readFile(env.envFile, HOOK_ENV_FILE.ENCODING),
      });
    },
  );
}

export async function withPiSessionStartCliRejectionMappingEvidence(
  rejectionKind: PiSessionStartRejectionKind,
  callback: (evidence: PiSessionStartCliRejectionMappingEvidence) => void | Promise<void>,
): Promise<void> {
  await withPiSessionStartCliRejectionEvidence(
    PI_SESSION_START_REJECTION_SETUPS[rejectionKind],
    async (evidence) => callback({ ...evidence, rejectionKind }),
  );
}
