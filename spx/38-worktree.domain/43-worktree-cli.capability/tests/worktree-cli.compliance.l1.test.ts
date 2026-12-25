import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { OCCUPANCY_ERROR, OCCUPANCY_STATUS } from "@/domains/worktree/occupancy-store";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { WORKTREE_CLI, type WorktreeDomainDependencies } from "@/interfaces/cli/worktree";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import {
  runWorktreeProgram,
  worktreeClaimArgs,
  worktreeJsonStatusArgs,
  type WorktreeProgramResult,
} from "@testing/harnesses/worktree/cli-program";
import { createInMemoryWorktreePoolEnv, type InMemoryWorktreePoolEnv } from "@testing/harnesses/worktree/harness";
import { readClaimOrThrow } from "@testing/harnesses/worktree/occupancy-fs-wrapper";

function runComplianceProgram(
  env: InMemoryWorktreePoolEnv,
  args: readonly string[],
  cwd: string,
  overrides?: Partial<WorktreeDomainDependencies>,
): Promise<WorktreeProgramResult> {
  return runWorktreeProgram(env, args, cwd, { exitOverride: true, overrides });
}

describe("worktree CLI compliance", () => {
  it("ALWAYS: claim exits non-zero and preserves the live holder when the worktree is already claimed", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const [firstSessionId, secondSessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });

    const first = await runComplianceProgram(
      env,
      worktreeClaimArgs(firstSessionId, env.worktreesDir),
      env.worktreePath,
    );
    expect(first.exitCode).toBe(0);
    expect(first.stdout).toHaveLength(0);

    const second = await runComplianceProgram(
      env,
      worktreeClaimArgs(secondSessionId, env.worktreesDir),
      env.worktreePath,
    );

    expect(second.exitCode).not.toBe(0);
    expect(second.stdout).toHaveLength(0);
    expect(second.stderr).toContain(OCCUPANCY_ERROR.CLAIM_HELD);
    const claim = await readClaimOrThrow(env.worktreesDir, worktreeClaimName(env.worktreePath), env.fs);
    expect(claim?.sessionId).toBe(firstSessionId);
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

    const claim = await runComplianceProgram(env, worktreeClaimArgs(sessionId, env.worktreesDir), firstPath);
    expect(claim.exitCode).toBe(0);

    const all = await runComplianceProgram(
      env,
      worktreeJsonStatusArgs(env.worktreesDir, [WORKTREE_CLI.ALL_FLAG]),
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

    const missingSessionOption = await runComplianceProgram(
      env,
      [WORKTREE_CLI.COMMAND, WORKTREE_CLI.CLAIM, WORKTREE_CLI.WORKTREES_DIR_FLAG, env.worktreesDir],
      env.worktreePath,
      { env: {} },
    );
    expect(missingSessionOption.exitCode).not.toBe(0);
    expect(missingSessionOption.stderr.length).toBeGreaterThan(0);

    const outsideStatus = await runComplianceProgram(
      env,
      [WORKTREE_CLI.COMMAND, WORKTREE_CLI.STATUS, outsideDir, WORKTREE_CLI.WORKTREES_DIR_FLAG, env.worktreesDir],
      env.worktreePath,
    );
    expect(outsideStatus.exitCode).not.toBe(0);
    expect(outsideStatus.stderr.length).toBeGreaterThan(0);
  });
});
