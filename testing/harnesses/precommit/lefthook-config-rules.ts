import { parse } from "yaml";

import { BUILD_INVOCATION, VITEST_RUN_INVOCATION } from "@/interfaces/cli/invocation";

export const LEFTHOOK_HOOK_SECTIONS = {
  PRE_COMMIT: "pre-commit",
  PRE_PUSH: "pre-push",
  POST_CHECKOUT: "post-checkout",
  POST_MERGE: "post-merge",
  POST_REWRITE: "post-rewrite",
} as const;

export const LEFTHOOK_EXPECTED_COMMANDS = {
  REBUILD_DIST: "rebuild-dist",
  INSTALL_DEPS: "install-deps",
} as const;

export const LEFTHOOK_EXPECTED_GATES = {
  MAIN_CHECKOUT_GATE: "src/lib/precommit/main-checkout-gate.ts",
  DEPS_INSTALL_GATE: "src/lib/precommit/deps-install-gate.ts",
  FROZEN_LOCKFILE_INSTALL: "pnpm install --frozen-lockfile",
} as const;

const COMMANDS_KEY = "commands";
const RUN_KEY = "run";

export const PRE_PUSH_VALIDATION_COMMAND_FRAGMENTS: readonly string[] = [
  BUILD_INVOCATION,
  "pnpm run validate",
  "pnpm test",
  "pnpm run test",
  VITEST_RUN_INVOCATION,
  "spx test",
].map((fragment) => fragment.toLowerCase());

export const SONARCLOUD_COMMIT_BOUNDARY_FRAGMENTS = [
  "sonar",
  "spx_sonar",
  "testing/fixtures",
  "fixture-exclusion",
] as const;

export type LefthookConfig = Record<string, unknown>;

export interface CommitBoundaryHooksInspection {
  readonly hasPreCommitSection: boolean;
  readonly prePushValidationFragmentsFound: readonly string[];
  readonly sonarCloudCommitBoundaryFragmentsFound: readonly string[];
}

export interface LifecycleHookGatesInspection {
  readonly postMergeCommands: readonly string[];
  readonly postRewriteCommands: readonly string[];
  readonly postCheckoutCommands: readonly string[];
  readonly postMergeRun: string | undefined;
  readonly postRewriteRun: string | undefined;
  readonly postCheckoutRun: string | undefined;
}

function isPlainRecord(value: unknown): value is LefthookConfig {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseLefthookConfig(yamlText: string): LefthookConfig {
  const parsed: unknown = parse(yamlText);
  if (!isPlainRecord(parsed)) {
    throw new Error("Parsed lefthook configuration must be a YAML mapping");
  }
  return parsed;
}

function readSection(config: LefthookConfig, sectionName: string): LefthookConfig | undefined {
  if (!Object.hasOwn(config, sectionName)) {
    return undefined;
  }
  const value = config[sectionName];
  return isPlainRecord(value) ? value : undefined;
}

function readCommands(config: LefthookConfig, sectionName: string): LefthookConfig | undefined {
  const section = readSection(config, sectionName);
  if (section === undefined) {
    return undefined;
  }
  const commands = section[COMMANDS_KEY];
  return isPlainRecord(commands) ? commands : undefined;
}

function readCommandRun(config: LefthookConfig, sectionName: string, commandName: string): string | undefined {
  const commands = readCommands(config, sectionName);
  if (commands === undefined) {
    return undefined;
  }
  const entry = commands[commandName];
  if (!isPlainRecord(entry)) {
    return undefined;
  }
  const run = entry[RUN_KEY];
  return typeof run === "string" ? run : undefined;
}

function serializedSection(config: LefthookConfig, sectionName: string): string | undefined {
  const section = readSection(config, sectionName);
  return section === undefined ? undefined : JSON.stringify(section).toLowerCase();
}

export function inspectCommitBoundaryHooks(config: LefthookConfig): CommitBoundaryHooksInspection {
  const hasPreCommitSection = Object.hasOwn(config, LEFTHOOK_HOOK_SECTIONS.PRE_COMMIT);
  const prePushSerialized = serializedSection(config, LEFTHOOK_HOOK_SECTIONS.PRE_PUSH);
  const prePushValidationFragmentsFound = prePushSerialized === undefined
    ? []
    : PRE_PUSH_VALIDATION_COMMAND_FRAGMENTS.filter((fragment) => prePushSerialized.includes(fragment));

  const commitBoundarySections = [LEFTHOOK_HOOK_SECTIONS.PRE_COMMIT, LEFTHOOK_HOOK_SECTIONS.PRE_PUSH] as const;
  const sonarMatches = new Set<string>();
  for (const sectionName of commitBoundarySections) {
    const serialized = serializedSection(config, sectionName);
    if (serialized === undefined) continue;
    for (const fragment of SONARCLOUD_COMMIT_BOUNDARY_FRAGMENTS) {
      if (serialized.includes(fragment)) {
        sonarMatches.add(fragment);
      }
    }
  }

  return {
    hasPreCommitSection,
    prePushValidationFragmentsFound,
    sonarCloudCommitBoundaryFragmentsFound: [...sonarMatches],
  };
}

export function inspectLifecycleHookGates(config: LefthookConfig): LifecycleHookGatesInspection {
  const postMergeCommands = Object.keys(readCommands(config, LEFTHOOK_HOOK_SECTIONS.POST_MERGE) ?? {});
  const postRewriteCommands = Object.keys(readCommands(config, LEFTHOOK_HOOK_SECTIONS.POST_REWRITE) ?? {});
  const postCheckoutCommands = Object.keys(readCommands(config, LEFTHOOK_HOOK_SECTIONS.POST_CHECKOUT) ?? {});

  return {
    postMergeCommands,
    postRewriteCommands,
    postCheckoutCommands,
    postMergeRun: readCommandRun(config, LEFTHOOK_HOOK_SECTIONS.POST_MERGE, LEFTHOOK_EXPECTED_COMMANDS.REBUILD_DIST),
    postRewriteRun: readCommandRun(
      config,
      LEFTHOOK_HOOK_SECTIONS.POST_REWRITE,
      LEFTHOOK_EXPECTED_COMMANDS.REBUILD_DIST,
    ),
    postCheckoutRun: readCommandRun(
      config,
      LEFTHOOK_HOOK_SECTIONS.POST_CHECKOUT,
      LEFTHOOK_EXPECTED_COMMANDS.INSTALL_DEPS,
    ),
  };
}

export function createSampleCompliantLefthookYaml(): string {
  return [
    `${LEFTHOOK_HOOK_SECTIONS.POST_CHECKOUT}:`,
    `  ${COMMANDS_KEY}:`,
    `    ${LEFTHOOK_EXPECTED_COMMANDS.INSTALL_DEPS}:`,
    `      ${RUN_KEY}: "${LEFTHOOK_EXPECTED_GATES.DEPS_INSTALL_GATE}; ${LEFTHOOK_EXPECTED_GATES.FROZEN_LOCKFILE_INSTALL}"`,
    `${LEFTHOOK_HOOK_SECTIONS.POST_MERGE}:`,
    `  ${COMMANDS_KEY}:`,
    `    ${LEFTHOOK_EXPECTED_COMMANDS.REBUILD_DIST}:`,
    `      ${RUN_KEY}: "${LEFTHOOK_EXPECTED_GATES.MAIN_CHECKOUT_GATE}; ${BUILD_INVOCATION}"`,
    `${LEFTHOOK_HOOK_SECTIONS.POST_REWRITE}:`,
    `  ${COMMANDS_KEY}:`,
    `    ${LEFTHOOK_EXPECTED_COMMANDS.REBUILD_DIST}:`,
    `      ${RUN_KEY}: "${LEFTHOOK_EXPECTED_GATES.MAIN_CHECKOUT_GATE}; ${BUILD_INVOCATION}"`,
  ].join("\n");
}

export function createSamplePreCommitLefthookYaml(): string {
  return [
    `${LEFTHOOK_HOOK_SECTIONS.PRE_COMMIT}:`,
    `  ${COMMANDS_KEY}:`,
    `    lint:`,
    `      ${RUN_KEY}: "pnpm run lint"`,
  ].join("\n");
}

export function createSampleValidationPrePushLefthookYaml(): string {
  return [
    `${LEFTHOOK_HOOK_SECTIONS.PRE_PUSH}:`,
    `  ${COMMANDS_KEY}:`,
    `    validate:`,
    `      ${RUN_KEY}: "${BUILD_INVOCATION}; pnpm run validate"`,
  ].join("\n");
}

export function createSampleSonarCommitBoundaryLefthookYaml(): string {
  return [
    `${LEFTHOOK_HOOK_SECTIONS.PRE_PUSH}:`,
    `  ${COMMANDS_KEY}:`,
    `    sync:`,
    `      ${RUN_KEY}: "node scripts/${SONARCLOUD_COMMIT_BOUNDARY_FRAGMENTS[0]}-check.mjs"`,
  ].join("\n");
}
