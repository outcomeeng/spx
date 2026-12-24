/**
 * Guarded run scenarios over an in-memory host: the happy path, a slot held by another run, a child
 * that exits 3, collaborators that fail around the spawn, and a host without a CPU count.
 */

import { constants as osConstants } from "node:os";
import { dirname } from "node:path";

import { describe, expect, it } from "vitest";

import {
  LOCK_ENV,
  NOT_READY_EXIT_CODE,
  RESULT_SCHEMA,
  RESULT_STATUS,
  SIGNAL_EXIT_CODE_BASE,
} from "@/lib/host-command-lock";
import { BUSY_RETRY_BASE_MS } from "@/lib/host-command-lock/constants";
import { GUARDED_DESCRIPTOR_NUMBER, GUARDED_SIGNALS, INHERITED_STDIO } from "@/lib/process-lifecycle";
import {
  arbitraryArrivalGapMs,
  arbitraryCommand,
  arbitraryDistinctLabels,
  arbitraryRetryJitters,
  arbitrarySettledMomentMs,
  CLEAN_EXIT_CODE,
  RETRY_DELAY_COUNT,
  STATED_LIMITS,
  UNSUPPORTED_PLATFORMS,
} from "@testing/generators/host-command-lock/host-command-lock";
import {
  arbitraryExitCode,
  arbitrarySpawnFailureMessage,
} from "@testing/generators/process-lifecycle/guarded-supervision";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  EVENT_KIND,
  MemoryHost,
  STATUSES_OF_OTHER_OUTCOMES,
} from "@testing/harnesses/host-command-lock/host-command-lock";

const [firstRunId] = sampleGeneratedValue(arbitraryDistinctLabels(1));
const command = sampleGeneratedValue(arbitraryCommand());
const directExitCode = sampleGeneratedValue(arbitraryExitCode());
const failureMessage = sampleGeneratedValue(arbitrarySpawnFailureMessage());
const terminatedSignal = GUARDED_SIGNALS[0];
const gapMs = sampleGeneratedValue(arbitraryArrivalGapMs());
const holderRunMs = sampleGeneratedValue(arbitrarySettledMomentMs());

describe("a guarded command on a free slot and an idle processor", () => {
  it("takes the slot after the idle check, records the holder around the spawn, hands the child its descriptor, never unlocks, and reports completion", async () => {
    const host = new MemoryHost();

    const guard = host.launch({ command, runId: firstRunId });
    await host.untilSpawned(1);
    const [lockDescriptor] = host.lockFilesOpened;
    const [spawned] = host.spawns;
    host.exitChild(spawned, CLEAN_EXIT_CODE);
    const { exitCode, result } = await guard.report;

    expect(host.events).toEqual([
      EVENT_KIND.ENSURE_DIRECTORY,
      EVENT_KIND.OPEN_LOCK_FILE,
      EVENT_KIND.LOCK_TAKEN,
      EVENT_KIND.RECORD_WRITE,
      EVENT_KIND.SPAWN,
      EVENT_KIND.RECORD_WRITE,
      EVENT_KIND.CHILD_EXIT,
    ]);
    expect(host.directoriesEnsured[0]).toBe(dirname(host.identity.lockPath));
    expect(guard.slotTakenAtMs).toBeGreaterThanOrEqual(STATED_LIMITS.READINGS_SPAN_MS);
    expect(guard.readsAtMs.filter((at) => at > (guard.slotTakenAtMs as number))).toEqual([]);
    expect(host.recordWrites).toHaveLength(2);
    expect(host.recordWrites[0]).toMatchObject({
      runId: firstRunId,
      supervisorPid: host.identity.supervisorPid,
      workingDirectory: host.identity.workingDirectory,
      childProcessGroup: null,
    });
    expect(Date.parse(host.recordWrites[0].startedAt)).toBe(host.identity.startedAtMs + spawned.spawnedAtMs);
    expect(host.recordWrites[1]).toEqual({ ...host.recordWrites[0], childProcessGroup: spawned.pid });
    expect(spawned.command).toBe(command[0]);
    expect(spawned.args).toEqual(command.slice(1));
    expect(spawned.options.stdio).toEqual([
      INHERITED_STDIO,
      INHERITED_STDIO,
      INHERITED_STDIO,
      lockDescriptor,
    ]);
    expect(spawned.options.detached).toBe(true);
    expect(spawned.options.env).toMatchObject({
      [LOCK_ENV.FD]: String(GUARDED_DESCRIPTOR_NUMBER),
      [LOCK_ENV.FILE_ID]: host.identity.fileId,
    });
    expect(host.unlocks).toEqual([]);
    expect(host.slotHeld()).toBe(false);
    expect(host.ticketNames()).toEqual([]);
    expect(exitCode).toBe(CLEAN_EXIT_CODE);
    expect(result).toEqual({
      schema: RESULT_SCHEMA,
      runId: firstRunId,
      started: true,
      status: RESULT_STATUS.COMPLETED,
      childExitCode: CLEAN_EXIT_CODE,
    });
  });
});

describe("a guarded command whose slot another run holds", () => {
  it("retries after a base delay plus a randomized one and starts only after the holder's child exits", async () => {
    const host = new MemoryHost();
    const holder = host.launch({ childExitCode: CLEAN_EXIT_CODE, childRunMs: holderRunMs });
    const waiter = host.launchAt(gapMs, {
      childExitCode: CLEAN_EXIT_CODE,
      retryJitters: sampleGeneratedValue(arbitraryRetryJitters(RETRY_DELAY_COUNT)),
    });

    const reports = await Promise.all([holder.report, waiter.report]);

    const holderExitAtMs = holder.children[0].exitedAtMs as number;
    const passingFromMs = (holder.startedAtMs as number) + STATED_LIMITS.READING_INTERVAL_MS;
    const dueAttempts = waiter.delaysDrawn
      .map((delay) => ({ drawnAtMs: delay.atMs, dueAtMs: delay.atMs + BUSY_RETRY_BASE_MS + delay.ms }))
      .filter(({ drawnAtMs, dueAtMs }) => drawnAtMs >= passingFromMs && dueAtMs < holderExitAtMs)
      .map(({ dueAtMs }) => dueAtMs);
    expect(dueAttempts.length).toBeGreaterThanOrEqual(RETRY_DELAY_COUNT);
    expect(waiter.slotAttemptsAtMs).toEqual(expect.arrayContaining(dueAttempts));
    expect(waiter.startedAtMs).toBeGreaterThanOrEqual(holderExitAtMs);
    expect(reports.map((report) => report.result?.started)).toEqual([true, true]);
  });
});

describe("a guarded command whose child exits 3", () => {
  it("reports started true, status completed, childExitCode 3, and exits 3", async () => {
    const { exitCode, result } = await new MemoryHost().launch({
      runId: firstRunId,
      childExitCode: NOT_READY_EXIT_CODE,
    }).report;

    expect(exitCode).toBe(NOT_READY_EXIT_CODE);
    expect(result).toEqual({
      schema: RESULT_SCHEMA,
      runId: firstRunId,
      started: true,
      status: RESULT_STATUS.COMPLETED,
      childExitCode: NOT_READY_EXIT_CODE,
    });
  });
});

describe("a guarded command whose collaborator fails before the command runs", () => {
  it.each([
    ["source of processor times", { processorTimesFailure: new Error(failureMessage) }, RESULT_STATUS.LOCK_FILE_ERROR],
    ["sleep", { sleepFailure: new Error(failureMessage) }, RESULT_STATUS.LOCK_FILE_ERROR],
    [EVENT_KIND.SPAWN, { spawnFailure: new Error(failureMessage) }, RESULT_STATUS.SPAWN_FAILED],
  ])("ends with its own status when the %s fails, and releases the descriptor", async (_name, script, status) => {
    const host = new MemoryHost();

    const { exitCode, result } = await host.launch({ ...script, runId: firstRunId }).report;

    expect(result).toMatchObject({ runId: firstRunId, started: false, status });
    expect(exitCode).not.toBe(CLEAN_EXIT_CODE);
    expect(host.spawns).toEqual([]);
    expect(host.openGuardDescriptors()).toBe(0);
    expect(host.slotHeld()).toBe(false);
  });
});

describe("a guarded command whose holder record cannot be rewritten after the spawn", () => {
  it("never reports its running child as not started", async () => {
    const { result } = await new MemoryHost().launch({
      runId: firstRunId,
      groupRecordFailure: new Error(failureMessage),
      childExitCode: directExitCode,
      childRunMs: holderRunMs,
    }).report;

    expect(result).toMatchObject({ runId: firstRunId, started: true });
  });
});

describe("a guarded command on a host that reports no positive logical CPU count", () => {
  it("fails before start with a status of its own and a nonzero exit", async () => {
    const host = new MemoryHost({ idlePercents: [] });

    const { exitCode, result } = await host.launch({ runId: firstRunId, childExitCode: CLEAN_EXIT_CODE }).report;

    expect(result).toMatchObject({ runId: firstRunId, started: false, status: expect.any(String) });
    expect(STATUSES_OF_OTHER_OUTCOMES).not.toContain(result?.status);
    expect(exitCode).not.toBe(CLEAN_EXIT_CODE);
    expect(exitCode).not.toBe(NOT_READY_EXIT_CODE);
    expect(host.spawns).toEqual([]);
    expect(host.openGuardDescriptors()).toBe(0);
  });
});

describe("a guarded command on a platform other than macOS arm64", () => {
  it.each(UNSUPPORTED_PLATFORMS)(
    "executes directly on $os $arch without a lock, a ticket, an idle check, or a result line, returning the child exit code",
    async (platform) => {
      const host = new MemoryHost();

      const running = host.launch({ platform, command, runId: firstRunId });
      await host.untilSpawned(1);
      host.exitChild(host.spawns[0], directExitCode);
      const report = await running.report;

      const [spawned] = host.spawns;
      expect(report).toEqual({ exitCode: directExitCode });
      expect(host.directoriesEnsured).toEqual([]);
      expect(host.lockFilesOpened).toEqual([]);
      expect(host.ticketNames()).toEqual([]);
      expect(running.readsAtMs).toEqual([]);
      expect(host.sleeps).toEqual([]);
      expect(host.recordWrites).toEqual([]);
      expect(host.unlocks).toEqual([]);
      expect(spawned.command).toBe(command[0]);
      expect(spawned.args).toEqual(command.slice(1));
      expect(spawned.options.stdio).toEqual([INHERITED_STDIO, INHERITED_STDIO, INHERITED_STDIO]);
      expect(spawned.options.detached).not.toBe(true);
      expect(spawned.options.env).not.toHaveProperty(LOCK_ENV.FD);
      expect(spawned.options.env).not.toHaveProperty(LOCK_ENV.FILE_ID);
    },
  );

  it.each(UNSUPPORTED_PLATFORMS)(
    "returns 128 plus signal number with no result line on $os $arch when a signal ends the child",
    async (platform) => {
      const host = new MemoryHost();

      const running = host.launch({ platform });
      await host.untilSpawned(1);
      host.exitChild(host.spawns[0], null, terminatedSignal);
      const report = await running.report;

      expect(report).toEqual({ exitCode: SIGNAL_EXIT_CODE_BASE + osConstants.signals[terminatedSignal] });
      expect(host.lockFilesOpened).toEqual([]);
      expect(host.sleeps).toEqual([]);
    },
  );

  it.each(UNSUPPORTED_PLATFORMS)(
    "reports spawn_failed nonzero on $os $arch only when spawn fails before the command starts",
    async (platform) => {
      const host = new MemoryHost();

      const { exitCode, result } = await host.launch({
        platform,
        runId: firstRunId,
        spawnFailure: new Error(failureMessage),
      }).report;

      expect(result).toEqual({
        schema: RESULT_SCHEMA,
        runId: firstRunId,
        started: false,
        status: RESULT_STATUS.SPAWN_FAILED,
      });
      expect(exitCode).not.toBe(CLEAN_EXIT_CODE);
      expect(host.lockFilesOpened).toEqual([]);
      expect(host.sleeps).toEqual([]);
      expect(host.spawns).toEqual([]);
    },
  );

  it.each(UNSUPPORTED_PLATFORMS)(
    "rejects invalid arguments on $os $arch before direct execution starts anything",
    async (platform) => {
      const host = new MemoryHost();

      const { exitCode, result } = await host.launch({ platform, command: [], runId: firstRunId }).report;

      expect(result).toMatchObject({ runId: firstRunId, started: false, status: RESULT_STATUS.INVALID_ARGUMENTS });
      expect(exitCode).not.toBe(CLEAN_EXIT_CODE);
      expect(host.lockFilesOpened).toEqual([]);
      expect(host.spawns).toEqual([]);
    },
  );
});
