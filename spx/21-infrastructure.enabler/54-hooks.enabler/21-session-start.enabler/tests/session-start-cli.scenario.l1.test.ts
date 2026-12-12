import { posix } from "node:path";

import { describe, expect, it } from "vitest";

import { WORKTREE_STATUS_FORMAT } from "@/commands/worktree/status";
import { AGENT_HOME_ENV } from "@/domains/agent/home";
import { AGENT_SESSION_KIND } from "@/domains/agent/protocol";
import { agentSessionJsonlName } from "@/domains/agent/resume";
import { HOOK_SESSION_START_ENV, HOOK_SESSION_START_PAYLOAD } from "@/domains/hooks/session-start";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import { OCCUPANCY_STATUS } from "@/domains/worktree/occupancy-store";
import { createHookDomain, HOOK_CLI } from "@/interfaces/cli/hook";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { createWorktreeDomain, WORKTREE_CLI } from "@/interfaces/cli/worktree";
import type { HookProcessIo } from "@/interfaces/hooks/cli-runner";
import { HOOK_ERROR, HOOK_EVENT } from "@/interfaces/hooks/registry";
import { arbitraryUnknownHookEvent } from "@testing/generators/hooks/session-start";
import { sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { piTranscript } from "@testing/harnesses/agent/pi-resume";
import { orderedDistinctTimestamps } from "@testing/harnesses/hooks/pi-transcripts";
import { createInMemoryWorktreePoolEnv, type InMemoryWorktreePoolEnv } from "@testing/harnesses/worktree/harness";

class ProgramExit extends Error {
  constructor(readonly exitCode: number) {
    super();
  }
}

interface CliProgramResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

async function runInMemoryHookAndWorktreeProgram(
  env: InMemoryWorktreePoolEnv,
  args: readonly string[],
  options: {
    readonly cliEnv: Readonly<Record<string, string | undefined>>;
    readonly stdin?: string;
  },
): Promise<CliProgramResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode = 0;
  const hookIo: HookProcessIo = {
    readStdin: async () => ({ ok: true, value: options.stdin }),
    writeStdout: (content) => {
      stdout.push(`${content}\n`);
    },
    writeStderr: (content) => {
      stderr.push(`${content}\n`);
    },
  };

  const program = createCliProgram({
    domains: [
      createHookDomain({
        env: options.cliEnv,
        fs: env.fs,
        envFileSystem: env.files.envFiles,
        transcriptFileSystem: env.files.transcripts,
        files: env.files.fileTree,
        methodologyTreeFs: env.files.methodologyTree,
        gitDeps: env.gitDeps,
        io: hookIo,
        processTable: env.processTable,
        claimRandomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()),
        selfPid: env.holder.pid,
      }),
      createWorktreeDomain({
        fs: env.fs,
        gitDeps: env.gitDeps,
        pathInfo: env.pathInfo,
        processTable: env.processTable,
        env: options.cliEnv,
        selfPid: env.holder.pid,
      }),
    ],
    processCwd: () => env.worktreePath,
    resolveProductDir: () => ({ productDir: env.worktreePath, isGitRepo: true }),
    writeStdout: (chunk) => stdout.push(chunk),
    writeStderr: (chunk) => stderr.push(chunk),
    setExitCode: (code) => {
      exitCode = code;
    },
    exit: (code) => {
      exitCode = code;
      throw new ProgramExit(code);
    },
  });

  try {
    await program.parseAsync(args, { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (error) {
    if (!(error instanceof ProgramExit)) throw error;
  }

  return { stdout: stdout.join(""), stderr: stderr.join(""), exitCode };
}

describe("hook CLI session-start in-memory scenarios", () => {
  it("claims the linked worktree under the Pi native session identity and reports it in worktree status", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const [sessionId, decoySessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
    const [timestamp, decoyTimestamp] = orderedDistinctTimestamps();
    const sessionStoreDir = posix.join(
      env.worktreesDir,
      sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
    );
    await env.files.writeDirectory(sessionStoreDir);
    const transcriptPath = posix.join(sessionStoreDir, agentSessionJsonlName(sessionId));
    await env.files.writeFile(
      transcriptPath,
      piTranscript({ sessionId, cwd: env.worktreePath, timestamp }),
    );
    await env.files.writeFile(
      posix.join(sessionStoreDir, agentSessionJsonlName(decoySessionId)),
      piTranscript({ sessionId: decoySessionId, cwd: env.worktreePath, timestamp: decoyTimestamp }),
    );

    const hookResult = await runInMemoryHookAndWorktreeProgram(
      env,
      [
        HOOK_CLI.COMMAND,
        HOOK_CLI.RUN,
        HOOK_EVENT.SESSION_START,
        HOOK_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      {
        cliEnv: {
          [AGENT_HOME_ENV.PI_SESSIONS]: sessionStoreDir,
          [CONTROLLING_PID_ENV]: String(holder.pid),
        },
        stdin: JSON.stringify({
          [HOOK_SESSION_START_PAYLOAD.AGENT]: AGENT_SESSION_KIND.PI,
          [HOOK_SESSION_START_PAYLOAD.CWD]: env.worktreePath,
          [HOOK_SESSION_START_PAYLOAD.TRANSCRIPT_PATH]: transcriptPath,
        }),
      },
    );

    expect(hookResult.exitCode, hookResult.stderr).toBe(0);
    expect(hookResult.stdout).toHaveLength(0);

    const statusResult = await runInMemoryHookAndWorktreeProgram(
      env,
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      { cliEnv: {} },
    );

    expect(statusResult.exitCode, statusResult.stderr).toBe(0);
    expect(JSON.parse(statusResult.stdout)).toEqual(
      expect.objectContaining({
        status: OCCUPANCY_STATUS.RUNNING,
        session: sessionId,
      }),
    );
    expect(JSON.parse(statusResult.stdout)).not.toEqual(
      expect.objectContaining({ session: decoySessionId }),
    );
  });

  it("ALWAYS: hook run accepts session-start as the first required event operand", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const envFile = posix.join(env.worktreesDir, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()));
    const cliEnv = {
      [CONTROLLING_PID_ENV]: String(holder.pid),
      [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: envFile,
    };

    const acceptedResult = await runInMemoryHookAndWorktreeProgram(
      env,
      [
        HOOK_CLI.COMMAND,
        HOOK_CLI.RUN,
        HOOK_EVENT.SESSION_START,
        HOOK_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      {
        cliEnv,
        stdin: JSON.stringify({
          [HOOK_SESSION_START_PAYLOAD.SESSION_ID]: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId()),
          [HOOK_SESSION_START_PAYLOAD.CWD]: env.worktreePath,
        }),
      },
    );
    const rejectedResult = await runInMemoryHookAndWorktreeProgram(
      env,
      [
        HOOK_CLI.COMMAND,
        HOOK_CLI.RUN,
        sampleLiteralTestValue(arbitraryUnknownHookEvent()),
        HOOK_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      { cliEnv },
    );

    expect(acceptedResult.exitCode, acceptedResult.stderr).toBe(0);
    expect(rejectedResult.exitCode).not.toBe(0);
    expect(rejectedResult.stderr).toContain(HOOK_ERROR.UNKNOWN_EVENT);
  });
});
