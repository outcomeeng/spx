/**
 * The idle check: readings of the processor taken while a command waits, which admit it once they
 * have shown enough idle time without a gap.
 *
 * A reading compares two reads of the processor times, so it covers the time between them and all
 * logical CPUs together. The first read of a waiting command only opens its first reading.
 *
 * @module lib/host-command-lock/idle-check
 */
import { IDLE_CHECK } from "./constants";

/** Processor time since the host started, by state, for one logical CPU. */
export interface ProcessorTimes {
  readonly user: number;
  readonly nice: number;
  readonly sys: number;
  readonly idle: number;
  readonly irq: number;
}

export interface ProcessorTimesSource {
  /** One entry for each logical CPU; none when the host reports none. */
  read(): readonly ProcessorTimes[];
}

export interface IdleCheck {
  /** Reads the processor times and closes the reading since the read before. */
  read(): void;
  /** The clock reading at which the next read is due. */
  nextReadAtMs(): number;
  /** Whether the readings admit a command at this moment. */
  passes(): boolean;
}

interface ProcessorSnapshot {
  readonly atMs: number;
  readonly times: readonly ProcessorTimes[];
}

function busyTime(times: ProcessorTimes): number {
  return times.user + times.nice + times.sys + times.irq;
}

/** The idle share between two reads, or undefined when the processor times yield no valid reading. */
function idleShare(
  before: readonly ProcessorTimes[],
  after: readonly ProcessorTimes[],
): number | undefined {
  if (before.length !== after.length) return undefined;
  const idle = after.map((times, cpu) => times.idle - before[cpu].idle);
  const busy = after.map((times, cpu) => busyTime(times) - busyTime(before[cpu]));
  const advanced = [...idle, ...busy];
  if (!advanced.every((time) => Number.isFinite(time) && time >= 0)) return undefined;
  const total = sum(advanced);
  return total > 0 ? sum(idle) / total : undefined;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function createIdleCheck(source: ProcessorTimesSource, nowMs: () => number): IdleCheck {
  let last: ProcessorSnapshot | undefined;
  /** Where the unbroken passing readings begin; undefined while there are none. */
  let passingSinceMs: number | undefined;

  return {
    read() {
      const times = source.read();
      if (times.length === 0) throw new Error("The host reports no logical CPU");
      const next: ProcessorSnapshot = { atMs: nowMs(), times };
      if (last !== undefined) {
        const share = idleShare(last.times, next.times);
        if (share === undefined || share < IDLE_CHECK.MIN_IDLE_SHARE) passingSinceMs = undefined;
        else if (next.atMs - last.atMs > IDLE_CHECK.MAX_GAP_MS) passingSinceMs = next.atMs;
        else passingSinceMs ??= last.atMs;
      }
      last = next;
    },
    nextReadAtMs() {
      return last === undefined ? nowMs() : last.atMs + IDLE_CHECK.READING_INTERVAL_MS;
    },
    passes() {
      return last !== undefined
        && passingSinceMs !== undefined
        && last.atMs - passingSinceMs >= IDLE_CHECK.MIN_SPAN_MS
        && nowMs() - last.atMs <= IDLE_CHECK.MAX_GAP_MS;
    },
  };
}
