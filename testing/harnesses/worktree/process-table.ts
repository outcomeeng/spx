/**
 * A controlled process table for tests of behavior that reads which process holds a worktree.
 *
 * @module testing/harnesses/worktree/process-table
 */

import type { ProcessTable } from "@/domains/worktree/process-table";

/** One process's facts in a controlled {@link createProcessTable}. */
export interface ProcessTableEntry {
  readonly ppid?: number;
  readonly command?: string;
  readonly startTime?: string;
  readonly alive?: boolean;
}

export interface ProcessTableState {
  readonly host: string;
  readonly processes: ReadonlyMap<number, ProcessTableEntry>;
}

/** A controlled {@link ProcessTable} answering ancestry, command, liveness, and start time from caller state. */
export function createProcessTable(state: ProcessTableState): ProcessTable {
  const entry = (pid: number): ProcessTableEntry | undefined => state.processes.get(pid);
  return {
    currentHost: () => state.host,
    isAlive: (pid) => entry(pid)?.alive ?? false,
    startTimeOf: (pid) => entry(pid)?.startTime,
    parentOf: (pid) => entry(pid)?.ppid,
    commandOf: (pid) => entry(pid)?.command,
  };
}

/** The process a worktree pool's process table reports alive on its host. */
export interface WorktreePoolHolder {
  readonly pid: number;
  readonly host: string;
  readonly startedAt: string;
}

/** A process table under which `holder` is the one process alive. */
export function createHolderProcessTable(holder: WorktreePoolHolder): ProcessTable {
  return createProcessTable({
    host: holder.host,
    processes: new Map<number, ProcessTableEntry>([
      [holder.pid, { alive: true, startTime: holder.startedAt }],
    ]),
  });
}
