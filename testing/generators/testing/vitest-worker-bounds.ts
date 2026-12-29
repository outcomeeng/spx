/**
 * Generators for Vitest project worker-bound property tests.
 *
 * @module testing/generators/testing/vitest-worker-bounds
 */
import * as fc from "fast-check";

const MIN_CPU_COUNT = 1;
const MAX_CPU_COUNT = 64;
const CI_TRUE_VALUE = String(true);

function arbitraryCpuCount(): fc.Arbitrary<number> {
  return fc.integer({ min: MIN_CPU_COUNT, max: MAX_CPU_COUNT });
}

function arbitraryNonTrueCiEnv(): fc.Arbitrary<string | undefined> {
  return fc.oneof(
    fc.constant(undefined),
    fc.constantFrom("TRUE", "True", " true ", String(false), "1", "0", ""),
    fc.string().filter((value) => value !== CI_TRUE_VALUE),
  );
}

export const VITEST_WORKER_BOUNDS_GENERATOR = {
  cpuCount: arbitraryCpuCount,
  nonTrueCiEnv: arbitraryNonTrueCiEnv,
} as const;
