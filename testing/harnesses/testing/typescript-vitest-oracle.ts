/**
 * Spec-declared Vitest project names, pool names, and level suffixes held independently of
 * `vitest.config.ts` and `testing/vitest-policy.ts`.
 */
export const EXPECTED_VITEST_PROJECT_NAME = {
  L1: "l1",
  L2: "l2",
} as const;

export const EXPECTED_VITEST_PROJECT_POOL = {
  THREADS: "threads",
  FORKS: "forks",
} as const;

export const EXPECTED_VITEST_LEVEL_TEST_SUFFIX = {
  L1: ".l1.test.ts",
  L2: ".l2.test.ts",
} as const;

export const EXPECTED_VITEST_SHARED_EXCLUDES = [
  "**/node_modules/**",
  "**/dist/**",
  "testing/fixtures/**/*.test.ts",
] as const;

export const EXPECTED_VITEST_PACKAGE_NAME = "vitest";
export const EXPECTED_MIXED_FIXTURE_FAILING_CASE = "mixed suite failing case";
