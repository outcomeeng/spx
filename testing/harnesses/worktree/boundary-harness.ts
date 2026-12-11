/**
 * Real-boundary worktree test harness — built CLI execution and real bare-repository
 * pool provisioning for level-2 tests.
 *
 * @module testing/harnesses/worktree/boundary-harness
 */

import { execa } from "execa";

import type { OccupancyFileSystem } from "@/domains/worktree/occupancy-store";
import type { ProcessTable } from "@/domains/worktree/process-table";
import { defaultOccupancyFileSystem } from "@/lib/worktree-occupancy-file-system";
import { CLI_PATH, NODE_EXECUTABLE } from "@testing/harnesses/constants";
import { withTempDir } from "@testing/harnesses/with-temp-dir";
import { withWorktreeLayoutEnv } from "@testing/harnesses/worktree-layout/worktree-layout";
import { createHolderProcessTable, type WorktreePoolHolder } from "@testing/harnesses/worktree/process-table";

/** The result of running the built `spx` executable in a worktree CLI test. */
export interface SpxCliResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

/** Runs the built `spx` executable with `args`, the given environment overlay, and working directory. */
export async function runWorktreeCli(
  args: readonly string[],
  env: Readonly<Record<string, string>>,
  cwd: string,
  input?: string,
): Promise<SpxCliResult> {
  const result = await execa(NODE_EXECUTABLE, [CLI_PATH, ...args], {
    cwd,
    env: { ...process.env, ...env },
    input,
    reject: false,
  });
  return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode ?? 1 };
}

/** A real pool worktree plus the controlled occupancy machinery a claim/status round-trip needs. */
export interface WorktreePoolEnv {
  /** Absolute path of the provisioned pool worktree. */
  readonly worktreePath: string;
  /** The pool container directory (parent of the worktree). */
  readonly container: string;
  /** A temp `.spx/worktrees` scope directory the claim and status share. */
  readonly worktreesDir: string;
  /** A controlled process table reporting the holder alive on its host. */
  readonly processTable: ProcessTable;
  /** The real filesystem adapter used by command-level occupancy tests. */
  readonly fs: OccupancyFileSystem;
  /** The holder process the table reports alive. */
  readonly holder: WorktreePoolHolder;
}

const WORKTREE_POOL_WORKTREES_PREFIX = "spx-occupancy-worktrees-";

/**
 * Composes a real bare-repository pool worktree (via {@link withWorktreeLayoutEnv})
 * with a temp `.spx/worktrees` directory and a controlled process table reporting
 * `holder` alive, so a claim from the worktree and a later status against it share a
 * deterministic liveness axis — isolating the worktree-name resolution under test.
 */
export async function withWorktreePool(
  options: { readonly worktreeName: string; readonly holder: WorktreePoolHolder },
  callback: (env: WorktreePoolEnv) => Promise<void>,
): Promise<void> {
  await withWorktreeLayoutEnv(
    { bare: true, worktrees: [{ name: options.worktreeName }] },
    (layout) =>
      withTempDir(WORKTREE_POOL_WORKTREES_PREFIX, async (worktreesDir) => {
        await callback({
          worktreePath: layout.worktree(options.worktreeName),
          container: layout.container,
          worktreesDir,
          processTable: createHolderProcessTable(options.holder),
          fs: defaultOccupancyFileSystem,
          holder: options.holder,
        });
      }),
  );
}
