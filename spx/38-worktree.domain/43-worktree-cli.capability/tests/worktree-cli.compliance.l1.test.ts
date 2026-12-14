import { type Command, CommanderError } from "commander";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { WORKTREE_STATUS_FORMAT } from "@/commands/worktree/index";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import { OCCUPANCY_ERROR, OCCUPANCY_STATUS, readClaim } from "@/domains/worktree/occupancy-store";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { createWorktreeDomain, WORKTREE_CLI, type WorktreeDomainDependencies } from "@/interfaces/cli/worktree";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { createInMemoryWorktreePoolEnv, type InMemoryWorktreePoolEnv } from "@testing/harnesses/worktree/harness";

class ProgramExit extends Error {
  constructor(readonly exitCode: number) {
    super();
  }
}

interface WorktreeProgramResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

function applyExitOverride(command: Command): void {
  command.exitOverride();
  for (const subcommand of command.commands) {
    applyExitOverride(subcommand);
  }
}

async function runWorktreeProgram(
  env: InMemoryWorktreePoolEnv,
  args: readonly string[],
  cwd: string,
  overrides: Partial<WorktreeDomainDependencies> = {},
): Promise<WorktreeProgramResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode = 0;

  const program = createCliProgram({
    domains: [
      createWorktreeDomain({
        fs: env.fs,
        gitDeps: env.gitDeps,
        pathInfo: env.pathInfo,
        processTable: env.processTable,
        env: { [CONTROLLING_PID_ENV]: String(env.holder.pid) },
        selfPid: env.holder.pid,
        ...overrides,
      }),
    ],
    processCwd: () => cwd,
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
  applyExitOverride(program);

  try {
    await program.parseAsync(args, { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (error) {
    if (error instanceof ProgramExit) {
      // Captured in exitCode above.
    } else if (error instanceof CommanderError) {
      exitCode = error.exitCode;
    } else {
      throw error;
    }
  }

  return { stdout: stdout.join(""), stderr: stderr.join(""), exitCode };
}

describe("worktree CLI compliance", () => {
  it("ALWAYS: claim exits non-zero and preserves the live holder when the worktree is already claimed", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const [firstSessionId, secondSessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });

    const first = await runWorktreeProgram(
      env,
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.CLAIM,
        WORKTREE_CLI.SESSION_ID_FLAG,
        firstSessionId,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      env.worktreePath,
    );
    expect(first.exitCode).toBe(0);
    expect(first.stdout).toHaveLength(0);

    const second = await runWorktreeProgram(
      env,
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.CLAIM,
        WORKTREE_CLI.SESSION_ID_FLAG,
        secondSessionId,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      env.worktreePath,
    );

    expect(second.exitCode).not.toBe(0);
    expect(second.stdout).toHaveLength(0);
    expect(second.stderr).toContain(OCCUPANCY_ERROR.CLAIM_HELD);
    const claim = await readClaim(env.worktreesDir, worktreeClaimName(env.worktreePath), { fs: env.fs });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);
    expect(claim.value?.sessionId).toBe(firstSessionId);
  });

  it("ALWAYS: status --all --format json writes parseable records for every git-observed worktree and exits 0", async () => {
    const [firstName, secondName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const env = await createInMemoryWorktreePoolEnv({
      worktreeName: firstName,
      extraWorktreeNames: [secondName],
      holder,
    });
    const firstPath = env.worktree(firstName);
    const secondPath = env.worktree(secondName);

    const claim = await runWorktreeProgram(
      env,
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.CLAIM,
        WORKTREE_CLI.SESSION_ID_FLAG,
        sessionId,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      firstPath,
    );
    expect(claim.exitCode).toBe(0);

    const all = await runWorktreeProgram(
      env,
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        WORKTREE_CLI.ALL_FLAG,
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      firstPath,
    );

    expect(all.exitCode).toBe(0);
    expect(JSON.parse(all.stdout)).toEqual([
      {
        status: OCCUPANCY_STATUS.RUNNING,
        worktree: worktreeClaimName(firstPath),
        pid: holder.pid,
        session: sessionId,
        host: holder.host,
      },
      {
        status: OCCUPANCY_STATUS.FREE,
        worktree: worktreeClaimName(secondPath),
      },
    ]);
  });

  it("ALWAYS: a subcommand exits non-zero with a stderr diagnostic when its operation fails", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const missingTarget = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.writeToken());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const outsideDir = join(env.container, missingTarget);

    const missingSessionOption = await runWorktreeProgram(
      env,
      [WORKTREE_CLI.COMMAND, WORKTREE_CLI.CLAIM, WORKTREE_CLI.WORKTREES_DIR_FLAG, env.worktreesDir],
      env.worktreePath,
      { env: {} },
    );
    expect(missingSessionOption.exitCode).not.toBe(0);
    expect(missingSessionOption.stderr.length).toBeGreaterThan(0);

    const outsideStatus = await runWorktreeProgram(
      env,
      [WORKTREE_CLI.COMMAND, WORKTREE_CLI.STATUS, outsideDir, WORKTREE_CLI.WORKTREES_DIR_FLAG, env.worktreesDir],
      env.worktreePath,
    );
    expect(outsideStatus.exitCode).not.toBe(0);
    expect(outsideStatus.stderr.length).toBeGreaterThan(0);
  });
});
