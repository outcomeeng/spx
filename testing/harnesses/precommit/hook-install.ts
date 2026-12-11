import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { parse } from "yaml";

import { BUILD_INVOCATION, VITEST_RUN_INVOCATION } from "@/interfaces/cli/invocation";
import { HOOK_FILE_ENCODING, LEFTHOOK_CONFIG_FILE } from "@/lib/precommit/install-hooks";

const rebuildCommandName = "rebuild-dist";
const installDepsCommandName = "install-deps";
const preCommitSectionName = "pre-commit";
const prePushSectionName = "pre-push";
const postCheckoutSectionName = "post-checkout";
const postMergeSectionName = "post-merge";
const postRewriteSectionName = "post-rewrite";
const commandsKey = "commands";
const runKey = "run";
const prePushValidationCommandFragments = [
  BUILD_INVOCATION,
  "pnpm run validate",
  "pnpm test",
  "pnpm run test",
  VITEST_RUN_INVOCATION,
  "spx test",
].map((fragment) => fragment.toLowerCase());
const sonarCloudCommitBoundaryFragments = ["sonar", "spx_sonar", "testing/fixtures", "fixture-exclusion"] as const;

type LefthookConfig = Record<string, unknown>;

function asConfigRecord(value: unknown): LefthookConfig {
  expect(value).toBeTypeOf("object");
  expect(value).not.toBeNull();
  expect(Array.isArray(value)).toBe(false);
  return value as LefthookConfig;
}

function readConfigSection(config: LefthookConfig, sectionName: string): LefthookConfig {
  return asConfigRecord(config[sectionName]);
}

function readCommands(config: LefthookConfig, sectionName: string): LefthookConfig {
  return asConfigRecord(readConfigSection(config, sectionName)[commandsKey]);
}

function readCommand(config: LefthookConfig, sectionName: string, commandName: string): LefthookConfig {
  return asConfigRecord(readCommands(config, sectionName)[commandName]);
}

function readCommandRun(config: LefthookConfig, sectionName: string, commandName: string): string {
  const run = readCommand(config, sectionName, commandName)[runKey];
  expect(run).toBeTypeOf("string");
  return run as string;
}

function hasConfigSection(config: LefthookConfig, sectionName: string): boolean {
  return Object.hasOwn(config, sectionName);
}

function serializedConfigSection(config: LefthookConfig, sectionName: string): string | null {
  if (!hasConfigSection(config, sectionName)) {
    return null;
  }

  return JSON.stringify(readConfigSection(config, sectionName)).toLowerCase();
}

async function readProductLefthookConfig(): Promise<LefthookConfig> {
  return asConfigRecord(parse(await readFile(join(process.cwd(), LEFTHOOK_CONFIG_FILE), HOOK_FILE_ENCODING)));
}

export async function assertLefthookConfigAvoidsCommitBoundaryValidationHooks(): Promise<void> {
  const config = await readProductLefthookConfig();
  const prePushSection = serializedConfigSection(config, prePushSectionName);

  expect(config).not.toHaveProperty(preCommitSectionName);
  if (prePushSection !== null) {
    for (const fragment of prePushValidationCommandFragments) {
      expect(prePushSection).not.toContain(fragment);
    }
  }
}

export async function assertLefthookConfigDeclaresNoSonarCloudCommitBoundaryHook(): Promise<void> {
  const config = await readProductLefthookConfig();
  const commitBoundarySections = [preCommitSectionName, prePushSectionName] as const;

  for (const sectionName of commitBoundarySections) {
    const section = serializedConfigSection(config, sectionName);
    if (section === null) {
      continue;
    }

    for (const fragment of sonarCloudCommitBoundaryFragments) {
      expect(section).not.toContain(fragment);
    }
  }
}

export async function assertLefthookConfigRoutesLifecycleHooksThroughGates(): Promise<void> {
  const config = await readProductLefthookConfig();
  const postMergeRun = readCommandRun(config, postMergeSectionName, rebuildCommandName);
  const postRewriteRun = readCommandRun(config, postRewriteSectionName, rebuildCommandName);
  const postCheckoutRun = readCommandRun(config, postCheckoutSectionName, installDepsCommandName);

  expect(Object.keys(readCommands(config, postMergeSectionName))).toEqual([rebuildCommandName]);
  expect(Object.keys(readCommands(config, postRewriteSectionName))).toEqual([rebuildCommandName]);
  expect(Object.keys(readCommands(config, postCheckoutSectionName))).toEqual([installDepsCommandName]);
  expect(postMergeRun).toContain("src/lib/precommit/main-checkout-gate.ts");
  expect(postRewriteRun).toContain("src/lib/precommit/main-checkout-gate.ts");
  expect(postCheckoutRun).toContain("src/lib/precommit/deps-install-gate.ts");
  expect(postCheckoutRun).toContain("pnpm install --frozen-lockfile");
}
