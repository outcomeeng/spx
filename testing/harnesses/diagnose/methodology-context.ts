import { join } from "node:path";

import { diagnoseCommand } from "@/commands/diagnose";
import { createMethodologyContextProbe } from "@/commands/diagnose/probes";
import { CONFIG_FILE_DEFINITIONS, CONFIG_FILE_FORMAT } from "@/config/index";
import {
  DEFAULT_METHODOLOGY_SOURCE,
  METHODOLOGY_CONFIG_FIELDS,
  METHODOLOGY_SECTION,
  type MethodologyConfig,
} from "@/config/methodology";
import { AGENT_HOME_ENV } from "@/domains/agent";
import { AGENT, type Agent, HARNESS_ENVIRONMENT_CONFIG_FIELDS } from "@/domains/agent-environment/config";
import {
  type MethodologyContextObservation,
  methodologyContextRunner,
} from "@/domains/diagnose/checks/methodology-context";
import { DIAGNOSE_CONFIG_FIELDS, DIAGNOSE_SECTION } from "@/domains/diagnose/config";
import { type CheckRegistry, runDiagnose } from "@/domains/diagnose/engine";
import { CHECK_NAME } from "@/domains/diagnose/manifest";
import { DIAGNOSE_FORMAT } from "@/domains/diagnose/report";
import type { DiagnoseReport } from "@/domains/diagnose/types";
import type { FileTree } from "@/lib/file-system/file-tree";
import { HARNESS_ENVIRONMENT_SECTION } from "@/lib/harness-environment-section";
import {
  METHODOLOGY_CODING_AGENTS,
  methodologyLine,
  type MethodologyTreeFileSystem,
  PROVIDER_MATCH,
} from "@/lib/methodology";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { arbitraryMethodologyVersion } from "@testing/generators/methodology/tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

const IN_MEMORY_PRODUCT_DIR = "/in-memory-methodology-diagnose";
const IN_MEMORY_CODEX_HOME = "/in-memory-agent-homes/codex";
const IN_MEMORY_CLAUDE_HOME = "/in-memory-agent-homes/claude";

async function createInMemoryProductConfig(config: Record<string, unknown>): Promise<{
  readonly productDir: string;
  readonly configFiles: FileTree;
}> {
  const configFiles = createInMemoryFileTree();
  configFiles.writeDirectory(IN_MEMORY_PRODUCT_DIR);
  if (Object.keys(config).length > 0) {
    await configFiles.writeText(
      join(IN_MEMORY_PRODUCT_DIR, CONFIG_FILE_DEFINITIONS[CONFIG_FILE_FORMAT.JSON].filename),
      JSON.stringify(config),
    );
  }
  return { productDir: IN_MEMORY_PRODUCT_DIR, configFiles };
}

/** A methodology declaration with an exact generated version and no migration window. */
export function generatedMethodology(): MethodologyConfig {
  return { source: DEFAULT_METHODOLOGY_SOURCE, version: sampleGeneratedValue(arbitraryMethodologyVersion()).text };
}

/** A methodology declaration with an open migration window between two distinct exact versions. */
export function generatedMigratingMethodology(): MethodologyConfig {
  const [target, source] = sampleGeneratedValue(
    arbitraryMethodologyVersion().chain((first) =>
      arbitraryMethodologyVersion().filter((second) => second.text !== first.text).map((second) =>
        [first, second] as const
      )
    ),
  );
  return { source: DEFAULT_METHODOLOGY_SOURCE, version: target.text, migratingFrom: source.text };
}

/** A methodology declaration carrying no version. */
export function undeclaredMethodology(): MethodologyConfig {
  return { source: DEFAULT_METHODOLOGY_SOURCE };
}

/** The line a declared version derives to, for observations that name it. */
export function lineOf(methodology: MethodologyConfig): string {
  if (methodology.version === undefined) throw new Error("methodology declares no version");
  const line = methodologyLine(methodology.version);
  if (!line.ok) throw new Error(line.error);
  return line.value;
}

/** An observation of a declared line that ships a tree for every enabled coding agent, with no provider declaration. */
export function shippedObservation(methodology: MethodologyConfig): MethodologyContextObservation {
  const line = lineOf(methodology);
  return {
    line,
    shippedLines: [line],
    shippedCodingAgents: [...METHODOLOGY_CODING_AGENTS],
    enabledCodingAgents: [...METHODOLOGY_CODING_AGENTS],
    providerMatch: PROVIDER_MATCH.UNDECLARED,
    providerMismatch: undefined,
    errored: false,
  };
}

/** An observation of a declared line spx does not ship; `shippedLines` names what it does ship. */
export function unshippedObservation(
  methodology: MethodologyConfig,
  shippedLines: readonly string[],
): MethodologyContextObservation {
  return {
    line: lineOf(methodology),
    shippedLines,
    shippedCodingAgents: [],
    enabledCodingAgents: [...METHODOLOGY_CODING_AGENTS],
    providerMatch: undefined,
    providerMismatch: undefined,
    errored: false,
  };
}

/** An observation of a declared line that ships a tree for only the supplied subset of the enabled coding agents. */
export function partiallyShippedObservation(
  methodology: MethodologyConfig,
  shippedCodingAgents: readonly string[],
): MethodologyContextObservation {
  return { ...shippedObservation(methodology), shippedCodingAgents };
}

/** An observation whose provider-declaration check failed with the supplied diagnostic. */
export function mismatchedObservation(
  methodology: MethodologyConfig,
  diagnostic: string,
): MethodologyContextObservation {
  return { ...shippedObservation(methodology), providerMatch: undefined, providerMismatch: diagnostic };
}

/** An observation carrying no derived line, parameterized by probe failure. */
export function unresolvedMethodology(errored: boolean): MethodologyContextObservation {
  return {
    line: undefined,
    shippedLines: [],
    shippedCodingAgents: [],
    enabledCodingAgents: [...METHODOLOGY_CODING_AGENTS],
    providerMatch: undefined,
    providerMismatch: undefined,
    errored,
  };
}

/**
 * Probes the declared methodology over an in-memory tree root from an in-memory product whose
 * harness-environment config enables exactly the supplied agents; the probe resolves the enabled
 * set from that config itself, with no resolver injected.
 */
export async function probeShippedTreeForProduct(
  methodology: MethodologyConfig,
  treeRoot: string,
  enabledAgents: readonly Agent[],
  fs: MethodologyTreeFileSystem,
): Promise<MethodologyContextObservation> {
  const { productDir, configFiles } = await createInMemoryProductConfig({
    [HARNESS_ENVIRONMENT_SECTION]: {
      [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS]: Object.fromEntries(
        Object.values(AGENT).map((agent) => [agent, {
          [HARNESS_ENVIRONMENT_CONFIG_FIELDS.ENABLED]: enabledAgents.includes(agent),
        }]),
      ),
    },
  });
  return createMethodologyContextProbe({ treeRoot, productDir, fs, configFiles }).probe(methodology);
}

/** Probes the declared methodology over a tree root with the supplied enabled coding agents; no product config is read. */
export function probeShippedTree(
  methodology: MethodologyConfig,
  treeRoot: string | undefined,
  fs?: MethodologyTreeFileSystem,
  enabledCodingAgents: readonly string[] = METHODOLOGY_CODING_AGENTS,
): Promise<MethodologyContextObservation> {
  return createMethodologyContextProbe({
    treeRoot,
    productDir: treeRoot ?? "",
    ...(fs === undefined ? {} : { fs }),
    resolveEnabledCodingAgents: () => Promise.resolve(enabledCodingAgents),
  }).probe(methodology);
}

/**
 * Exports coding-agent home environment variables for the callback so any probe that read
 * coding-agent homes instead of the injected tree root would observe a non-empty home path.
 */
export async function withAgentHomesCarryingVersion(
  _methodology: MethodologyConfig,
  callback: () => Promise<void>,
): Promise<void> {
  const previous = new Map(Object.values(AGENT_HOME_ENV).map((key) => [key, process.env[key]]));
  process.env[AGENT_HOME_ENV.CODEX] = IN_MEMORY_CODEX_HOME;
  process.env[AGENT_HOME_ENV.CLAUDE] = IN_MEMORY_CLAUDE_HOME;
  try {
    await callback();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function registryFor(observation: MethodologyContextObservation): CheckRegistry {
  return {
    [CHECK_NAME.METHODOLOGY_CONTEXT]: methodologyContextRunner({
      probe: () => Promise.resolve(observation),
    }),
  };
}

function methodologySection(methodology: MethodologyConfig): Record<string, string> {
  return {
    [METHODOLOGY_CONFIG_FIELDS.SOURCE]: methodology.source,
    ...(methodology.version === undefined ? {} : { [METHODOLOGY_CONFIG_FIELDS.VERSION]: methodology.version }),
    ...(methodology.migratingFrom === undefined
      ? {}
      : { [METHODOLOGY_CONFIG_FIELDS.MIGRATING_FROM]: methodology.migratingFrom }),
  };
}

/**
 * Runs `spx diagnose --format json` over an in-memory product directory carrying the supplied
 * methodology config and injected observation, returning the parsed report.
 */
export async function runMethodologyDiagnoseJson(
  methodology: MethodologyConfig,
  observation: MethodologyContextObservation,
): Promise<Record<string, unknown>> {
  const { productDir, configFiles } = await createInMemoryProductConfig({
    [METHODOLOGY_SECTION]: methodologySection(methodology),
  });
  const result = await diagnoseCommand({
    productDir,
    format: DIAGNOSE_FORMAT.JSON,
    color: false,
    registry: registryFor(observation),
    fs: { readFile: () => Promise.resolve("") },
    configFiles,
  });
  if (!result.ok) throw new Error(result.error);
  return JSON.parse(result.value.output) as Record<string, unknown>;
}

/** Runs `spx diagnose` in text format over the supplied methodology config and observation. */
export async function runMethodologyDiagnoseText(
  methodology: MethodologyConfig,
  observation: MethodologyContextObservation,
): Promise<string> {
  const { productDir, configFiles } = await createInMemoryProductConfig({
    [METHODOLOGY_SECTION]: methodologySection(methodology),
  });
  const result = await diagnoseCommand({
    productDir,
    format: DIAGNOSE_FORMAT.TEXT,
    color: false,
    registry: registryFor(observation),
    fs: { readFile: () => Promise.resolve("") },
    configFiles,
  });
  if (!result.ok) throw new Error(result.error);
  return result.value.output;
}

/** Runs a manifest-driven diagnose selecting methodology-context without methodology facts, returning the error. */
export async function runMethodologyManifestWithoutFacts(): Promise<string> {
  const { productDir, configFiles } = await createInMemoryProductConfig({});
  const result = await diagnoseCommand({
    productDir,
    manifestPath: "diagnose.json",
    format: DIAGNOSE_FORMAT.TEXT,
    color: false,
    registry: registryFor(unresolvedMethodology(false)),
    fs: {
      readFile: () => Promise.resolve(JSON.stringify({ checks: [CHECK_NAME.METHODOLOGY_CONTEXT] })),
    },
    configFiles,
  });
  if (result.ok) throw new Error("diagnose command produced no error");
  return result.error;
}

/** Runs a manifest-driven diagnose carrying methodology facts, returning the parsed report. */
export async function runMethodologyManifestJson(
  methodology: MethodologyConfig,
  observation: MethodologyContextObservation,
): Promise<Record<string, unknown>> {
  const { productDir, configFiles } = await createInMemoryProductConfig({});
  const result = await diagnoseCommand({
    productDir,
    manifestPath: "diagnose.json",
    format: DIAGNOSE_FORMAT.JSON,
    color: false,
    registry: registryFor(observation),
    fs: {
      readFile: () =>
        Promise.resolve(JSON.stringify({
          checks: [CHECK_NAME.METHODOLOGY_CONTEXT],
          [METHODOLOGY_SECTION]: methodologySection(methodology),
        })),
    },
    configFiles,
  });
  if (!result.ok) throw new Error(result.error);
  return JSON.parse(result.value.output) as Record<string, unknown>;
}

/** Runs diagnose against a product whose config still carries the legacy harness methodology section. */
export async function runDiagnoseWithLegacyMethodologySection(): Promise<string> {
  const { productDir, configFiles } = await createInMemoryProductConfig({
    [HARNESS_ENVIRONMENT_SECTION]: {
      [METHODOLOGY_SECTION]: methodologySection(generatedMethodology()),
    },
  });
  const result = await diagnoseCommand({
    productDir,
    format: DIAGNOSE_FORMAT.TEXT,
    color: false,
    registry: registryFor(unresolvedMethodology(false)),
    fs: { readFile: () => Promise.resolve("") },
    configFiles,
  });
  if (result.ok) throw new Error("diagnose command produced no error");
  return result.error;
}

/** Runs diagnose against a product carrying top-level methodology config plus an unrelated legacy-section defect. */
export async function runDiagnoseWithUnrelatedLegacyDefect(
  methodology: MethodologyConfig,
  observation: MethodologyContextObservation,
): Promise<Record<string, unknown>> {
  const { productDir, configFiles } = await createInMemoryProductConfig({
    [METHODOLOGY_SECTION]: methodologySection(methodology),
    [HARNESS_ENVIRONMENT_SECTION]: {
      unrelated: methodologySection(generatedMethodology()),
    },
  });
  const result = await diagnoseCommand({
    productDir,
    format: DIAGNOSE_FORMAT.JSON,
    color: false,
    registry: registryFor(observation),
    fs: { readFile: () => Promise.resolve("") },
    configFiles,
  });
  if (!result.ok) throw new Error(result.error);
  return JSON.parse(result.value.output) as Record<string, unknown>;
}

/** A check name this build does not provide, for the unavailable-check rejection fixture. */
export function unavailableCheckName(): string {
  return sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
}

/** Runs diagnose whose config selects an unavailable check alongside a legacy methodology section. */
export async function runDiagnoseWithUnavailableCheck(unavailableCheck: string): Promise<string> {
  const { productDir, configFiles } = await createInMemoryProductConfig({
    [DIAGNOSE_SECTION]: {
      [DIAGNOSE_CONFIG_FIELDS.CHECKS]: [CHECK_NAME.METHODOLOGY_CONTEXT, unavailableCheck],
    },
    [HARNESS_ENVIRONMENT_SECTION]: {
      [METHODOLOGY_SECTION]: methodologySection(generatedMethodology()),
    },
  });
  const result = await diagnoseCommand({
    productDir,
    format: DIAGNOSE_FORMAT.TEXT,
    color: false,
    registry: registryFor(unresolvedMethodology(false)),
    fs: { readFile: () => Promise.resolve("") },
    configFiles,
  });
  if (result.ok) throw new Error("diagnose command produced no error");
  return result.error;
}

/**
 * Runs the methodology-context check with no methodology fact resolved, through a probe that
 * throws if it is ever reached, and returns the folded report.
 */
export async function runMethodologyRunnerWithoutFacts(): Promise<DiagnoseReport> {
  const result = await runDiagnose({
    checks: [CHECK_NAME.METHODOLOGY_CONTEXT],
  }, {
    [CHECK_NAME.METHODOLOGY_CONTEXT]: methodologyContextRunner({
      probe: () => {
        throw new Error("missing methodology facts must not call the methodology probe");
      },
    }),
  });
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

/** Reads the first check record out of a rendered or folded diagnose report. */
export function firstCheck(report: DiagnoseReport | Record<string, unknown>): Record<string, unknown> {
  const checks = report.checks;
  if (!Array.isArray(checks)) throw new Error("diagnose report checks are not an array");
  const [check] = checks;
  if (typeof check !== "object" || check === null) throw new Error("diagnose report has no first check");
  return check as Record<string, unknown>;
}
