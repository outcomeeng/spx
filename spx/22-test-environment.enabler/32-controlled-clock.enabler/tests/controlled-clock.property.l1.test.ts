import { describe, expect, it } from "vitest";

import { arbitraryControlledClockScenario, timerDueTimes } from "@testing/generators/test-environment/controlled-clock";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";
import { createControlledClock } from "@testing/harnesses/test-environment/controlled-clock";

describe("controlled clock", () => {
  it("reads the start plus every advance and fires each due timer once, in order of its due time", () => {
    assertProperty(
      arbitraryControlledClockScenario(),
      (scenario) => {
        const clock = createControlledClock(scenario.startMs);
        const dueTimes = timerDueTimes(scenario);
        const fired: { readonly index: number; readonly atMs: number }[] = [];
        scenario.timerDelaysMs.forEach((delay, index) => {
          clock.setTimeout(() => fired.push({ index, atMs: clock.now() }), delay);
        });

        let elapsedMs = 0;
        for (const advance of scenario.advancesMs) {
          clock.advance(advance);
          elapsedMs += advance;
          const nowMs = scenario.startMs + elapsedMs;
          expect(clock.now()).toBe(nowMs);

          const expectedOrder = dueTimes
            .map((dueMs, index) => ({ index, dueMs }))
            .filter(({ dueMs }) => dueMs <= nowMs)
            .sort((left, right) => left.dueMs - right.dueMs || left.index - right.index);
          expect(fired.map(({ index }) => index)).toEqual(expectedOrder.map(({ index }) => index));
          expect(fired.map(({ atMs }) => atMs)).toEqual(expectedOrder.map(({ dueMs }) => dueMs));
        }
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });
});
