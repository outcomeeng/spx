/**
 * Generator of controlled-clock scenarios: a start time, the delays of the timers scheduled at that
 * time, and a sequence of advances, each at least zero and unbounded above within safe integers.
 *
 * @module generators/test-environment/controlled-clock
 */

import * as fc from "fast-check";

const MAX_TIMERS = 8;
const MAX_ADVANCES = 8;
const MAX_START_MS = 2 ** 40;
const MAX_STEP_MS = 2 ** 40;

export type ControlledClockScenario = {
  readonly startMs: number;
  readonly timerDelaysMs: readonly number[];
  readonly advancesMs: readonly number[];
};

/** The time each timer comes due, from the start time and its delay. */
export function timerDueTimes(scenario: ControlledClockScenario): readonly number[] {
  return scenario.timerDelaysMs.map((delay) => scenario.startMs + delay);
}

/** Scenarios whose delays and advances range from zero to far past any timer. */
export function arbitraryControlledClockScenario(): fc.Arbitrary<ControlledClockScenario> {
  return fc.record({
    startMs: fc.integer({ min: 0, max: MAX_START_MS }),
    timerDelaysMs: fc.array(fc.integer({ min: 0, max: MAX_STEP_MS }), { maxLength: MAX_TIMERS }),
    advancesMs: fc.array(fc.integer({ min: 0, max: MAX_STEP_MS }), { maxLength: MAX_ADVANCES }),
  });
}
