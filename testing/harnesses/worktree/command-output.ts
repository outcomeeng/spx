/**
 * Worktree command-output harness — runs `spx worktree status` against a worktree
 * git reports at a caller-chosen root, with an in-memory claim store and a
 * controlled process table reporting the claim's holder alive.
 *
 * The root never exists on disk: a caller drives paths carrying bytes a terminal
 * reads as commands, which no test should create in a real pool. The report is
 * assembled from a claim the occupancy store wrote and read back in memory.
 *
 * @module testing/harnesses/worktree/command-output
 */

import { randomBytes as nodeRandomBytes } from "node:crypto";
import { join } from "node:path";

import { statusCommand, type WorktreeStatusError } from "@/commands/worktree/index";
import type { Result } from "@/config/types";
import { type WorktreeClaimRecord, writeClaim } from "@/domains/worktree/occupancy-store";
import type { WorktreePathInfo } from "@/domains/worktree/resolve";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import type { TerminalText } from "@/lib/terminal-text/terminal-text";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createInMemoryHookFileSystem } from "@testing/harnesses/hooks/in-memory-claim-store";
import { poolWorktreeGitDependencies } from "@testing/harnesses/worktree/harness";
import { createProcessTable, type ProcessTableEntry } from "@testing/harnesses/worktree/process-table";

const STATUS_WORKTREES_DIR = "worktrees";
const STATUS_COMMON_DIR = ".bare";

/** The status outcome a harness invocation produced, for the linked test to judge. */
export type WorktreeStatusOutcome = Result<TerminalText, WorktreeStatusError>;

/** No status target under test exists on disk, so the path probe reports every target absent. */
const absentPathInfo: WorktreePathInfo = {
  isExistingNonDirectory: async () => false,
};

/** A refusal is decided during resolution, so status never consults the process table. */
const UNCONSULTED_HOST = "";

export interface WorktreeStatusReportRequest {
  /** The worktree root git reports for the running directory. */
  readonly worktreeRoot: string;
  /** The claim written into the store before status runs. */
  readonly claim: WorktreeClaimRecord;
  /** The holder process's command, as the process table reports it. */
  readonly holderCommand: string;
  /** The `--format` value; omitted selects the text report. */
  readonly format?: string;
}

/**
 * Writes `claim` for the worktree at `worktreeRoot` into an in-memory claim store,
 * runs `spx worktree status` against that worktree with its holder reported
 * alive, and hands the outcome to `callback`.
 */
export async function withWorktreeStatusReport(
  request: WorktreeStatusReportRequest,
  callback: (status: WorktreeStatusOutcome) => void,
): Promise<void> {
  const root = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const worktreesDir = join(root, STATUS_WORKTREES_DIR);
  const commonDir = join(root, STATUS_COMMON_DIR);
  const fs = createInMemoryHookFileSystem().claims;
  const written = await writeClaim(worktreesDir, worktreeClaimName(request.worktreeRoot), request.claim, {
    fs,
    randomBytes: nodeRandomBytes,
  });
  if (!written.ok) throw new Error(`status-report harness could not write the claim: ${written.error}`);

  callback(
    await statusCommand({
      cwd: request.worktreeRoot,
      format: request.format,
      fs,
      gitDeps: poolWorktreeGitDependencies({ worktreeRoot: request.worktreeRoot, commonDir }),
      pathInfo: absentPathInfo,
      processTable: createProcessTable({
        host: request.claim.host,
        processes: new Map<number, ProcessTableEntry>([
          [request.claim.pid, {
            alive: true,
            startTime: request.claim.startedAt,
            command: request.holderCommand,
          }],
        ]),
      }),
      worktreesDir,
    }),
  );
}

export interface WorktreeStatusRefusalRequest {
  /** The worktree root git reports for the running directory. */
  readonly worktreeRoot: string;
  /** The status operand, denoting no worktree the runner reports. */
  readonly target: string;
}

/**
 * Runs `spx worktree status` against a target outside every worktree the git
 * runner reports, and returns the outcome. No claim is written and no store is
 * created: resolution refuses the target before any occupancy is read.
 */
export async function worktreeStatusRefusal(
  request: WorktreeStatusRefusalRequest,
): Promise<WorktreeStatusOutcome> {
  const gitStateDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  return statusCommand({
    cwd: request.worktreeRoot,
    worktrees: [request.target],
    fs: createInMemoryHookFileSystem().claims,
    gitDeps: poolWorktreeGitDependencies({ worktreeRoot: request.worktreeRoot, commonDir: gitStateDir }),
    pathInfo: absentPathInfo,
    processTable: createProcessTable({ host: UNCONSULTED_HOST, processes: new Map() }),
    worktreesDir: gitStateDir,
  });
}
