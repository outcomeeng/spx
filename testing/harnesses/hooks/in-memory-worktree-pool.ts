/**
 * An in-memory worktree pool for level-1 hook tests: one linked worktree whose git answers are
 * scripted, the process that holds it, and the in-memory file system its claims live in.
 *
 * @module testing/harnesses/hooks/in-memory-worktree-pool
 */

import { posix } from "node:path";

import type { ProcessTable } from "@/domains/worktree/process-table";
import { GIT_SHOW_TOPLEVEL_ARGS, type GitDependencies } from "@/lib/git/root";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import {
  createInMemoryHookFileSystem,
  type InMemoryHookFileSystem,
} from "@testing/harnesses/hooks/in-memory-claim-store";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";
import { createHolderProcessTable, type WorktreePoolHolder } from "@testing/harnesses/worktree/process-table";

const CONTAINER = "/in-memory-pool";
const WORKTREES_DIR = "/in-memory-worktrees";
const GIT_SUCCESS_EXIT_CODE = 0;

/** A pool worktree that exists only in memory, with everything a hook reads to claim it. */
export interface InMemoryWorktreePool {
  /** Absolute path of the pool worktree. */
  readonly worktreePath: string;
  /** The pool container directory, the worktree's parent. */
  readonly container: string;
  /** The `.spx/worktrees` scope directory claims are written to. */
  readonly worktreesDir: string;
  /** The process the table reports alive. */
  readonly holder: WorktreePoolHolder;
  readonly processTable: ProcessTable;
  /** The git runner that answers the worktree's root. */
  readonly gitDeps: GitDependencies;
  readonly files: InMemoryHookFileSystem;
}

/** A pool of one worktree, named and held as the worktree generators draw. */
export async function createInMemoryWorktreePool(): Promise<InMemoryWorktreePool> {
  const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
  const worktreePath = posix.join(CONTAINER, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()));
  const files = createInMemoryHookFileSystem();
  await files.writeDirectory(worktreePath);
  return {
    worktreePath,
    container: CONTAINER,
    worktreesDir: WORKTREES_DIR,
    holder,
    processTable: createHolderProcessTable(holder),
    gitDeps: createRecordingGitRunner({
      commands: [
        { args: GIT_SHOW_TOPLEVEL_ARGS, exitCode: GIT_SUCCESS_EXIT_CODE, stdout: worktreePath, stderr: "" },
      ],
    }),
    files,
  };
}
