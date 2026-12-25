/**
 * Idle check scenarios over an in-memory host: how the readings of the processor admit a waiting
 * command, what discards them, and which host measures decide nothing.
 */

import { describe, expect, it } from "vitest";

import { RESULT_STATUS } from "@/lib/host-command-lock";
import { BUSY_RETRY_BASE_MS, BUSY_RETRY_JITTER_MS } from "@/lib/host-command-lock/constants";
import {
  arbitraryCpuCount,
  arbitraryFailingIdlePercent,
  arbitraryIdlePercents,
  arbitraryLoadAveragesFarAbove,
  arbitraryOverGapMs,
  arbitraryPassingIdlePercent,
  arbitraryRaisedMemoryPressureLevel,
  arbitraryReadCount,
  arbitraryRetryJitters,
  arbitrarySettledMomentMs,
  arbitraryUnderGapMs,
  arbitraryWaitSecondsBeyondSpan,
  CLEAN_EXIT_CODE,
  FULLY_BUSY_IDLE_PERCENT,
  FULLY_IDLE_PERCENT,
  RETRY_DELAY_COUNT,
  STATED_LIMITS,
} from "@testing/generators/host-command-lock/host-command-lock";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { DISTORTION, MemoryHost } from "@testing/harnesses/host-command-lock/host-command-lock";

const { MIN_IDLE_PERCENT, READING_INTERVAL_MS, READINGS_SPAN_MS, START_AFTER_BUSY_JOB_MS } = STATED_LIMITS;
const readCount = sampleGeneratedValue(arbitraryReadCount());
const overGapMs = sampleGeneratedValue(arbitraryOverGapMs());
const underGapMs = sampleGeneratedValue(arbitraryUnderGapMs());
const settledMs = sampleGeneratedValue(arbitrarySettledMomentMs());

describe("a guarded command that arrives at a free slot", () => {
  it("starts once its readings cover ten seconds and never sooner on a processor exactly 30% idle over all CPUs together", async () => {
    const host = new MemoryHost({ idlePercents: sampleGeneratedValue(arbitraryIdlePercents(MIN_IDLE_PERCENT)) });

    const guard = host.launch({ childExitCode: CLEAN_EXIT_CODE });
    const { result } = await guard.report;

    expect(result?.started).toBe(true);
    expect(guard.readsAtMs).toEqual([0, READING_INTERVAL_MS, 2 * READING_INTERVAL_MS]);
    expect(guard.startedAtMs).toBeGreaterThanOrEqual(READINGS_SPAN_MS);
    expect(guard.startedAtMs).toBeLessThan(READINGS_SPAN_MS + READING_INTERVAL_MS);
  });

  it("reads the processor every five seconds while it waits, whatever its randomized delays are", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const guard = host.launch({
      childExitCode: CLEAN_EXIT_CODE,
      retryJitters: sampleGeneratedValue(arbitraryRetryJitters(RETRY_DELAY_COUNT)),
    });
    host.at(settledMs, slot.release);

    await guard.report;

    expect(guard.readsAtMs.length).toBeGreaterThan(settledMs / READING_INTERVAL_MS);
    expect(guard.readsAtMs).toEqual(guard.readsAtMs.map((_, index) => index * READING_INTERVAL_MS));
  });

  it.each([
    ["one percent below the limit", MIN_IDLE_PERCENT - 1],
    ["at some percentage below the limit", sampleGeneratedValue(arbitraryFailingIdlePercent())],
  ])("never starts on a processor whose CPUs together stay %s", async (_name, meanPercent) => {
    const host = new MemoryHost({ idlePercents: sampleGeneratedValue(arbitraryIdlePercents(meanPercent)) });

    const { result } = await host.launch({
      childExitCode: CLEAN_EXIT_CODE,
      waitSeconds: sampleGeneratedValue(arbitraryWaitSecondsBeyondSpan()),
    }).report;

    expect(result).toMatchObject({ started: false, status: RESULT_STATUS.NOT_READY });
    expect(host.spawns).toEqual([]);
  });
});

describe("a waiting command whose readings pass until one does not", () => {
  it("starts only after ten further seconds of passing readings when one shows less than 30% idle", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const guard = host.launch({
      childExitCode: CLEAN_EXIT_CODE,
      onRead: (count) => {
        if (count === readCount) host.setIdle(sampleGeneratedValue(arbitraryFailingIdlePercent()));
        if (count === readCount + 1) {
          host.setIdle(FULLY_IDLE_PERCENT);
          host.after(1, slot.release);
        }
      },
    });

    await guard.report;

    const badReadingAtMs = guard.readsAtMs[readCount];
    expect(guard.startedAtMs).toBeGreaterThanOrEqual(badReadingAtMs + READINGS_SPAN_MS);
    expect(guard.startedAtMs).toBeLessThan(badReadingAtMs + READINGS_SPAN_MS + READING_INTERVAL_MS);
  });

  it.each(Object.values(DISTORTION))(
    "starts only after ten further seconds of passing readings when one is invalid because the counters are %s",
    async (distortion) => {
      const host = new MemoryHost();
      const slot = host.occupySlot();
      const guard = host.launch({
        childExitCode: CLEAN_EXIT_CODE,
        distortedRead: { count: readCount, as: distortion },
        onRead: (count) => {
          if (count === readCount) host.after(1, slot.release);
        },
      });

      await guard.report;

      const badReadingAtMs = guard.readsAtMs[readCount - 1];
      expect(guard.startedAtMs).toBeGreaterThanOrEqual(badReadingAtMs + READINGS_SPAN_MS);
      // An invalid read may also spoil the reading that would start from it.
      expect(guard.startedAtMs).toBeLessThan(badReadingAtMs + READINGS_SPAN_MS + 2 * READING_INTERVAL_MS);
    },
  );

  it("starts only after ten further seconds of passing readings when one comes more than ten seconds after the one before it", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const guard = host.launch({
      childExitCode: CLEAN_EXIT_CODE,
      onRead: (count) => {
        if (count === readCount) {
          host.after(1, () => host.stop(guard));
          host.after(1 + overGapMs, () => host.resume(guard));
        }
        if (count === readCount + 1) host.after(1, slot.release);
      },
    });

    await guard.report;

    const lateReadingAtMs = guard.readsAtMs[readCount];
    expect(lateReadingAtMs - guard.readsAtMs[readCount - 1]).toBeGreaterThan(STATED_LIMITS.MAX_READING_GAP_MS);
    expect(guard.startedAtMs).toBeGreaterThanOrEqual(lateReadingAtMs + READINGS_SPAN_MS);
    expect(guard.startedAtMs).toBeLessThan(lateReadingAtMs + READINGS_SPAN_MS + READING_INTERVAL_MS);
  });

  it("keeps the readings before a gap of less than ten seconds", async () => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    const guard = host.launch({
      childExitCode: CLEAN_EXIT_CODE,
      onRead: (count) => {
        if (count !== readCount) return;
        host.after(1, () => {
          host.stop(guard);
          slot.release();
        });
        host.after(1 + underGapMs, () => host.resume(guard));
      },
    });

    await guard.report;

    const resumedAtMs = guard.readsAtMs[readCount - 1] + 1 + underGapMs;
    expect(guard.startedAtMs).toBeGreaterThanOrEqual(resumedAtMs);
    expect(guard.startedAtMs).toBeLessThan(resumedAtMs + READING_INTERVAL_MS);
  });
});

describe("a command that has waited for more than ten seconds behind a job that leaves the processor idle enough", () => {
  it("starts at its next retry when the job ends, with no further reading in between", async () => {
    const host = new MemoryHost({ idlePercents: [sampleGeneratedValue(arbitraryPassingIdlePercent())] });
    const slot = host.occupySlot();
    let releasedAtMs = Number.NaN;
    const guard = host.launch({
      childExitCode: CLEAN_EXIT_CODE,
      onRead: (count) => {
        if (count !== readCount) return;
        host.after(1, () => {
          releasedAtMs = host.nowMs();
          slot.release();
        });
      },
    });

    await guard.report;

    const startedAtMs = guard.startedAtMs as number;
    expect(releasedAtMs).toBeGreaterThan(READINGS_SPAN_MS);
    expect(startedAtMs).toBeGreaterThanOrEqual(releasedAtMs);
    expect(startedAtMs - releasedAtMs).toBeLessThanOrEqual(BUSY_RETRY_BASE_MS + BUSY_RETRY_JITTER_MS);
    expect(guard.readsAtMs.filter((at) => at >= releasedAtMs && at <= startedAtMs)).toEqual([]);
    expect(guard.readsAtMs).toEqual(guard.readsAtMs.map((_, index) => index * READING_INTERVAL_MS));
  });
});

describe("a waiting command whose readings pass and grow old", () => {
  it.each([
    ["it is stopped", (host: MemoryHost, pause: () => void) => pause()],
    ["the host sleeps", (host: MemoryHost) => host.sleepHost(overGapMs)],
  ])("starts only after new readings cover ten seconds when %s for more than ten seconds", async (_name, disturb) => {
    const host = new MemoryHost();
    const slot = host.occupySlot();
    let goesOnAtMs = Number.NaN;
    const guard = host.launch({
      childExitCode: CLEAN_EXIT_CODE,
      onRead: (count) => {
        if (count !== readCount) return;
        host.after(1, () => {
          goesOnAtMs = host.nowMs() + overGapMs;
          slot.release();
          disturb(host, () => {
            host.stop(guard);
            host.after(overGapMs, () => host.resume(guard));
          });
        });
      },
    });

    await guard.report;

    expect(guard.startedAtMs).toBeGreaterThanOrEqual(goesOnAtMs + READINGS_SPAN_MS);
    expect(guard.startedAtMs).toBeLessThan(goesOnAtMs + READINGS_SPAN_MS + READING_INTERVAL_MS);
  });
});

describe("a command that waits behind a job that uses the whole processor", () => {
  it("starts only after ten seconds of readings without the job when the job ends at the moment of a reading", async () => {
    const host = new MemoryHost({ idlePercents: [FULLY_BUSY_IDLE_PERCENT] });
    const slot = host.occupySlot();
    const guard = host.launch({
      childExitCode: CLEAN_EXIT_CODE,
      onRead: (count) => {
        if (count !== readCount) return;
        host.setIdle(FULLY_IDLE_PERCENT);
        slot.release();
      },
    });

    await guard.report;

    const endedAtMs = guard.readsAtMs[readCount - 1];
    expect(guard.startedAtMs).toBeGreaterThanOrEqual(endedAtMs + READINGS_SPAN_MS);
    expect(guard.startedAtMs).toBeLessThanOrEqual(endedAtMs + START_AFTER_BUSY_JOB_MS);
  });

  it("starts within 20 seconds after the job ends at any other moment", async () => {
    const host = new MemoryHost({ idlePercents: [FULLY_BUSY_IDLE_PERCENT] });
    const slot = host.occupySlot();
    const guard = host.launch({ childExitCode: CLEAN_EXIT_CODE });
    host.at(settledMs, () => {
      host.setIdle(FULLY_IDLE_PERCENT);
      slot.release();
    });

    await guard.report;

    // A reading in which the job ends passes as soon as it shows 30% idle, so ten seconds are no lower bound here.
    expect(guard.startedAtMs).toBeGreaterThan(settledMs);
    expect(guard.startedAtMs).toBeLessThanOrEqual(settledMs + START_AFTER_BUSY_JOB_MS);
  });
});

describe("a guarded command on a host whose other measures are high", () => {
  it.each([
    [
      "load averages",
      { loadAverages: sampleGeneratedValue(arbitraryLoadAveragesFarAbove(sampleGeneratedValue(arbitraryCpuCount()))) },
    ],
    ["memory pressure", { memoryPressureLevel: sampleGeneratedValue(arbitraryRaisedMemoryPressureLevel()) }],
  ])("starts at the same moment as on a host with normal %s", async (_name, measures) => {
    const idlePercents = [sampleGeneratedValue(arbitraryPassingIdlePercent())];
    const normal = new MemoryHost({ idlePercents }).launch({ childExitCode: CLEAN_EXIT_CODE });
    const high = new MemoryHost({ idlePercents, ...measures }).launch({ childExitCode: CLEAN_EXIT_CODE });

    await Promise.all([normal.report, high.report]);

    expect(high.reported?.result?.started).toBe(true);
    expect(high.startedAtMs).toBe(normal.startedAtMs);
    expect(high.startedAtMs).toBeLessThan(READINGS_SPAN_MS + READING_INTERVAL_MS);
  });
});
