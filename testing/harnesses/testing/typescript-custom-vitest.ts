/**
 * Real-filesystem fixture staging a minimal distinguishable Vitest package inside a temporary
 * product's own `node_modules` so level-2 tests verify product-anchored Vitest resolution.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import { EXPECTED_VITEST_PACKAGE_NAME } from "@testing/harnesses/testing/typescript-vitest-oracle";

const CUSTOM_VITEST_NODE_ENTRY_SOURCE = `export async function createVitest(_mode, options) {
  return {
    projects: [],
    async start(cliFilters) {
      for (const reporter of options.reporters ?? []) {
        await reporter.onTestModuleEnd?.({
          moduleId: cliFilters[0],
          diagnostic: () => ({ importDurations: {} }),
          meta: () => ({}),
        });
        await reporter.onTestRunEnd?.([], [], "passed");
      }
    },
    async close() {},
  };
}
`;

export async function stageDistinguishableProductVitest(productDir: string): Promise<void> {
  const vitestPackageDir = join(productDir, "node_modules", EXPECTED_VITEST_PACKAGE_NAME);
  await mkdir(vitestPackageDir, { recursive: true });
  await writeFile(join(productDir, TYPESCRIPT_MARKER), "{}");
  await writeFile(
    join(vitestPackageDir, "package.json"),
    JSON.stringify({
      name: EXPECTED_VITEST_PACKAGE_NAME,
      type: "module",
      exports: { "./node": "./node-entry.mjs" },
    }),
  );
  await writeFile(join(vitestPackageDir, "node-entry.mjs"), CUSTOM_VITEST_NODE_ENTRY_SOURCE);
}
