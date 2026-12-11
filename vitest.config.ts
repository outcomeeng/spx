import { cpus } from "node:os";
import { defineConfig } from "vitest/config";

import { VITEST_PROJECT_NAME, VITEST_PROJECT_POOL, VITEST_TEST_TIMEOUT } from "./testing/vitest-policy";

const root = import.meta.dirname;
const cpuCount = cpus().length;
const L1_MAX_WORKERS = Math.max(2, Math.floor(cpuCount / 2));
const L2_MAX_WORKERS = Math.min(3, Math.max(1, Math.floor(cpuCount / 4)));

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
