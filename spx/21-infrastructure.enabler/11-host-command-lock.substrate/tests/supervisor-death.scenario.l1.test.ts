/**
 * Supervisor death scenarios over an in-memory host. A supervisor killed at a scripted point leaves
 * the slot to the descriptor its child inherited; the host closes the supervisor's own descriptors,
 * as the kernel does for a dead process.
 */

import { describe, expect, it } from "vitest";

import type { HolderRecord } from "@/lib/host-command-lock";
import {
  arbitraryArrivalGapMs,
  arbitraryDistinctLabels,
  arbitrarySettledMomentMs,
  CLEAN_EXIT_CODE,
  STATED_LIMITS,
} from "@testing/generators/host-command-lock/host-command-lock";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { MemoryHost, SUPERVISOR_DEATH } from "@testing/harnesses/host-command-lock/host-command-lock";

const [runId, waiterRunId] = sampleGeneratedValue(arbitraryDistinctLabels(2));
const gapMs = sampleGeneratedValue(arbitraryArrivalGapMs());
const childRunMs = sampleGeneratedValue(arbitrarySettledMomentMs());

describe("a supervisor killed while it holds the slot", () => {
  it.each([
    ["the child's process group", SUPERVISOR_DEATH.AFTER_GROUP_RECORD, true],
    ["the child's process group unknown", SUPERVISOR_DEATH.BEFORE_GROUP_RECORD, false],
  ])(
    "keeps the slot until the child exits, with the holder record naming the orphaned run and %s",
    async (_name, supervisorDeath, groupKnown) => {
      const host = new MemoryHost();
      let recordWhileWaiting: HolderRecord | undefined;
      const orphaned = host.launch({
        runId,
        supervisorDeath,
        childExitCode: CLEAN_EXIT_CODE,
        childRunMs,
        onSpawn: () =>
          host.after(childRunMs - 1, () => {
            recordWhileWaiting = host.holderRecord();
          }),
      });
      const waiter = host.launchAt(gapMs, { runId: waiterRunId, childExitCode: CLEAN_EXIT_CODE });

      const { result } = await waiter.report;

      const [child] = orphaned.children;
      expect(waiter.startedAtMs).toBeGreaterThanOrEqual(child.exitedAtMs as number);
      expect(result?.started).toBe(true);
      expect(recordWhileWaiting).toMatchObject({
        runId,
        supervisorPid: orphaned.pid,
        workingDirectory: host.identity.workingDirectory,
        childProcessGroup: groupKnown ? child.pid : null,
      });
      expect(Date.parse(recordWhileWaiting?.startedAt as string)).toBe(
        host.identity.startedAtMs + child.spawnedAtMs,
      );
    },
  );

  it("admits a waiter without waiting for any child when the supervisor dies after taking the lock and before spawning", async () => {
    const host = new MemoryHost();
    const dead = host.launch({ runId, supervisorDeath: SUPERVISOR_DEATH.BEFORE_SPAWN });
    const waiter = host.launchAt(gapMs, { runId: waiterRunId, childExitCode: CLEAN_EXIT_CODE });

    await waiter.report;

    expect(dead.slotTakenAtMs).toBeDefined();
    expect(host.startOrder()).toEqual([waiter]);
    expect(waiter.startedAtMs).toBeLessThan((dead.slotTakenAtMs as number) + STATED_LIMITS.READING_INTERVAL_MS);
  });
});

describe("a supervisor killed before it reports", () => {
  it("leaves no result line and no exit code, with the holder record the only evidence naming the run", async () => {
    const host = new MemoryHost();
    const dead = host.launch({
      runId,
      supervisorDeath: SUPERVISOR_DEATH.AFTER_GROUP_RECORD,
      childExitCode: CLEAN_EXIT_CODE,
      childRunMs,
    });

    await host.untilIdle();

    expect(dead.children).toHaveLength(1);
    expect(dead.reported).toBeUndefined();
    expect(host.holderRecord()?.runId).toBe(runId);
  });
});
