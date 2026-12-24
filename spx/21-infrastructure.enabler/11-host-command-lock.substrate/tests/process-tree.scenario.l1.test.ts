/**
 * Process tree and signal scenarios over an in-memory host: workers that outlive their command,
 * signals that reach a supervisor, and guarded calls inside a guarded command.
 */

import { constants as osConstants } from "node:os";

import { describe, expect, it } from "vitest";

import { type HolderRecord, RESULT_STATUS, SIGNAL_EXIT_CODE_BASE } from "@/lib/host-command-lock";
import { GUARDED_SIGNALS, SIGTERM_NAME } from "@/lib/process-lifecycle";
import {
  arbitraryArrivalGapMs,
  arbitraryChildRunMs,
  arbitraryDistinctLabels,
  arbitrarySettledMomentMs,
  CLEAN_EXIT_CODE,
} from "@testing/generators/host-command-lock/host-command-lock";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  type Guard,
  MemoryHost,
  type SpawnedChild,
  type Worker,
} from "@testing/harnesses/host-command-lock/host-command-lock";

const gapMs = sampleGeneratedValue(arbitraryArrivalGapMs());
const settledMs = sampleGeneratedValue(arbitrarySettledMomentMs());
const childRunMs = sampleGeneratedValue(arbitraryChildRunMs());
const [runId] = sampleGeneratedValue(arbitraryDistinctLabels(1));

describe("a child that exits and leaves workers holding the inherited descriptor", () => {
  it("keeps the slot until the last worker exits", async () => {
    const host = new MemoryHost();
    const workers: Worker[] = [];
    const first = host.launch({
      childExitCode: CLEAN_EXIT_CODE,
      childRunMs,
      onSpawn: (spawned) => {
        workers.push(host.forkWorker(spawned), host.forkWorker(spawned));
        workers.forEach((worker, index) =>
          host.after(childRunMs + (index + 1) * settledMs, () => host.exitWorker(worker))
        );
      },
    });
    const waiter = host.launchAt(gapMs, { childExitCode: CLEAN_EXIT_CODE });

    await Promise.all([first.report, waiter.report]);

    const lastExitAtMs = workers[1].exitedAtMs as number;
    expect(first.reportedAtMs).toBeLessThan(workers[0].exitedAtMs as number);
    expect(waiter.startedAtMs).toBeGreaterThanOrEqual(lastExitAtMs);
  });
});

describe("a running guarded command whose supervisor receives a signal", () => {
  it.each(GUARDED_SIGNALS)(
    "forwards %s to the guarded tree, which stops and releases the slot",
    async (signal) => {
      const host = new MemoryHost();
      const workers: Worker[] = [];
      const first = host.launch({ onSpawn: (spawned) => workers.push(host.forkWorker(spawned)) });
      const waiter = host.launchAt(gapMs, { childExitCode: CLEAN_EXIT_CODE });
      host.at(settledMs, () => first.signals.deliver(signal));

      const [report] = await Promise.all([first.report, waiter.report]);

      const [spawned] = first.children;
      expect(host.groupKills).toEqual([{ pid: spawned.pid, signal }]);
      expect([spawned.exitedAtMs, workers[0].exitedAtMs]).toEqual([settledMs, settledMs]);
      expect(report.exitCode).toBe(SIGNAL_EXIT_CODE_BASE + osConstants.signals[signal]);
      expect(report.result).toMatchObject({ started: true, status: RESULT_STATUS.SIGNALED, signal });
      expect(waiter.startedAtMs).toBeGreaterThanOrEqual(settledMs);
    },
  );

  it("leaves the tree holding the slot under its holder record when SIGKILL follows, until its last process exits", async () => {
    const host = new MemoryHost();
    let worker: Worker | undefined;
    let recordWhileOrphaned: HolderRecord | undefined;
    const first = host.launch({
      runId,
      childIgnoresSignals: true,
      onSpawn: (spawned) => {
        worker = host.forkWorker(spawned, { ownProcessGroup: true });
      },
    });
    const waiter = host.launchAt(gapMs, { childExitCode: CLEAN_EXIT_CODE });
    const childExitAtMs = 2 * settledMs;
    const workerExitAtMs = 3 * settledMs;
    host.at(settledMs, () => first.signals.deliver(SIGTERM_NAME));
    host.at(settledMs + 1, () => host.kill(first));
    host.at(childExitAtMs, () => host.exitChild(first.children[0], CLEAN_EXIT_CODE));
    host.at(workerExitAtMs - 1, () => {
      recordWhileOrphaned = host.holderRecord();
    });
    host.at(workerExitAtMs, () => host.exitWorker(worker as Worker));

    await waiter.report;

    expect(first.reported).toBeUndefined();
    expect(recordWhileOrphaned).toMatchObject({ runId, childProcessGroup: first.children[0].pid });
    expect(waiter.startedAtMs).toBeGreaterThanOrEqual(workerExitAtMs);
  });
});

describe("a nested guarded call inside a guarded command whose outer supervisor is interrupted", () => {
  it("stops every inner process, and starts no second outer command while a worker that keeps its descriptor lives", async () => {
    const host = new MemoryHost();
    let nested: Guard | undefined;
    const inner: { command?: SpawnedChild; worker?: Worker; detached?: Worker } = {};
    const outer = host.launch({
      onSpawn: (outerChild) => {
        host.after(1, () => {
          nested = host.launch({
            insideOf: outerChild,
            onSpawn: (command) => {
              inner.command = command;
              inner.worker = host.forkWorker(command);
              inner.detached = host.forkWorker(command, { ownProcessGroup: true });
            },
          });
        });
      },
    });
    const second = host.launchAt(gapMs, { childExitCode: CLEAN_EXIT_CODE });
    const detachedExitAtMs = 2 * settledMs;
    host.at(settledMs, () => outer.signals.deliver(SIGTERM_NAME));
    host.at(detachedExitAtMs, () => host.exitWorker(inner.detached as Worker));

    await Promise.all([outer.report, second.report]);

    expect(outer.children[0].exitedAtMs).toBe(settledMs);
    expect(inner.command?.exitedAtMs).toBe(settledMs);
    expect(inner.worker?.exitedAtMs).toBe(settledMs);
    expect(nested?.reported).toBeUndefined();
    expect(second.startedAtMs).toBeGreaterThanOrEqual(detachedExitAtMs);
    expect(host.startOrder()).toEqual([outer, nested, second]);
  });
});
