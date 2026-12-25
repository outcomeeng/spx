/**
 * A clock whose time advances only when a test advances it, with timers that fire as the advance
 * passes their due time.
 *
 * @module harnesses/test-environment/controlled-clock
 */

/** A timer the clock holds until an advance reaches its due time. */
export type ControlledClockTimer = number;

/** The clock a level-1 test injects in place of real time. */
export interface ControlledClock {
  /** The current time in milliseconds. */
  now(): number;
  /** Schedules the callback at the current time plus the delay, and returns its timer. */
  setTimeout(callback: () => void, delayMs: number): ControlledClockTimer;
  /** Cancels a timer that has not fired. */
  clearTimeout(timer: ControlledClockTimer): void;
  /** Moves time forward, firing each timer due at or before the new time once, in order of its due time. */
  advance(ms: number): void;
}

type ScheduledTimer = {
  readonly id: ControlledClockTimer;
  readonly dueMs: number;
  readonly callback: () => void;
};

/** A clock that reads `startMs` until a test advances it. */
export function createControlledClock(startMs: number): ControlledClock {
  let nowMs = startMs;
  let nextId = 1;
  const pending = new Map<ControlledClockTimer, ScheduledTimer>();

  const nextDue = (limitMs: number): ScheduledTimer | undefined => {
    let earliest: ScheduledTimer | undefined;
    for (const timer of pending.values()) {
      if (timer.dueMs > limitMs) continue;
      if (
        earliest === undefined || timer.dueMs < earliest.dueMs
        || (timer.dueMs === earliest.dueMs && timer.id < earliest.id)
      ) {
        earliest = timer;
      }
    }
    return earliest;
  };

  return {
    now: () => nowMs,
    setTimeout(callback, delayMs) {
      const id = nextId++;
      pending.set(id, { id, dueMs: nowMs + Math.max(0, delayMs), callback });
      return id;
    },
    clearTimeout(timer) {
      pending.delete(timer);
    },
    advance(ms) {
      const targetMs = nowMs + Math.max(0, ms);
      for (let timer = nextDue(targetMs); timer !== undefined; timer = nextDue(targetMs)) {
        pending.delete(timer.id);
        nowMs = timer.dueMs;
        timer.callback();
      }
      nowMs = targetMs;
    },
  };
}
