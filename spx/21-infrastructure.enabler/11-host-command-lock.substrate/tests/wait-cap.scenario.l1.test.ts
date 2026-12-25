/**
 * Wait cap scenarios over an in-memory host: one cap bounds the wait for the turn, the slot, and an
 * idle processor together, and an expired cap never starts the command.
 */

import { describe, expect, it } from "vitest";

import { NOT_READY_EXIT_CODE, RESULT_STATUS } from "@/lib/host-command-lock";
import {
  arbitraryArrivalGapMs,
  arbitrarySettledMomentMs,
  arbitraryWaitSecondsBeyondSpan,
  arbitraryWaitSecondsInsideSpan,
  CLEAN_EXIT_CODE,
  FULLY_BUSY_IDLE_PERCENT,
  msToSeconds,
  secondsToMs,
  STATED_LIMITS,
} from "@testing/generators/host-command-lock/host-command-lock";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { type Guard, MemoryHost, STALL_POINT } from "@testing/harnesses/host-command-lock/host-command-lock";

const { DEFAULT_WAIT_MS, READING_INTERVAL_MS, READINGS_SPAN_MS } = STATED_LIMITS;
const waitSeconds = sampleGeneratedValue(arbitraryWaitSecondsBeyondSpan());
const waitMs = secondsToMs(waitSeconds);
const settledMs = sampleGeneratedValue(arbitrarySettledMomentMs());
const gapMs = sampleGeneratedValue(arbitraryArrivalGapMs());

describe("wait cap", () => {
  it.each([
    ["the given cap", { waitSeconds }, waitMs],
    ["the default cap of 14400 seconds", {}, DEFAULT_WAIT_MS],
  ])(
    "never starts the command when the slot stays busy until %s, and re-queues nothing",
    async (_name, given, capMs) => {
      const host = new MemoryHost();
      host.occupySlot();

      const guard = host.launch({ ...given, childExitCode: CLEAN_EXIT_CODE });
      const { exitCode, result } = await guard.report;
      const attemptsAtEnd = guard.slotAttemptsAtMs.length;
      await host.untilIdle();

      expect(result).toMatchObject({ started: false, status: RESULT_STATUS.NOT_READY });
      expect(exitCode).toBe(NOT_READY_EXIT_CODE);
      expect(guard.reportedAtMs).toBeGreaterThanOrEqual(capMs);
      expect(guard.reportedAtMs).toBeLessThan(capMs + READING_INTERVAL_MS);
      expect(attemptsAtEnd).toBeGreaterThan(0);
      expect(guard.slotAttemptsAtMs).toHaveLength(attemptsAtEnd);
      expect(guard.slotTakenAtMs).toBeUndefined();
      expect(host.spawns).toEqual([]);
      expect(host.ticketNames()).toEqual([]);
      expect(host.openGuardDescriptors()).toBe(0);
    },
  );

  it.each([
    ["before the readings cover ten seconds", {}, sampleGeneratedValue(arbitraryWaitSecondsInsideSpan())],
    ["while the processor stays busy", { idlePercents: [FULLY_BUSY_IDLE_PERCENT] }, waitSeconds],
  ])("never starts the command on a free slot when the cap expires %s", async (_name, hostOptions, seconds) => {
    const host = new MemoryHost(hostOptions);

    const { exitCode, result } = await host.launch({ childExitCode: CLEAN_EXIT_CODE, waitSeconds: seconds }).report;

    expect(result).toMatchObject({ started: false, status: RESULT_STATUS.NOT_READY });
    expect(exitCode).toBe(NOT_READY_EXIT_CODE);
    expect(host.spawns).toEqual([]);
    expect(host.slotHeld()).toBe(false);
  });

  it("never starts the command when the cap expires while an earlier command has its turn", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const earlier: Guard = host.launch({ childExitCode: CLEAN_EXIT_CODE });
    const capped = host.launchAt(gapMs, { childExitCode: CLEAN_EXIT_CODE, waitSeconds });
    host.at(2 * waitMs, slot.release);

    const [, { result }] = await Promise.all([earlier.report, capped.report]);

    expect(result).toMatchObject({ started: false, status: RESULT_STATUS.NOT_READY });
    expect(capped.reportedAtMs).toBeLessThan(gapMs + waitMs + READING_INTERVAL_MS);
    expect(host.startOrder()).toEqual([earlier]);
  });

  it("counts the wait for the turn and the wait for an idle processor against one cap", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const earlier = host.launch({
      childExitCode: CLEAN_EXIT_CODE,
      // Long enough for a whole reading of the busy processor while the slot is still held.
      childRunMs: 2 * READING_INTERVAL_MS,
      onSpawn: () => host.setIdle(FULLY_BUSY_IDLE_PERCENT),
    });
    const capMs = 2 * settledMs;
    const capped = host.launchAt(gapMs, { childExitCode: CLEAN_EXIT_CODE, waitSeconds: msToSeconds(capMs) });
    host.at(settledMs, slot.release);

    const [, { result }] = await Promise.all([earlier.report, capped.report]);

    expect(earlier.startedAtMs).toBeLessThan(capMs);
    expect(result).toMatchObject({ started: false, status: RESULT_STATUS.NOT_READY });
    expect(capped.reportedAtMs).toBeGreaterThanOrEqual(gapMs + capMs);
    expect(capped.reportedAtMs).toBeLessThan(gapMs + capMs + READING_INTERVAL_MS);
    expect(host.startOrder()).toEqual([earlier]);
  });

  it.each(Object.values(STALL_POINT))(
    "never starts the command when the cap expires after a passing idle check, once the step %s is done",
    async (at) => {
      const host = new MemoryHost();
      // The idle check passes before the cap, and the stall alone carries the clock past it.
      const capMs = READINGS_SPAN_MS + READING_INTERVAL_MS;

      const guard = host.launch({
        childExitCode: CLEAN_EXIT_CODE,
        waitSeconds: msToSeconds(capMs),
        stall: { at, ms: READING_INTERVAL_MS + 1 },
      });
      const { result } = await guard.report;

      expect(guard.slotTakenAtMs).toBeLessThan(capMs);
      expect(result).toMatchObject({ started: false, status: RESULT_STATUS.NOT_READY });
      expect(host.spawns).toEqual([]);
      expect(host.slotHeld()).toBe(false);
      expect(host.openGuardDescriptors()).toBe(0);
    },
  );
});
