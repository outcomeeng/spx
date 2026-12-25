/**
 * Level-2 harness that runs the `session-start` hook over an in-memory worktree pool and over a
 * real git worktree, so a test compares the claim and the env file each run leaves.
 *
 * @module testing/harnesses/hooks/worktree-claim-boundary
 */

import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { HOOK_ENV_FILE, HOOK_SESSION_START_ENV, HOOK_SESSION_START_PAYLOAD } from "@/domains/hooks/session-start";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import { type OccupancyFileSystem, readClaim, type WorktreeClaimRecord } from "@/domains/worktree/occupancy-store";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { type HookEnvFileSystem, runSessionStartHook } from "@/interfaces/hooks/session-start";
import { defaultGitDependencies, type GitDependencies } from "@/lib/git/root";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import {
  createInMemoryWorktreePool,
  type InMemoryWorktreePool,
} from "@testing/harnesses/hooks/in-memory-worktree-pool";
import { withWorktreePool, type WorktreePoolEnv } from "@testing/harnesses/worktree/boundary-harness";
import type { WorktreePoolHolder } from "@testing/harnesses/worktree/process-table";

/** What one run of the hook left behind. */
export interface WorktreeClaimObservation {
  readonly holder: WorktreePoolHolder;
  /** The absolute path of each file in the claims directory. */
  readonly claimPaths: readonly string[];
  /** The claim recorded for the worktree. */
  readonly claim: WorktreeClaimRecord | undefined;
  /** The text of the hook env file. */
  readonly envContent: string;
}

interface ClaimPorts {
  readonly envFileSystem?: HookEnvFileSystem;
  readonly fs: OccupancyFileSystem;
  readonly gitDeps: GitDependencies;
}

async function runClaimingHook(
  pool: InMemoryWorktreePool | WorktreePoolEnv,
  ports: ClaimPorts,
  sessionId: string,
): Promise<string> {
  const envFile = join(pool.container, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()));
  const result = await runSessionStartHook({
    ...ports,
    claimRandomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()),
    compactStdout: false,
    content: JSON.stringify({
      [HOOK_SESSION_START_PAYLOAD.SESSION_ID]: sessionId,
      [HOOK_SESSION_START_PAYLOAD.CWD]: pool.worktreePath,
    }),
    cwd: pool.container,
    env: {
      [CONTROLLING_PID_ENV]: String(pool.holder.pid),
      [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: envFile,
    },
    envFile,
    processTable: pool.processTable,
    selfPid: pool.holder.pid,
    worktreesDir: pool.worktreesDir,
  });
  if (!result.ok) throw new Error(result.error);
  return envFile;
}

async function claimOf(
  pool: InMemoryWorktreePool | WorktreePoolEnv,
  fs: OccupancyFileSystem,
): Promise<WorktreeClaimRecord | undefined> {
  const claim = await readClaim(pool.worktreesDir, worktreeClaimName(basename(pool.worktreePath)), { fs });
  if (!claim.ok) throw new Error(claim.error);
  return claim.value;
}

/** Runs the hook over an in-memory claim store with scripted git answers. */
export async function observeInMemoryWorktreeClaim(sessionId: string): Promise<WorktreeClaimObservation> {
  const pool = await createInMemoryWorktreePool();
  const { claims: fs, envFiles: envFileSystem } = pool.files;
  const envFile = await runClaimingHook(pool, { envFileSystem, fs, gitDeps: pool.gitDeps }, sessionId);
  return {
    holder: pool.holder,
    claimPaths: pool.files.list(pool.worktreesDir).map((name) => join(pool.worktreesDir, name)),
    claim: await claimOf(pool, fs),
    envContent: await pool.files.readText(envFile),
  };
}

/** Runs the hook over a temporary git worktree. */
export async function observeRealWorktreeClaim(sessionId: string): Promise<WorktreeClaimObservation> {
  const observations: WorktreeClaimObservation[] = [];
  await withWorktreePool(
    {
      worktreeName: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
      holder: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder()),
    },
    async (pool) => {
      const envFile = await runClaimingHook(pool, { fs: pool.fs, gitDeps: defaultGitDependencies }, sessionId);
      observations.push({
        holder: pool.holder,
        claimPaths: (await readdir(pool.worktreesDir)).map((name) => join(pool.worktreesDir, name)),
        claim: await claimOf(pool, pool.fs),
        envContent: await readFile(envFile, HOOK_ENV_FILE.ENCODING),
      });
    },
  );
  const observation = observations.at(0);
  if (observation === undefined) throw new Error("the real worktree pool ran no hook");
  return observation;
}
