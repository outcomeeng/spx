/**
 * Worktree-occupancy test harness — controlled `ProcessProbe`, recording
 * `OccupancyFileSystem`, and in-memory worktree pool doubles passed through
 * dependency injection.
 *
 * @module testing/harnesses/worktree/harness
 */

import { randomBytes as nodeRandomBytes } from "node:crypto";
import { isAbsolute, join, relative } from "node:path";

import type { Result } from "@/config/types";
import {
  CONTROLLING_PID_ENV,
  type ControllingProcess,
  resolveControllingProcess,
} from "@/domains/worktree/controlling-process";
import {
  acquireClaim,
  type OccupancyFileSystem,
  type OccupancyFsOptions,
  type OccupancyWriteOptions,
  type ProcessProbe,
  removeClaim,
  removeClaimBySessionId,
  type WorktreeClaimRecord,
  writeClaim,
} from "@/domains/worktree/occupancy-store";
import type { ProcessTable } from "@/domains/worktree/process-table";
import type { WorktreePathInfo } from "@/domains/worktree/resolve";
import {
  GIT_COMMON_DIR_ARGS,
  GIT_CORE_BARE_ARGS,
  GIT_CORE_BARE_TRUE,
  GIT_REMOTE_GET_URL_ORIGIN_ARGS,
  GIT_SHOW_TOPLEVEL_ARGS,
  GIT_WORKTREE_LIST_PORCELAIN_ARGS,
  GIT_WORKTREE_PORCELAIN_ROOT_PREFIX,
  type GitDependencies,
} from "@/lib/git/root";
import { worktreesScopeDir } from "@/lib/state-store";
import type { TerminalText } from "@/lib/terminal-text/terminal-text";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { gitArgsEqual } from "@testing/harnesses/git-test-vocabulary";
import {
  createInMemoryHookFileSystem,
  type InMemoryHookFileSystem,
} from "@testing/harnesses/hooks/in-memory-claim-store";
import {
  createHolderProcessTable,
  createProcessTable,
  type ProcessTableEntry,
  type WorktreePoolHolder,
} from "@testing/harnesses/worktree/process-table";

export interface ProcessProbeState {
  readonly host: string;
  readonly alivePids: ReadonlySet<number>;
  readonly startTimes: ReadonlyMap<number, string>;
}

export function createProcessProbe(state: ProcessProbeState): ProcessProbe {
  return {
    currentHost: () => state.host,
    isAlive: (pid) => state.alivePids.has(pid),
    startTimeOf: (pid) => state.startTimes.get(pid),
  };
}

/** A probe under which `record`'s holder is alive on the same host with a matching start time. */
export function createLiveHolderProbe(record: WorktreeClaimRecord): ProcessProbe {
  return createProcessProbe({
    host: record.host,
    alivePids: new Set([record.pid]),
    startTimes: new Map([[record.pid, record.startedAt]]),
  });
}

/** A probe under which `record`'s holder process is not alive. */
export function createDeadHolderProbe(record: WorktreeClaimRecord): ProcessProbe {
  return createProcessProbe({ host: record.host, alivePids: new Set(), startTimes: new Map() });
}

/** A probe on a different host, so `record`'s liveness is undecidable off-host. */
export function createForeignHostProbe(record: WorktreeClaimRecord, otherHost: string): ProcessProbe {
  return createProcessProbe({
    host: otherHost,
    alivePids: new Set([record.pid]),
    startTimes: new Map([[record.pid, record.startedAt]]),
  });
}

/** A probe where `record`'s pid is alive but its live start time differs — a recycled pid. */
export function createRecycledPidProbe(record: WorktreeClaimRecord, liveStartTime: string): ProcessProbe {
  return createProcessProbe({
    host: record.host,
    alivePids: new Set([record.pid]),
    startTimes: new Map([[record.pid, liveStartTime]]),
  });
}

/** A probe where `record`'s pid is alive on the same host but its start time is unreadable. */
export function createUnreadableStartTimeProbe(record: WorktreeClaimRecord): ProcessProbe {
  return createProcessProbe({ host: record.host, alivePids: new Set([record.pid]), startTimes: new Map() });
}

/** Acquires the claim with `record` as both the claimant and the identity of the acquisition operation. */
export function acquireClaimAsOperation(
  worktreesDir: string,
  name: string,
  record: WorktreeClaimRecord,
  probe: ProcessProbe,
  options: OccupancyWriteOptions,
): ReturnType<typeof acquireClaim> {
  return acquireClaim(worktreesDir, name, record, probe, { ...options, operation: record });
}

/** Releases the claim with `owner` as both the releasing owner and the identity of the release operation. */
export function removeClaimAsOperation(
  worktreesDir: string,
  name: string,
  owner: WorktreeClaimRecord,
  probe: ProcessProbe,
  options: OccupancyFsOptions,
): ReturnType<typeof removeClaim> {
  return removeClaim(worktreesDir, name, owner, probe, { ...options, operation: owner });
}

/** Releases the claim held under `sessionId`, with `operation` as the identity of the release operation. */
export function removeClaimBySessionIdAsOperation(
  worktreesDir: string,
  name: string,
  sessionId: string,
  operation: WorktreeClaimRecord,
  probe: ProcessProbe,
  options: OccupancyFsOptions,
): ReturnType<typeof removeClaimBySessionId> {
  return removeClaimBySessionId(worktreesDir, name, sessionId, probe, { ...options, operation });
}

export interface ControllingProcessEvidence {
  readonly result: Result<ControllingProcess>;
  readonly processPid: number;
  readonly startedAt: string;
  readonly host: string;
}

export interface UnreadableControllingProcessEvidence {
  readonly result: Result<ControllingProcess>;
  readonly processPid: number;
  readonly host: string;
}

export interface InvalidControllingProcessEvidence {
  readonly result: Result<ControllingProcess>;
}

export function withControllingPidOverrideEvidence(
  callback: (evidence: ControllingProcessEvidence) => void,
): void {
  const host = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host());
  const startedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
  const [selfPid, overridePid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
  const table = createProcessTable({
    host,
    processes: new Map<number, ProcessTableEntry>([[overridePid, { startTime: startedAt, alive: true }]]),
  });
  callback({
    result: resolveControllingProcess(selfPid, table, { [CONTROLLING_PID_ENV]: String(overridePid) }),
    processPid: overridePid,
    startedAt,
    host,
  });
}

export function withUnreadableControllingPidOverrideEvidence(
  callback: (evidence: UnreadableControllingProcessEvidence) => void,
): void {
  const host = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host());
  const [selfPid, overridePid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
  const table = createProcessTable({
    host,
    processes: new Map<number, ProcessTableEntry>([[overridePid, { alive: true }]]),
  });
  callback({
    result: resolveControllingProcess(selfPid, table, { [CONTROLLING_PID_ENV]: String(overridePid) }),
    processPid: overridePid,
    host,
  });
}

function withAgentAncestorCommandEvidence(
  command: string,
  callback: (evidence: ControllingProcessEvidence) => void,
): void {
  const host = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host());
  const startedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
  const [selfPid, hookPid, agentPid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
  const table = createProcessTable({
    host,
    processes: new Map<number, ProcessTableEntry>([
      [selfPid, { ppid: hookPid }],
      [
        hookPid,
        {
          ppid: agentPid,
          command: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.nonAgentCommand()),
        },
      ],
      [agentPid, { command, startTime: startedAt, alive: true }],
    ]),
  });
  callback({ result: resolveControllingProcess(selfPid, table, {}), processPid: agentPid, startedAt, host });
}

export function withAgentAncestorEvidence(callback: (evidence: ControllingProcessEvidence) => void): void {
  withAgentAncestorCommandEvidence(sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.agentCommand()), callback);
}

export function withInterpretedAgentAncestorEvidence(
  callback: (evidence: ControllingProcessEvidence) => void,
): void {
  withAgentAncestorCommandEvidence(
    sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.interpretedAgentCommand()),
    callback,
  );
}

export function withPiControllingProcessEvidence(
  callback: (evidence: ControllingProcessEvidence) => void,
): void {
  withAgentAncestorCommandEvidence(
    sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.interpretedPiAgentCommand()),
    callback,
  );
}

export function withImmediateParentControllingProcessEvidence(
  callback: (evidence: ControllingProcessEvidence) => void,
): void {
  const host = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host());
  const startedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
  const [selfPid, parentPid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
  const table = createProcessTable({
    host,
    processes: new Map<number, ProcessTableEntry>([
      [selfPid, { ppid: parentPid }],
      [
        parentPid,
        {
          command: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.nonAgentCommand()),
          startTime: startedAt,
          alive: true,
        },
      ],
    ]),
  });
  callback({ result: resolveControllingProcess(selfPid, table, {}), processPid: parentPid, startedAt, host });
}

export function withIncidentalPiTextEvidence(callback: (evidence: ControllingProcessEvidence) => void): void {
  const host = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host());
  const startedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
  const [selfPid, parentPid, ancestorPid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
  const table = createProcessTable({
    host,
    processes: new Map<number, ProcessTableEntry>([
      [selfPid, { ppid: parentPid }],
      [
        parentPid,
        {
          ppid: ancestorPid,
          command: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.nonAgentCommand()),
          startTime: startedAt,
          alive: true,
        },
      ],
      [
        ancestorPid,
        {
          command: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.incidentalPiCommand()),
          startTime: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime()),
          alive: true,
        },
      ],
    ]),
  });
  callback({ result: resolveControllingProcess(selfPid, table, {}), processPid: parentPid, startedAt, host });
}

export function withInvalidParentPidEvidence(callback: (evidence: InvalidControllingProcessEvidence) => void): void {
  const selfPid = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.pid());
  const table = createProcessTable({
    host: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host()),
    processes: new Map<number, ProcessTableEntry>([
      [selfPid, { ppid: 0 }],
      [0, { alive: true }],
    ]),
  });
  callback({ result: resolveControllingProcess(selfPid, table, {}) });
}

export const OCCUPANCY_FS_OP = {
  MKDIR: "mkdir",
  WRITE_FILE: "writeFile",
  RENAME: "rename",
  SYMLINK: "symlink",
  READLINK: "readlink",
  READ_FILE: "readFile",
  RM: "rm",
} as const;

export type OccupancyFsOp = (typeof OCCUPANCY_FS_OP)[keyof typeof OCCUPANCY_FS_OP];

export interface OccupancyFsCall {
  readonly op: OccupancyFsOp;
  readonly paths: readonly string[];
}

export interface RecordingOccupancyFileSystem extends OccupancyFileSystem {
  readonly calls: readonly OccupancyFsCall[];
}

/**
 * Wraps a backing filesystem, delegating every operation to it while appending
 * each call's op and path arguments to `calls`, so a test can assert the
 * temp-then-rename ordering the atomic-write contract requires.
 */
export function createRecordingOccupancyFileSystem(backing: OccupancyFileSystem): RecordingOccupancyFileSystem {
  const calls: OccupancyFsCall[] = [];
  return {
    calls,
    mkdir: async (path, options) => {
      calls.push({ op: OCCUPANCY_FS_OP.MKDIR, paths: [path] });
      await backing.mkdir(path, options);
    },
    writeFile: async (path, data) => {
      calls.push({ op: OCCUPANCY_FS_OP.WRITE_FILE, paths: [path] });
      await backing.writeFile(path, data);
    },
    rename: async (from, to) => {
      calls.push({ op: OCCUPANCY_FS_OP.RENAME, paths: [from, to] });
      await backing.rename(from, to);
    },
    symlink: async (target, path) => {
      calls.push({ op: OCCUPANCY_FS_OP.SYMLINK, paths: [target, path] });
      await backing.symlink(target, path);
    },
    readlink: async (path) => {
      calls.push({ op: OCCUPANCY_FS_OP.READLINK, paths: [path] });
      return backing.readlink(path);
    },
    readFile: async (path, encoding) => {
      calls.push({ op: OCCUPANCY_FS_OP.READ_FILE, paths: [path] });
      return backing.readFile(path, encoding);
    },
    rm: async (path, options) => {
      calls.push({ op: OCCUPANCY_FS_OP.RM, paths: [path] });
      await backing.rm(path, options);
    },
  };
}

/** An in-memory file-system path probe classifying files vs directories or missing paths. */
export function createInMemoryWorktreePathInfo(files: InMemoryHookFileSystem): WorktreePathInfo {
  return {
    isExistingNonDirectory: async (path: string) => {
      try {
        await files.readText(path);
        return true;
      } catch {
        return false;
      }
    },
  };
}

function isPathInsideOrEqual(root: string, candidate: string): boolean {
  const relativePath = relative(root, candidate);
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

/**
 * A path-aware git runner for an in-memory bare-repository worktree pool whose
 * worktrees live at `worktreeRoots` beside `commonDir`.
 */
export function createInMemoryPoolGitDependencies(options: {
  readonly commonDir: string;
  readonly worktreeRoots: readonly string[];
  readonly files?: InMemoryHookFileSystem;
}): GitDependencies {
  const resolveRoot = async (cwd: string | undefined): Promise<string | undefined> => {
    if (cwd === undefined) return options.worktreeRoots[0];
    let resolvedCwd = cwd;
    if (options.files !== undefined) {
      try {
        resolvedCwd = await options.files.transcripts.realPath(cwd);
      } catch {
        return undefined;
      }
    }
    return options.worktreeRoots.find((root) => isPathInsideOrEqual(root, resolvedCwd));
  };

  return {
    execa: async (_command, args, commandOptions) => {
      const root = await resolveRoot(commandOptions?.cwd);
      if (root === undefined) {
        return { exitCode: 1, stdout: "", stderr: "" };
      }
      if (gitArgsEqual(args, GIT_SHOW_TOPLEVEL_ARGS)) {
        return { exitCode: 0, stdout: root, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_COMMON_DIR_ARGS)) {
        return { exitCode: 0, stdout: options.commonDir, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_REMOTE_GET_URL_ORIGIN_ARGS)) {
        return { exitCode: 1, stdout: "", stderr: "" };
      }
      if (gitArgsEqual(args, GIT_WORKTREE_LIST_PORCELAIN_ARGS)) {
        return {
          exitCode: 0,
          stdout: options.worktreeRoots.map((entry) => `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${entry}`).join("\n\n"),
          stderr: "",
        };
      }
      if (gitArgsEqual(args, GIT_CORE_BARE_ARGS)) {
        return { exitCode: 0, stdout: GIT_CORE_BARE_TRUE, stderr: "" };
      }
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  };
}

/** An in-memory bare-repository worktree pool with claims, git answers, and path probing. */
export interface InMemoryWorktreePoolEnv {
  readonly worktreePath: string;
  readonly container: string;
  readonly commonDir: string;
  readonly worktreesDir: string;
  readonly worktree: (name: string) => string;
  readonly processTable: ProcessTable;
  readonly fs: OccupancyFileSystem;
  readonly files: InMemoryHookFileSystem;
  readonly gitDeps: GitDependencies;
  readonly pathInfo: WorktreePathInfo;
  readonly holder: WorktreePoolHolder;
}

const BARE_DIR_NAME = ".bare";

/** Creates an in-memory bare-repository worktree pool for level-1 worktree CLI tests. */
export async function createInMemoryWorktreePoolEnv(options: {
  readonly worktreeName: string;
  readonly extraWorktreeNames?: readonly string[];
  readonly holder: WorktreePoolHolder;
}): Promise<InMemoryWorktreePoolEnv> {
  const container = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const commonDir = join(container, BARE_DIR_NAME);
  const worktreesDir = worktreesScopeDir(container);
  const allNames = [options.worktreeName, ...(options.extraWorktreeNames ?? [])];
  const worktree = (name: string): string => join(container, name);
  const worktreeRoots = allNames.map(worktree);
  const files = createInMemoryHookFileSystem();
  await files.writeDirectory(container);
  await files.writeDirectory(commonDir);
  for (const root of worktreeRoots) {
    await files.writeDirectory(root);
  }

  return {
    worktreePath: worktree(options.worktreeName),
    container,
    commonDir,
    worktreesDir,
    worktree,
    processTable: createHolderProcessTable(options.holder),
    fs: files.claims,
    files,
    gitDeps: createInMemoryPoolGitDependencies({ commonDir, worktreeRoots, files }),
    pathInfo: createInMemoryWorktreePathInfo(files),
    holder: options.holder,
  };
}

/**
 * A git runner reporting one pool worktree whose root is exactly `worktreeRoot`,
 * so a caller can drive worktree resolution over a root it chose — including one
 * carrying bytes a terminal would read as commands — without creating that path
 * on a real filesystem.
 */
export function poolWorktreeGitDependencies(options: {
  readonly worktreeRoot: string;
  readonly commonDir: string;
}): GitDependencies {
  const isInsideWorktree = (candidate: string | undefined): boolean =>
    candidate === undefined || isPathInsideOrEqual(options.worktreeRoot, candidate);
  return {
    execa: async (_command, args, commandOptions) => {
      // Only a directory inside the pool worktree resolves to it, so a caller can drive both the
      // resolved and the refused path from the same runner.
      if (gitArgsEqual(args, GIT_SHOW_TOPLEVEL_ARGS)) {
        return isInsideWorktree(commandOptions?.cwd)
          ? { exitCode: 0, stdout: options.worktreeRoot, stderr: "" }
          : { exitCode: 1, stdout: "", stderr: "" };
      }
      if (gitArgsEqual(args, GIT_COMMON_DIR_ARGS)) {
        return { exitCode: 0, stdout: options.commonDir, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_WORKTREE_LIST_PORCELAIN_ARGS)) {
        return {
          exitCode: 0,
          stdout: `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${options.worktreeRoot}`,
          stderr: "",
        };
      }
      if (gitArgsEqual(args, GIT_CORE_BARE_ARGS)) {
        return { exitCode: 0, stdout: GIT_CORE_BARE_TRUE, stderr: "" };
      }
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  };
}

/**
 * Writes a claim into a store whose filesystem fails with `failureMessage`,
 * and returns the store's outcome. A real filesystem cannot be made to fail with a
 * chosen message, so the boundary is a controlled implementation raising the error
 * the store then reports — the failure-simulation case. The claim name and record are
 * incidental to the failure, so this harness draws them.
 */
export async function failedClaimWrite(failureMessage: string): Promise<Result<string, TerminalText>> {
  const fail = (): never => {
    throw new Error(failureMessage);
  };
  const failingFs: OccupancyFileSystem = {
    mkdir: () => Promise.reject(new Error(failureMessage)),
    writeFile: fail,
    rename: fail,
    symlink: fail,
    readlink: fail,
    readFile: fail,
    rm: fail,
  };

  return writeClaim(
    sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot()),
    sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
    sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord()),
    { fs: failingFs, randomBytes: nodeRandomBytes },
  );
}
