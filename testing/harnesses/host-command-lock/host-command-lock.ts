/**
 * Harness for the host command lock: one in-memory host on which several guards run at once.
 *
 * The host stands in for every outside dependency of the guard. One virtual clock wakes sleeping
 * guards and scripted events in the order of their time, and moves only once nothing else can run.
 * Files are inodes with names, owners, modification times, and hard links; an exclusive lock
 * belongs to one open file description and lasts while any copy of it is open. A guard can be
 * stopped, resumed, or killed while it waits, or halted right after one step on its ticket. The
 * processor counts idle and busy time for each logical CPU, and the test exits the children.
 *
 * Nothing here starts a process, takes a kernel lock, sends a signal, or reads host load. The
 * evidence covers the guard's own handling of these properties and says nothing about the kernel's.
 *
 * Every member returns handles and observations; the linked tests own every predicate.
 *
 * @module host-command-lock/testing/host-command-lock
 */
import {
  createHostCommandLock,
  type Environment,
  type HolderRecord,
  type HostCommandLockDeps,
  type HostCommandLockFilesystem,
  LOCK_ENV,
  type LockBinding,
  type Platform,
  RESULT_STATUS,
  type RunReport,
  type RunRequest,
  SUPPORTED_PLATFORM,
} from "@/lib/host-command-lock";
import {
  createGuardedSupervisor,
  createSignalSuspender,
  GUARDED_DESCRIPTOR_NUMBER,
  GUARDED_SIGNALS,
  type GuardedSpawn,
  type GuardedSupervisionRequest,
  type GuardedSupervisor,
  INHERITED_STDIO,
} from "@/lib/process-lifecycle";
import {
  arbitraryCommand,
  arbitraryCpuCount,
  arbitraryHostIdentity,
  FULLY_IDLE_PERCENT,
  type HostIdentity,
  NORMAL_MEMORY_PRESSURE_LEVEL,
} from "@testing/generators/host-command-lock/host-command-lock";
import { arbitrarySpawnFailureMessage } from "@testing/generators/process-lifecycle/guarded-supervision";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  DeliveringSignalTarget,
  RecordingGuardedChild,
} from "@testing/harnesses/process-lifecycle/guarded-supervision";
import type { SpawnOptions } from "node:child_process";
import { basename, dirname, join } from "node:path";

/** Event-loop turns after which every promise a wake-up settled has run. */
const QUIET_TURNS = 3;
const SPAWN_WAIT_TURNS = 200_000;
const UNOPENED_DESCRIPTOR_OFFSET = 10_000;
const TICKET_DIRECTORY_SUFFIX = ".tickets";
const TICKET_NUMBER = /^\d+$/;
const FIRST_TICKET_NAME = "1";
const GROUP_RECORD_WRITE_ORDINAL = 2;
const PATH_SEPARATOR = "/";
const OTHER_ACCOUNT_UID_OFFSET = 1;
const BUSY_STATES = 4;

/** Processor time since the host started, by state, for one logical CPU, as `os.cpus()` reports it. */
export interface ProcessorTimes {
  readonly user: number;
  readonly nice: number;
  readonly sys: number;
  readonly idle: number;
  readonly irq: number;
}

/** The source of processor times the guard receives: one entry for each logical CPU, none when the host reports none. */
export interface ProcessorTimesSource {
  read(): readonly ProcessorTimes[];
}

/** The filesystem operations tickets add to those of the orchestration lock file. */
export interface TicketFilesystem {
  /** Opens a directory without following a symbolic link. */
  openDirectory(path: string): number;
  /** The names in a directory. */
  listDirectory(path: string): readonly string[];
  /** Creates a file that must not exist yet with the file mode, and opens it for reading and writing. */
  createTicketFile(path: string): number;
  /** Opens an existing file for reading and writing on a new open file description, without following a symbolic link. */
  openTicketFile(path: string): number;
  /** Adds a second name to a file; fails with `EEXIST` when the name is taken. */
  linkFile(existingPath: string, addedPath: string): void;
  unlinkFile(path: string): void;
  /** Sets the modification time of an open file to the present wall-clock time. */
  renewModificationTime(fd: number): void;
  modifiedAtMs(fd: number): number;
}

/** Host measures that decide nothing; the host offers them so a case can show that they are ignored. */
export interface IgnoredMeasures {
  readonly loadSource: {
    readonly cpuCount: number;
    sample(): { readonly atMs: number; readonly one: number; readonly five: number; readonly fifteen: number };
  };
  readonly memoryPressure: { level(): number };
}

export type MemoryHostDeps =
  & Partial<HostCommandLockDeps>
  & IgnoredMeasures
  & {
    readonly processorTimes: ProcessorTimesSource;
    readonly filesystem: HostCommandLockFilesystem & TicketFilesystem;
  };

/** What the host observed on the orchestration lock file and the guarded children, in the order it happened. */
export const EVENT_KIND = {
  ENSURE_DIRECTORY: "ensure-directory",
  OPEN_LOCK_FILE: "open-lock-file",
  LOCK_TAKEN: "lock-taken",
  RECORD_WRITE: "record-write",
  SPAWN: "spawn",
  CHILD_EXIT: "child-exit",
} as const;

export type EventKind = (typeof EVENT_KIND)[keyof typeof EVENT_KIND];

/** The point at which a supervisor is killed. */
export const SUPERVISOR_DEATH = {
  BEFORE_SPAWN: "before-spawn",
  BEFORE_GROUP_RECORD: "before-group-record",
  AFTER_GROUP_RECORD: "after-group-record",
} as const;

export type SupervisorDeath = (typeof SUPERVISOR_DEATH)[keyof typeof SUPERVISOR_DEATH];

/** A step of a guard on its own ticket, right after which the guard halts for good. */
export const TICKET_STEP = {
  CREATED: "created",
  LOCKED: "locked",
  LINKED: "linked",
} as const;

export type TicketStep = (typeof TICKET_STEP)[keyof typeof TICKET_STEP];

/** How a guard halts: a killed one loses its descriptors, a stopped one keeps them open. */
export const HALT = { KILLED: "killed", STOPPED: "stopped" } as const;

export type Halt = (typeof HALT)[keyof typeof HALT];

/** What another waiting command does to a guard's unlinked ticket file before the guard has locked it. */
export const INTERFERENCE = {
  FILE_REMOVED: "file-removed",
  LOCK_TAKEN_AND_FILE_REMOVED: "lock-taken-and-file-removed",
  /** The other command holds the lock and removes the file only after the guard has created its next one. */
  LOCK_TAKEN_AND_FILE_REMOVED_LATER: "lock-taken-and-file-removed-later",
} as const;

export type Interference = (typeof INTERFERENCE)[keyof typeof INTERFERENCE];

/** A moment between a passing idle check and the spawn at which time passes. */
export const STALL_POINT = {
  SLOT_TAKEN: "slot-taken",
  HOLDER_RECORDED: "holder-recorded",
} as const;

export type StallPoint = (typeof STALL_POINT)[keyof typeof STALL_POINT];

/** Ways in which processor times yield no valid reading. */
export const DISTORTION = {
  NOT_A_NUMBER: "not-a-number",
  COUNTED_BACKWARDS: "counted-backwards",
  STOOD_STILL: "stood-still",
} as const;

export type Distortion = (typeof DISTORTION)[keyof typeof DISTORTION];

/** A ticket directory or a ticket the guard must refuse. */
export const PLANTED_TICKET = {
  DIRECTORY_OF_ANOTHER_ACCOUNT: "directory-of-another-account",
  DIRECTORY_IS_A_LINK: "directory-is-a-link",
  TICKET_OF_ANOTHER_ACCOUNT: "ticket-of-another-account",
  TICKET_IS_A_LINK: "ticket-is-a-link",
} as const;

export type PlantedTicket = (typeof PLANTED_TICKET)[keyof typeof PLANTED_TICKET];

const NODE_KIND = { FILE: "file", DIRECTORY: "directory", LINK: "link", OTHER: "other" } as const;

type NodeKind = (typeof NODE_KIND)[keyof typeof NODE_KIND];

/** A halted guard does nothing any more and keeps its descriptors; an ended one has lost them. */
const GUARD_STATE = { RUNNING: "running", STOPPED: "stopped", HALTED: "halted", ENDED: "ended" } as const;

type GuardState = (typeof GUARD_STATE)[keyof typeof GUARD_STATE];

/** Thrown inside a guard that no longer runs, so none of its later steps reaches the host. */
class GuardHalted extends Error {}

class HostError extends Error {
  constructor(readonly code: string, path: string) {
    super(`${code}: ${path}`);
  }
}

export interface MemoryHostOptions {
  /** The idle percentage of each logical CPU from the start; one fully idle CPU by default, none for a host that reports none. */
  readonly idlePercents?: readonly number[];
  readonly loadAverages?: readonly number[];
  readonly memoryPressureLevel?: number;
  readonly ownerUid?: number;
  readonly regularFile?: boolean;
  readonly localStorage?: boolean;
  /** The failure opening the lock file reports, such as a refused symbolic link. */
  readonly openFailure?: Error;
  /** The lock file at the path becomes a different inode at the moment the lock is taken. */
  readonly pathReplacedOnLock?: boolean;
  readonly plantedTicket?: PlantedTicket;
}

/** What differs from one guard to the next on the same host. */
export interface RunScript extends Partial<RunRequest> {
  readonly environment?: Environment;
  readonly platform?: Platform;
  /** The lock file the guard resolves; the host's first one by default. */
  readonly lockPath?: string;
  /** The guarded child this guard runs inside of, whose descriptor, environment, and process group it inherits. */
  readonly insideOf?: SpawnedChild;
  /** Randomized delays served in turn, over and over. */
  readonly retryJitters?: readonly number[];
  /** Children of this guard exit with this code; without it the test exits them. */
  readonly childExitCode?: number;
  /** How long a child with an exit code runs; it exits at once by default. */
  readonly childRunMs?: number;
  /** Children of this guard outlive every forwarded signal. */
  readonly childIgnoresSignals?: boolean;
  readonly processorTimesFailure?: Error;
  readonly sleepFailure?: Error;
  readonly spawnFailure?: Error;
  /** The failure of the holder-record write that follows the spawn. */
  readonly groupRecordFailure?: Error;
  readonly supervisorDeath?: SupervisorDeath;
  readonly halt?: { readonly after: TicketStep; readonly as: Halt };
  readonly interference?: Interference;
  /** Until its first link attempt this guard lists the ticket directory as it was before that guard linked its ticket. */
  readonly listsBeforeTicketOf?: Guard;
  /** The first ticket this guard locks after its owner ended is, by then, replaced by a new one under the same number. */
  readonly ticketReplacedBeforeRemoval?: boolean;
  readonly stall?: { readonly at: StallPoint; readonly ms: number };
  /** Distorts the processor times this guard reads at the given count, the first read being one. */
  readonly distortedRead?: { readonly count: number; readonly as: Distortion };
  /** Called after each read of the processor times with the number of reads so far. */
  readonly onRead?: (count: number) => void;
  /** Called after each renewal of the guard's ticket. */
  readonly onRenewal?: () => void;
  /** Called right before each opening of a ticket the guard has listed. */
  readonly beforeTicketOpen?: () => void;
  readonly onSpawn?: (spawned: SpawnedChild) => void;
}

/** What a case can state about a file it creates. */
interface InodeOrigin {
  readonly id: string;
  readonly uid: number;
  readonly createdBy?: Guard;
}

interface Inode extends InodeOrigin {
  readonly kind: NodeKind;
  modifiedAtMs: number;
  lockedBy?: Description;
}

/** One open file description; copies are the descriptors, in any process, that refer to it. */
interface Description {
  readonly inode: Inode;
  copies: number;
}

export interface SpawnedChild {
  readonly command: string;
  readonly args: readonly string[];
  readonly options: SpawnOptions;
  readonly child: RecordingGuardedChild;
  readonly guard: Guard;
  readonly pid: number;
  readonly processGroup: number;
  readonly spawnedAtMs: number;
  readonly ignoresSignals: boolean;
  exitedAtMs?: number;
}

/** A process a guarded child leaves behind, which holds the descriptor it inherited. */
export interface Worker {
  readonly processGroup: number;
  exitedAtMs?: number;
}

/** A descriptor an outer guarded command passes down, as a nested call finds it. */
export interface OuterSlot {
  readonly descriptor: number;
  readonly environment: Record<string, string>;
}

export interface OuterSlotOptions {
  /** Whether the outer description still holds the lock; defaults to true. */
  readonly holdsLock?: boolean;
  /** The file the descriptor refers to; defaults to the orchestration lock file. */
  readonly descriptorFileId?: string;
}

/** What a run outside the guards of a case holds: a slot, or a ticket. */
export interface Held {
  release(): void;
}

export interface NumberedTicket {
  readonly number: number;
  readonly fileId: string;
}

/** One guard on the host and what the host observed of it. */
export class Guard {
  readonly signals = new DeliveringSignalTarget();
  readonly readsAtMs: number[] = [];
  readonly renewalsAtMs: number[] = [];
  /** Every moment at which the guard tried to take the slot. */
  readonly slotAttemptsAtMs: number[] = [];
  /** Every randomized delay the guard drew, with the moment it drew it. */
  readonly delaysDrawn: Array<{ readonly atMs: number; readonly ms: number }> = [];
  /** Numbers the guard tried to link although another ticket held them. */
  readonly numbersFoundTaken: number[] = [];
  readonly children: SpawnedChild[] = [];
  readonly descriptors = new Map<number, Description>();
  arrivedAtMs = 0;
  slotTakenAtMs: number | undefined;
  /** The number of the guard's latest ticket. */
  ticketNumber: number | undefined;
  /** What the guard reported, once it has; a killed guard reports nothing. */
  reported: RunReport | undefined;
  reportedAtMs: number | undefined;
  state: GuardState = GUARD_STATE.RUNNING;
  recordAttempts = 0;
  linkAttempts = 0;
  interfered = false;
  replacedTicket = false;
  /** Removes the guard's first ticket file, which another command has locked. */
  removeLockedFile: (() => void) | undefined;
  /** The processor times the guard read last. */
  lastTimes: readonly ProcessorTimes[] = [];
  readonly report: Promise<RunReport>;
  private settleReport: (report: RunReport) => void = () => undefined;

  constructor(readonly pid: number, readonly processGroup: number) {
    this.report = new Promise((resolve) => {
      this.settleReport = resolve;
    });
  }

  /** When the guard's command started, or undefined when it has not. */
  get startedAtMs(): number | undefined {
    return this.children[0]?.spawnedAtMs;
  }

  finish(report: RunReport, atMs: number): void {
    this.reported = report;
    this.reportedAtMs = atMs;
    this.settleReport(report);
  }
}

interface Scheduled {
  dueMs: number;
  order: number;
  readonly guard?: Guard;
  readonly fire: () => void;
}

export class MemoryHost {
  readonly identity: HostIdentity;
  readonly events: EventKind[] = [];
  readonly sleeps: number[] = [];
  readonly unlocks: number[] = [];
  readonly directoriesEnsured: string[] = [];
  readonly lockFilesOpened: number[] = [];
  readonly recordWrites: HolderRecord[] = [];
  readonly spawns: SpawnedChild[] = [];
  readonly groupKills: Array<{ readonly pid: number; readonly signal: NodeJS.Signals }> = [];
  /** Numbered tickets that became visible while their guard did not hold their lock. */
  readonly numbersLinkedUnlocked: string[] = [];
  /** Tickets unlinked by a guard that did not hold the lock of the inode the path named. */
  readonly namesUnlinkedUnlocked: string[] = [];
  /** The ticket that took the number of an ended one before that one was removed. */
  replacement: NumberedTicket | undefined;

  private readonly command: readonly string[];
  private readonly loadCpuCount: number;
  private clockMs = 0;
  private wallOffsetMs = 0;
  private nextDescriptor: number;
  private nextInode = 1;
  private nextOrder = 0;
  private runIdsGenerated = 0;
  private pumping = false;
  private queue: Scheduled[] = [];
  private idlePercents: number[];
  private readonly counters: Array<{ idle: number; busy: number }>;
  private readonly guards: Guard[] = [];
  private readonly workers = new Map<Worker, Description | undefined>();
  private readonly inherited = new Map<SpawnedChild, Description | undefined>();
  private readonly passedDown = new Map<number, Description>();
  private readonly nodes = new Map<string, Inode>();
  private readonly lockFiles = new Set<Inode>();

  constructor(private readonly options: MemoryHostOptions = {}) {
    this.identity = sampleGeneratedValue(arbitraryHostIdentity());
    this.command = sampleGeneratedValue(arbitraryCommand());
    this.loadCpuCount = sampleGeneratedValue(arbitraryCpuCount());
    this.nextDescriptor = this.identity.firstDescriptor;
    this.idlePercents = [...(options.idlePercents ?? [FULLY_IDLE_PERCENT])];
    this.counters = this.idlePercents.map(() => ({ idle: this.identity.startedAtMs, busy: 0 }));
    this.plantTicket(options.plantedTicket);
  }

  /** A descriptor number no description holds. */
  get unopenedDescriptor(): number {
    return this.identity.firstDescriptor + UNOPENED_DESCRIPTOR_OFFSET;
  }

  nowMs(): number {
    return this.clockMs;
  }

  wallClockMs(): number {
    return this.identity.startedAtMs + this.wallOffsetMs + this.clockMs;
  }

  /** The most recent holder record written through a locked descriptor. */
  holderRecord(): HolderRecord | undefined {
    return this.recordWrites[this.recordWrites.length - 1];
  }

  slotHeld(): boolean {
    return this.nodes.get(this.identity.lockPath)?.lockedBy !== undefined;
  }

  /** The number of descriptors the guards themselves still hold open. */
  openGuardDescriptors(): number {
    return this.guards.reduce((sum, guard) => sum + guard.descriptors.size, 0);
  }

  /** The guards whose commands started, in the order in which they started. */
  startOrder(): Guard[] {
    return this.spawns.map((spawned) => spawned.guard);
  }

  /** Every name in the ticket directory of a lock file. */
  ticketNames(lockPath: string = this.identity.lockPath): string[] {
    return this.namesIn(ticketDirectoryOf(lockPath));
  }

  /** The tickets a command sees in the order of a lock file. */
  numberedTickets(lockPath: string = this.identity.lockPath): NumberedTicket[] {
    const directory = ticketDirectoryOf(lockPath);
    return this.namesIn(directory)
      .filter((name) => TICKET_NUMBER.test(name))
      .map((name) => ({ number: Number(name), fileId: (this.nodes.get(join(directory, name)) as Inode).id }));
  }

  /** Dependencies for one guard on this host. */
  deps(script: RunScript = {}): MemoryHostDeps {
    return this.depsOf(this.createGuard(script), script);
  }

  /** Runs one guard from the present moment on. */
  launch(script: RunScript = {}): Guard {
    const guard = this.createGuard(script);
    this.start(guard, script);
    return guard;
  }

  /** Runs one guard from a later moment on. */
  launchAt(atMs: number, script: RunScript = {}): Guard {
    const guard = this.createGuard(script);
    this.at(atMs, () => this.start(guard, script));
    return guard;
  }

  /** Runs an action when the clock reaches a reading. */
  at(atMs: number, action: () => void): void {
    this.schedule(atMs, action);
  }

  /** Runs an action when the clock has moved on by some milliseconds. */
  after(ms: number, action: () => void): void {
    this.schedule(this.clockMs + ms, action);
  }

  /** Resolves once at least `count` children have been spawned. */
  async untilSpawned(count: number): Promise<void> {
    for (let turn = 0; turn < SPAWN_WAIT_TURNS; turn += 1) {
      if (this.spawns.length >= count) return;
      await nextTurn();
    }
    throw new Error(`Expected ${count} spawned children, saw ${this.spawns.length}`);
  }

  /** Resolves once no guard and no scripted event waits for the clock. */
  async untilIdle(): Promise<void> {
    await quiet();
    while (this.pumping) await nextTurn();
  }

  /** Sets the idle percentage of every logical CPU from the present moment on. */
  setIdle(percents: number | readonly number[]): void {
    this.idlePercents = this.counters.map((_, cpu) => typeof percents === "number" ? percents : percents[cpu]);
  }

  /** Stops a waiting guard, as SIGSTOP does: it keeps its descriptors and does nothing until it is resumed. */
  stop(guard: Guard): void {
    guard.state = GUARD_STATE.STOPPED;
  }

  resume(guard: Guard): void {
    guard.state = GUARD_STATE.RUNNING;
    this.pump();
  }

  /** Kills a guard: the kernel closes every descriptor it holds, and its children live on. */
  kill(guard: Guard): void {
    guard.state = GUARD_STATE.ENDED;
    this.queue = this.queue.filter((entry) => entry.guard !== guard);
    for (const descriptor of [...guard.descriptors.keys()]) this.closeDescriptor(guard, descriptor);
  }

  /** The host sleeps: both clocks move on, the processor counts nothing, and the guard that slept last wakes first. */
  sleepHost(ms: number): void {
    this.clockMs += ms;
    const sleepers = this.queue.filter((entry) => entry.guard !== undefined).sort((a, b) => b.order - a.order);
    for (const sleeper of sleepers) {
      sleeper.dueMs = this.clockMs;
      sleeper.order = this.takeOrder();
    }
  }

  /** The wall clock jumps, forwards or backwards, while the monotonic clock goes on. */
  jumpWallClock(ms: number): void {
    this.wallOffsetMs += ms;
  }

  /** Holds the slot of a lock file for a run that has no ticket. */
  occupySlot(lockPath: string = this.identity.lockPath): Held {
    const description: Description = { inode: this.lockFileAt(lockPath), copies: 1 };
    description.inode.lockedBy = description;
    return { release: () => releaseCopy(description) };
  }

  /** Holds a numbered ticket for a run outside the guards; its release removes the ticket, as an admitted owner does. */
  holdTicket(number: number): Held {
    const directory = ticketDirectoryOf(this.identity.lockPath);
    if (!this.nodes.has(directory)) this.nodes.set(directory, this.createInode(NODE_KIND.DIRECTORY));
    const path = join(directory, String(number));
    const inode = this.createInode(NODE_KIND.FILE);
    const description: Description = { inode, copies: 1 };
    inode.lockedBy = description;
    this.nodes.set(path, inode);
    return {
      release: () => {
        if (this.nodes.get(path) !== inode) return;
        this.nodes.delete(path);
        releaseCopy(description);
      },
    };
  }

  exitChild(spawned: SpawnedChild, code: number | null, signal: NodeJS.Signals | null = null): void {
    if (spawned.exitedAtMs !== undefined) return;
    spawned.exitedAtMs = this.clockMs;
    this.events.push(EVENT_KIND.CHILD_EXIT);
    const description = this.inherited.get(spawned);
    if (description !== undefined) releaseCopy(description);
    spawned.child.emitExit(code, signal);
  }

  /** Forks a worker from a guarded child, in the child's process group or in one of its own. */
  forkWorker(spawned: SpawnedChild, script: { readonly ownProcessGroup?: boolean } = {}): Worker {
    const processGroup = script.ownProcessGroup === true ? spawned.pid + 1 : spawned.processGroup;
    const worker: Worker = { processGroup };
    const description = this.inherited.get(spawned);
    if (description !== undefined) description.copies += 1;
    this.workers.set(worker, description);
    return worker;
  }

  exitWorker(worker: Worker): void {
    if (worker.exitedAtMs !== undefined) return;
    worker.exitedAtMs = this.clockMs;
    const description = this.workers.get(worker);
    if (description !== undefined) releaseCopy(description);
  }

  /** An outer guarded command's description of the lock file, as a nested call inherits it. */
  holdOuterSlot(options: OuterSlotOptions = {}): OuterSlot {
    const inode = options.descriptorFileId === undefined
      ? this.lockFileAt(this.identity.lockPath)
      : this.createInode(NODE_KIND.FILE, { id: options.descriptorFileId });
    const description: Description = { inode, copies: 1 };
    if (options.holdsLock ?? true) inode.lockedBy = description;
    const descriptor = this.takeDescriptor();
    this.passedDown.set(descriptor, description);
    return {
      descriptor,
      environment: { [LOCK_ENV.FD]: String(descriptor), [LOCK_ENV.FILE_ID]: this.identity.fileId },
    };
  }

  private createGuard(script: RunScript): Guard {
    const pid = this.identity.guardPids[this.guards.length];
    const guard = new Guard(pid, script.insideOf?.processGroup ?? pid);
    this.guards.push(guard);
    return guard;
  }

  private start(guard: Guard, script: RunScript): void {
    guard.arrivedAtMs = this.clockMs;
    const outer = script.insideOf === undefined ? undefined : this.inherited.get(script.insideOf);
    if (outer !== undefined) {
      outer.copies += 1;
      guard.descriptors.set(GUARDED_DESCRIPTOR_NUMBER, outer);
    }
    void createHostCommandLock(this.depsOf(guard, script))
      .run({
        command: script.command ?? this.command,
        cwd: script.cwd,
        runId: script.runId,
        waitSeconds: script.waitSeconds,
      })
      .then((report) => {
        if (guard.state !== GUARD_STATE.RUNNING) return;
        if (outer !== undefined) this.closeDescriptor(guard, GUARDED_DESCRIPTOR_NUMBER);
        guard.finish(report, this.clockMs);
      });
  }

  private depsOf(guard: Guard, script: RunScript): MemoryHostDeps {
    const [one, five, fifteen] = this.options.loadAverages ?? [0, 0, 0];
    return {
      lockPath: script.lockPath ?? this.identity.lockPath,
      environment: script.environment ?? environmentOf(script.insideOf),
      platform: script.platform ?? SUPPORTED_PLATFORM,
      clock: { nowMs: () => this.clockMs },
      wallClockMs: () => this.wallClockMs(),
      sleep: (ms) => this.sleep(guard, script, ms),
      randomDelayMs: () => this.drawDelay(guard, script),
      processorTimes: { read: () => this.readProcessorTimes(guard, script) },
      loadSource: { cpuCount: this.loadCpuCount, sample: () => ({ atMs: this.clockMs, one, five, fifteen }) },
      memoryPressure: { level: () => this.options.memoryPressureLevel ?? NORMAL_MEMORY_PRESSURE_LEVEL },
      binding: this.bindingOf(guard, script),
      filesystem: { ...this.lockFilesystemOf(guard, script), ...this.ticketFilesystemOf(guard, script) },
      spawn: this.spawnOf(guard, script),
      createSupervisor: (spawnChild) => this.supervisorOf(guard, script.supervisorDeath, spawnChild),
      generateRunId: () => this.generateRunId(),
      processId: guard.pid,
      workingDirectory: this.identity.workingDirectory,
    };
  }

  private generateRunId(): string {
    this.runIdsGenerated += 1;
    return `${this.identity.generatedRunId}-${this.runIdsGenerated}`;
  }

  // The clock and the queue of everything that waits for it.

  private takeOrder(): number {
    this.nextOrder += 1;
    return this.nextOrder;
  }

  private schedule(dueMs: number, fire: () => void, guard?: Guard): void {
    this.queue.push({ dueMs, order: this.takeOrder(), guard, fire });
    this.pump();
  }

  private pump(): void {
    if (this.pumping) return;
    this.pumping = true;
    void this.wakeInOrder();
  }

  private async wakeInOrder(): Promise<void> {
    for (;;) {
      await quiet();
      const next = this.takeNext();
      if (next === undefined) break;
      this.passTime(Math.max(0, next.dueMs - this.clockMs));
      next.fire();
    }
    this.pumping = false;
  }

  private takeNext(): Scheduled | undefined {
    const [next] = this.queue
      .filter((entry) => entry.guard?.state !== GUARD_STATE.STOPPED)
      .sort((a, b) => a.dueMs - b.dueMs || a.order - b.order);
    this.queue = this.queue.filter((entry) => entry !== next);
    return next;
  }

  private passTime(ms: number): void {
    this.clockMs += ms;
    this.counters.forEach((counter, cpu) => {
      counter.idle += ms * this.idlePercents[cpu];
      counter.busy += ms * (FULLY_IDLE_PERCENT - this.idlePercents[cpu]);
    });
  }

  private sleep(guard: Guard, script: RunScript, ms: number): Promise<void> {
    if (guard.state !== GUARD_STATE.RUNNING) return new Promise(() => undefined);
    if (script.sleepFailure !== undefined) return Promise.reject(script.sleepFailure);
    this.sleeps.push(ms);
    return new Promise((resolve) => {
      this.schedule(this.clockMs + ms, resolve, guard);
    });
  }

  private drawDelay(guard: Guard, script: RunScript): number {
    const jitters = script.retryJitters ?? [0];
    const ms = jitters[guard.delaysDrawn.length % jitters.length];
    guard.delaysDrawn.push({ atMs: this.clockMs, ms });
    return ms;
  }

  private readProcessorTimes(guard: Guard, script: RunScript): readonly ProcessorTimes[] {
    assertRunning(guard);
    if (script.processorTimesFailure !== undefined) throw script.processorTimesFailure;
    guard.readsAtMs.push(this.clockMs);
    const count = guard.readsAtMs.length;
    const distortion = script.distortedRead?.count === count ? script.distortedRead.as : undefined;
    const times = distortion === undefined
      ? this.counters.map(processorTimes)
      : this.distortedTimes(guard, distortion);
    guard.lastTimes = times;
    script.onRead?.(count);
    return times;
  }

  private distortedTimes(guard: Guard, distortion: Distortion): readonly ProcessorTimes[] {
    if (distortion === DISTORTION.STOOD_STILL) return guard.lastTimes;
    const value = distortion === DISTORTION.NOT_A_NUMBER ? Number.NaN : 0;
    return this.counters.map(() => ({ user: value, nice: value, sys: value, idle: value, irq: value }));
  }

  // Descriptors, descriptions, and locks.

  private takeDescriptor(): number {
    this.nextDescriptor += 1;
    return this.nextDescriptor - 1;
  }

  private open(guard: Guard, inode: Inode): number {
    const descriptor = this.takeDescriptor();
    guard.descriptors.set(descriptor, { inode, copies: 1 });
    return descriptor;
  }

  private descriptionOf(guard: Guard, descriptor: number): Description {
    const description = guard.descriptors.get(descriptor) ?? this.passedDown.get(descriptor);
    if (description === undefined) throw new HostError("EBADF", String(descriptor));
    return description;
  }

  private closeDescriptor(guard: Guard, descriptor: number): void {
    const description = guard.descriptors.get(descriptor);
    if (description === undefined || guard.state === GUARD_STATE.HALTED) return;
    guard.descriptors.delete(descriptor);
    releaseCopy(description);
  }

  private bindingOf(guard: Guard, script: RunScript): LockBinding {
    return {
      tryLock: (descriptor) => {
        assertRunning(guard);
        const description = this.descriptionOf(guard, descriptor);
        if (description.inode.lockedBy === description) return true;
        return this.lockFiles.has(description.inode)
          ? this.trySlot(guard, script, description)
          : this.tryTicket(guard, script, description);
      },
      unlock: (descriptor) => {
        this.unlocks.push(descriptor);
      },
    };
  }

  private trySlot(guard: Guard, script: RunScript, description: Description): boolean {
    guard.slotAttemptsAtMs.push(this.clockMs);
    if (description.inode.lockedBy !== undefined) return false;
    description.inode.lockedBy = description;
    guard.slotTakenAtMs = this.clockMs;
    this.events.push(EVENT_KIND.LOCK_TAKEN);
    if (this.options.pathReplacedOnLock === true) {
      this.nodes.set(script.lockPath ?? this.identity.lockPath, this.createInode(NODE_KIND.FILE));
    }
    if (script.stall?.at === STALL_POINT.SLOT_TAKEN) this.passTime(script.stall.ms);
    return true;
  }

  private tryTicket(guard: Guard, script: RunScript, description: Description): boolean {
    const { inode } = description;
    const ownUnlinked = inode.createdBy === guard && this.numberedNameOf(inode) === undefined;
    if (ownUnlinked && script.interference !== undefined && !guard.interfered) {
      guard.interfered = true;
      const removeFile = (): void => {
        for (const path of this.pathsOf(inode)) this.nodes.delete(path);
      };
      if (script.interference === INTERFERENCE.LOCK_TAKEN_AND_FILE_REMOVED_LATER) {
        inode.lockedBy = { inode, copies: 1 };
        guard.removeLockedFile = removeFile;
        return false;
      }
      removeFile();
      if (script.interference === INTERFERENCE.LOCK_TAKEN_AND_FILE_REMOVED) return false;
    }
    if (inode.lockedBy !== undefined) return false;
    if (script.ticketReplacedBeforeRemoval === true && inode.createdBy !== guard) this.replaceTicket(guard, inode);
    inode.lockedBy = description;
    if (ownUnlinked) this.haltAfter(guard, script, TICKET_STEP.LOCKED);
    return true;
  }

  /** Another command removes an ended ticket, and a new one is linked under its number and locked by its owner. */
  private replaceTicket(guard: Guard, ended: Inode): void {
    const path = this.numberedNameOf(ended);
    if (path === undefined || guard.replacedTicket) return;
    guard.replacedTicket = true;
    const inode = this.createInode(NODE_KIND.FILE);
    inode.lockedBy = { inode, copies: 1 };
    this.nodes.set(path, inode);
    this.replacement = { number: Number(basename(path)), fileId: inode.id };
  }

  private haltAfter(guard: Guard, script: RunScript, step: TicketStep): void {
    if (script.halt?.after !== step) return;
    if (script.halt.as === HALT.KILLED) this.kill(guard);
    else guard.state = GUARD_STATE.HALTED;
    throw new GuardHalted();
  }

  // Files, their names, and their inodes.

  private createInode(kind: NodeKind, given: Partial<InodeOrigin> = {}): Inode {
    const [device] = this.identity.fileId.split(":");
    this.nextInode += 1;
    return {
      id: given.id ?? `${device}:fresh-${this.nextInode}`,
      kind,
      uid: given.uid ?? invokingUid(),
      createdBy: given.createdBy,
      modifiedAtMs: this.wallClockMs(),
    };
  }

  private lockFileAt(path: string): Inode {
    const present = this.nodes.get(path);
    if (present !== undefined) return present;
    const inode = this.createInode(this.options.regularFile === false ? NODE_KIND.OTHER : NODE_KIND.FILE, {
      id: path === this.identity.lockPath ? this.identity.fileId : undefined,
      uid: this.options.ownerUid,
    });
    this.nodes.set(path, inode);
    this.lockFiles.add(inode);
    return inode;
  }

  private nodeAt(path: string): Inode {
    const inode = this.nodes.get(path);
    if (inode === undefined) throw new HostError("ENOENT", path);
    return inode;
  }

  /** The node at a path, refused when it is a symbolic link. */
  private nodeWithoutLink(path: string): Inode {
    const inode = this.nodeAt(path);
    if (inode.kind === NODE_KIND.LINK) throw new HostError("ELOOP", path);
    return inode;
  }

  private pathsOf(inode: Inode): string[] {
    return [...this.nodes].filter(([, node]) => node === inode).map(([path]) => path);
  }

  private numberedNameOf(inode: Inode): string | undefined {
    return this.pathsOf(inode).find((path) => TICKET_NUMBER.test(basename(path)));
  }

  private namesIn(directory: string): string[] {
    return [...this.nodes.keys()]
      .filter((path) => path.startsWith(`${directory}${PATH_SEPARATOR}`) && dirname(path) === directory)
      .map((path) => basename(path));
  }

  private plantTicket(planted: PlantedTicket | undefined): void {
    if (planted === undefined) return;
    const directory = ticketDirectoryOf(this.identity.lockPath);
    const otherAccount = { uid: invokingUid() + OTHER_ACCOUNT_UID_OFFSET };
    const ticket = join(directory, FIRST_TICKET_NAME);
    switch (planted) {
      case PLANTED_TICKET.DIRECTORY_OF_ANOTHER_ACCOUNT:
        this.nodes.set(directory, this.createInode(NODE_KIND.DIRECTORY, otherAccount));
        break;
      case PLANTED_TICKET.DIRECTORY_IS_A_LINK:
        this.nodes.set(directory, this.createInode(NODE_KIND.LINK));
        break;
      case PLANTED_TICKET.TICKET_OF_ANOTHER_ACCOUNT:
        this.nodes.set(directory, this.createInode(NODE_KIND.DIRECTORY));
        this.nodes.set(ticket, this.createInode(NODE_KIND.FILE, otherAccount));
        break;
      case PLANTED_TICKET.TICKET_IS_A_LINK:
        this.nodes.set(directory, this.createInode(NODE_KIND.DIRECTORY));
        this.nodes.set(ticket, this.createInode(NODE_KIND.LINK));
        break;
    }
  }

  private lockFilesystemOf(guard: Guard, script: RunScript): HostCommandLockFilesystem {
    const lockPath = script.lockPath ?? this.identity.lockPath;
    return {
      ensureDirectory: (path) => {
        assertRunning(guard);
        this.directoriesEnsured.push(path);
        if (path === dirname(lockPath)) this.events.push(EVENT_KIND.ENSURE_DIRECTORY);
        if (!this.nodes.has(path)) this.nodes.set(path, this.createInode(NODE_KIND.DIRECTORY));
      },
      openLockFile: (path) => {
        assertRunning(guard);
        this.events.push(EVENT_KIND.OPEN_LOCK_FILE);
        if (this.options.openFailure !== undefined) throw this.options.openFailure;
        const descriptor = this.open(guard, this.lockFileAt(path));
        this.lockFilesOpened.push(descriptor);
        return descriptor;
      },
      openProbe: (path) => this.open(guard, this.nodeWithoutLink(path)),
      close: (descriptor) => this.closeDescriptor(guard, descriptor),
      ownerOf: (descriptor) => this.descriptionOf(guard, descriptor).inode.uid,
      isRegularFile: (descriptor) => this.descriptionOf(guard, descriptor).inode.kind === NODE_KIND.FILE,
      fileIdOfDescriptor: (descriptor) => this.descriptionOf(guard, descriptor).inode.id,
      fileIdOfPath: (path) => this.nodes.get(path)?.id,
      isLocalStorage: () => this.options.localStorage ?? true,
      writeHolderRecord: (_descriptor, record) => this.writeHolderRecord(guard, script, record),
    };
  }

  private writeHolderRecord(guard: Guard, script: RunScript, record: HolderRecord): void {
    assertRunning(guard);
    guard.recordAttempts += 1;
    if (guard.recordAttempts === GROUP_RECORD_WRITE_ORDINAL) {
      if (script.groupRecordFailure !== undefined) throw script.groupRecordFailure;
      if (script.supervisorDeath === SUPERVISOR_DEATH.BEFORE_GROUP_RECORD) {
        this.kill(guard);
        throw new GuardHalted();
      }
    }
    this.recordWrites.push(record);
    this.events.push(EVENT_KIND.RECORD_WRITE);
    if (guard.recordAttempts === 1 && script.stall?.at === STALL_POINT.HOLDER_RECORDED) this.passTime(script.stall.ms);
  }

  private ticketFilesystemOf(guard: Guard, script: RunScript): TicketFilesystem {
    return {
      openDirectory: (path) => {
        assertRunning(guard);
        return this.open(guard, this.nodeWithoutLink(path));
      },
      listDirectory: (path) => {
        assertRunning(guard);
        this.nodeAt(path);
        const hidden = guard.linkAttempts === 0 ? script.listsBeforeTicketOf : undefined;
        return this.namesIn(path).filter((name) =>
          hidden === undefined || !TICKET_NUMBER.test(name) || this.nodes.get(join(path, name))?.createdBy !== hidden
        );
      },
      createTicketFile: (path) => {
        assertRunning(guard);
        this.nodeAt(dirname(path));
        if (this.nodes.has(path)) throw new HostError("EEXIST", path);
        const inode = this.createInode(NODE_KIND.FILE, { createdBy: guard });
        this.nodes.set(path, inode);
        guard.removeLockedFile?.();
        guard.removeLockedFile = undefined;
        const descriptor = this.open(guard, inode);
        this.haltAfter(guard, script, TICKET_STEP.CREATED);
        return descriptor;
      },
      openTicketFile: (path) => {
        assertRunning(guard);
        script.beforeTicketOpen?.();
        return this.open(guard, this.nodeWithoutLink(path));
      },
      linkFile: (existingPath, addedPath) => this.linkFile(guard, script, existingPath, addedPath),
      unlinkFile: (path) => {
        assertRunning(guard);
        const inode = this.nodeAt(path);
        if (!holdsLock(guard, inode)) this.namesUnlinkedUnlocked.push(basename(path));
        this.nodes.delete(path);
      },
      renewModificationTime: (descriptor) => {
        assertRunning(guard);
        this.descriptionOf(guard, descriptor).inode.modifiedAtMs = this.wallClockMs();
        guard.renewalsAtMs.push(this.clockMs);
        script.onRenewal?.();
      },
      modifiedAtMs: (descriptor) => this.descriptionOf(guard, descriptor).inode.modifiedAtMs,
    };
  }

  private linkFile(guard: Guard, script: RunScript, existingPath: string, addedPath: string): void {
    assertRunning(guard);
    const inode = this.nodeAt(existingPath);
    const name = basename(addedPath);
    guard.linkAttempts += 1;
    if (this.nodes.has(addedPath)) {
      guard.numbersFoundTaken.push(Number(name));
      throw new HostError("EEXIST", addedPath);
    }
    if (!holdsLock(guard, inode)) this.numbersLinkedUnlocked.push(name);
    this.nodes.set(addedPath, inode);
    guard.ticketNumber = Number(name);
    this.haltAfter(guard, script, TICKET_STEP.LINKED);
  }

  // Children, signals, and supervision.

  private spawnOf(guard: Guard, script: RunScript): GuardedSpawn {
    return (command, args, options) => {
      assertRunning(guard);
      if (script.spawnFailure !== undefined) throw script.spawnFailure;
      const pid = this.identity.childPids[this.spawns.length];
      const stdio = Array.isArray(options.stdio) ? options.stdio : [];
      const passed = stdio[GUARDED_DESCRIPTOR_NUMBER];
      const description = typeof passed === "number" ? this.descriptionOf(guard, passed) : undefined;
      if (description !== undefined) description.copies += 1;
      const spawned: SpawnedChild = {
        command,
        args,
        options,
        child: new RecordingGuardedChild(pid),
        guard,
        pid,
        processGroup: options.detached === true ? pid : guard.processGroup,
        spawnedAtMs: this.clockMs,
        ignoresSignals: script.childIgnoresSignals ?? false,
      };
      this.inherited.set(spawned, description);
      this.spawns.push(spawned);
      guard.children.push(spawned);
      this.events.push(EVENT_KIND.SPAWN);
      const code = script.childExitCode;
      if (code !== undefined) this.after(script.childRunMs ?? 0, () => this.exitChild(spawned, code));
      script.onSpawn?.(spawned);
      return spawned.child;
    };
  }

  /** Delivers a signal to every process of a group: guards die at once, and children and workers exit by it. */
  private killProcessGroup(pid: number, signal: NodeJS.Signals): void {
    this.groupKills.push({ pid, signal });
    const nested = this.guards.filter((guard) => guard.processGroup === pid && guard.state !== GUARD_STATE.ENDED);
    for (const guard of nested) this.kill(guard);
    for (const worker of this.workers.keys()) {
      if (worker.processGroup === pid) this.exitWorker(worker);
    }
    for (const spawned of this.spawns) {
      if (spawned.processGroup === pid && !spawned.ignoresSignals) this.exitChild(spawned, null, signal);
    }
  }

  private supervisorOf(
    guard: Guard,
    death: SupervisorDeath | undefined,
    spawnChild: GuardedSpawn,
  ): GuardedSupervisor {
    if (death !== undefined) return this.dyingSupervisorOf(guard, death, spawnChild);
    return createGuardedSupervisor({
      spawn: spawnChild,
      signalTarget: guard.signals,
      signalSuspender: createSignalSuspender(guard.signals, GUARDED_SIGNALS),
      killProcessGroup: (pid, signal) => this.killProcessGroup(pid, signal),
      closeDescriptor: (descriptor) => this.closeDescriptor(guard, descriptor),
    });
  }

  private dyingSupervisorOf(guard: Guard, death: SupervisorDeath, spawnChild: GuardedSpawn): GuardedSupervisor {
    return {
      run: (request: GuardedSupervisionRequest) => {
        if (death !== SUPERVISOR_DEATH.BEFORE_SPAWN) {
          try {
            spawnChild(request.command, request.args, {
              stdio: [INHERITED_STDIO, INHERITED_STDIO, INHERITED_STDIO, request.descriptor],
              detached: true,
            });
          } catch (error) {
            if (!(error instanceof GuardHalted)) throw error;
          }
        }
        this.kill(guard);
        return new Promise<number>(() => undefined);
      },
    };
  }
}

function processorTimes(counter: { readonly idle: number; readonly busy: number }): ProcessorTimes {
  const share = counter.busy / BUSY_STATES;
  return { user: share, nice: share, sys: share, idle: counter.idle, irq: share };
}

function ticketDirectoryOf(lockPath: string): string {
  return `${lockPath}${TICKET_DIRECTORY_SUFFIX}`;
}

function environmentOf(outer: SpawnedChild | undefined): Environment {
  return outer?.options.env ?? {};
}

function invokingUid(): number {
  return process.getuid?.() as number;
}

function assertRunning(guard: Guard): void {
  if (guard.state !== GUARD_STATE.RUNNING) throw new GuardHalted();
}

function holdsLock(guard: Guard, inode: Inode): boolean {
  return inode.lockedBy !== undefined && [...guard.descriptors.values()].includes(inode.lockedBy);
}

function releaseCopy(description: Description): void {
  description.copies -= 1;
  if (description.copies === 0 && description.inode.lockedBy === description) description.inode.lockedBy = undefined;
}

function nextTurn(): Promise<void> {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

async function quiet(): Promise<void> {
  for (let turn = 0; turn < QUIET_TURNS; turn += 1) await nextTurn();
}

/** Lock files that violate the discipline, each paired with the host options that model the violation. */
export const VIOLATING_LOCK_FILES: ReadonlyArray<readonly [string, MemoryHostOptions]> = [
  ["fails to open", { openFailure: new Error(sampleGeneratedValue(arbitrarySpawnFailureMessage())) }],
  ["is owned by another account", { ownerUid: invokingUid() + OTHER_ACCOUNT_UID_OFFSET }],
  ["is not a regular file", { regularFile: false }],
  ["lies on storage that is not local", { localStorage: false }],
  ["is replaced by a different inode when the lock is taken", { pathReplacedOnLock: true }],
];

/** Ticket directories and tickets that violate the discipline, each paired with the host options that model the violation. */
export const VIOLATING_TICKETS: ReadonlyArray<readonly [string, MemoryHostOptions]> = [
  ["a ticket directory another account owns", { plantedTicket: PLANTED_TICKET.DIRECTORY_OF_ANOTHER_ACCOUNT }],
  ["a ticket directory that is a symbolic link", { plantedTicket: PLANTED_TICKET.DIRECTORY_IS_A_LINK }],
  ["a ticket another account owns", { plantedTicket: PLANTED_TICKET.TICKET_OF_ANOTHER_ACCOUNT }],
  ["a ticket that is a symbolic link", { plantedTicket: PLANTED_TICKET.TICKET_IS_A_LINK }],
];

/** A nested call's context: a name, the environment it inherits from a host, and the status it fails with. */
export type NestedContextCase = readonly [string, (host: MemoryHost) => Record<string, string>, string];

/** Nested contexts that must never start their command. */
export const UNUSABLE_NESTED_CONTEXTS: readonly NestedContextCase[] = [
  [
    "a descriptor variable that is absent",
    (host) => {
      host.holdOuterSlot();
      return { [LOCK_ENV.FILE_ID]: host.identity.fileId };
    },
    RESULT_STATUS.NESTED_CONTEXT_INVALID,
  ],
  [
    "a descriptor that is not open",
    (host) => {
      host.holdOuterSlot();
      return { [LOCK_ENV.FD]: String(host.unopenedDescriptor), [LOCK_ENV.FILE_ID]: host.identity.fileId };
    },
    RESULT_STATUS.NESTED_CONTEXT_INVALID,
  ],
  [
    "a file identity variable that is absent",
    (host) => ({ [LOCK_ENV.FD]: String(host.holdOuterSlot().descriptor) }),
    RESULT_STATUS.NESTED_CONTEXT_INVALID,
  ],
  [
    "a descriptor that refers to another file",
    (host) => {
      host.holdOuterSlot();
      return host.holdOuterSlot({ descriptorFileId: host.identity.otherFileId }).environment;
    },
    RESULT_STATUS.NESTED_CONTEXT_INVALID,
  ],
  [
    "a descriptor whose description no longer holds the lock",
    (host) => host.holdOuterSlot({ holdsLock: false }).environment,
    RESULT_STATUS.NESTED_CONTEXT_INVALID,
  ],
  [
    "a lock file other than the one it resolves",
    (host) => ({ ...host.holdOuterSlot().environment, [LOCK_ENV.FILE_ID]: host.identity.otherFileId }),
    RESULT_STATUS.NESTED_LOCK_MISMATCH,
  ],
];
