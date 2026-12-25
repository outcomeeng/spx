import { cpus } from "node:os";
import { defineConfig } from "vitest/config";

import { VITEST_PROJECT_NAME, VITEST_PROJECT_POOL, VITEST_TEST_TIMEOUT } from "./testing/vitest-policy";

export const CI_ENV_TRUE = "true";

export interface ProjectWorkerBounds {
  readonly l1: number;
  readonly l2: number;
}

/**
 * Derive Vitest project worker caps from `CI === "true"` alone so CI runners
 * utilize available cores while local runs keep host load bounded.
 */
export function resolveProjectWorkerBounds(
  ciEnv: string | undefined,
  cpuCount: number,
): ProjectWorkerBounds {
  if (ciEnv === CI_ENV_TRUE) {
    return {
      l1: Math.max(1, cpuCount),
      l2: Math.min(2, Math.max(1, Math.floor(cpuCount / 2))),
    };
  }
  return {
    l1: Math.max(2, Math.floor(cpuCount / 2)),
    l2: Math.min(2, Math.max(1, Math.floor(cpuCount / 4))),
  };
}

const root = import.meta.dirname;
const { l1: L1_MAX_WORKERS, l2: L2_MAX_WORKERS } = resolveProjectWorkerBounds(
  process.env.CI,
  cpus().length,
);

export const CLI_EXCLUDE_PROPAGATION_PLUGIN_NAME = "spx:propagate-cli-excludes";

export function propagateProjectExcludes(
  projectExclude: string[],
  rootExcludes: readonly string[],
): void {
  for (const pattern of rootExcludes) {
    if (!projectExclude.includes(pattern)) {
      projectExclude.push(pattern);
    }
  }
}

export default defineConfig({
  plugins: [
    {
      name: CLI_EXCLUDE_PROPAGATION_PLUGIN_NAME,
      configureVitest({ project, vitest }) {
        propagateProjectExcludes(project.config.exclude, vitest.config.exclude);
      },
    },
  ],
  resolve: {
    alias: {
      "@": `${root}/src`,
      "@root": root,
      "@testing": `${root}/testing`,
      "@scripts": `${root}/scripts`,
      "@eslint-rules": `${root}/eslint-rules`,
    },
  },
  test: {
    globals: true,
    environment: "node",
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "testing/fixtures/**/*.test.ts",
    ],
    testTimeout: VITEST_TEST_TIMEOUT,
    projects: [
      {
        extends: true,
        test: {
          name: VITEST_PROJECT_NAME.L1,
          include: ["spx/**/*.l1.test.ts"],
          sequence: { groupOrder: 0 },
          pool: VITEST_PROJECT_POOL.THREADS,
          maxWorkers: L1_MAX_WORKERS,
        },
      },
      {
        extends: true,
        test: {
          name: VITEST_PROJECT_NAME.L2,
          include: ["spx/**/*.l2.test.ts"],
          sequence: { groupOrder: 1 },
          pool: VITEST_PROJECT_POOL.FORKS,
          maxWorkers: L2_MAX_WORKERS,
        },
      },
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: [
        "src/**/*.ts",
        "scripts/**/*.ts",
        "testing/harnesses/**/*.ts",
        "eslint-rules/**/*.ts",
      ],
      exclude: [
        "node_modules/",
        "dist/",
        "**/*.test.ts",
        "**/*.spec.ts",
        "**/*.config.ts",
        "testing/fixtures/**/*",
      ],
    },
  },
});
