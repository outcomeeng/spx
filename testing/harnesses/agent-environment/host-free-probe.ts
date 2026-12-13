/**
 * Subprocess probe executed inside an isolated host-free OS environment to verify core
 * harness-environment config resolution and agent-registry contracts without host multiplexer
 * binaries on `PATH` or host multiplexer environment variables set.
 *
 * @module harnesses/agent-environment/host-free-probe
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { delimiter, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { resolveConfig } from "@/config/index";
import type { HarnessEnvironmentConfig } from "@/domains/agent-environment/config";
import {
  AGENT_IDENTITY_KIND,
  AGENT_REGISTRY,
  resolveAgentIdentity,
  selectMethodologyBundle,
} from "@/lib/agent-environment";
import { HARNESS_ENVIRONMENT_SECTION } from "@/lib/harness-environment-section";
import { loadAgentModuleExports } from "@testing/harnesses/agent-environment/agent-modules";
import {
  type AgentRegistryFinding,
  agentRegistryFindings,
  type DeclaredHarnessComplianceReport,
  evaluateDeclaredHarnessCompliance,
} from "@testing/harnesses/agent-environment/agent-registry";

export const HOST_FREE_PROBE_PATH = fileURLToPath(import.meta.url);

export const HOST_MULTIPLEXER_BINARIES: readonly string[] = [
  "tmux",
  "screen",
  "zellij",
  "orca",
  "byobu",
  "dtach",
  "abduco",
];

export const HOST_MULTIPLEXER_ENV_VARS: readonly string[] = [
  "TMUX",
  "TMUX_PANE",
  "STY",
  "WINDOW",
  "ZELLIJ",
  "ZELLIJ_SESSION_NAME",
  "ZELLIJ_PANE_ID",
  "ORCA_SESSION",
  "ORCA_WORKSPACE",
  "TERM_PROGRAM",
  "WEZTERM_PANE",
  "KITTY_WINDOW_ID",
];

const HOST_MULTIPLEXER_ENV_PREFIXES: readonly string[] = [
  "TMUX_",
  "ZELLIJ_",
  "ORCA_",
  "WEZTERM_",
  "KITTY_",
];

export interface HostFreeProbeInput {
  readonly defaultProductDir: string;
  readonly configuredProductDir: string;
  readonly sessionToken: string;
}

export interface HostFreeConfigResolutionObservation {
  readonly ok: boolean;
  readonly harnessEnvironment?: HarnessEnvironmentConfig;
  readonly error?: string;
}

export interface HostFreeAgentResolutionObservation {
  readonly agentId: string;
  readonly identifiedKind: string;
  readonly identifiedAgentId?: string;
  readonly identifiedSessionId?: string;
  readonly selectedMethodologyBundle?: string;
}

export interface HostFreeProbeResult {
  readonly pathEntries: readonly string[];
  readonly multiplexerBinariesOnPath: readonly string[];
  readonly envKeys: readonly string[];
  readonly multiplexerEnvVarsPresent: readonly string[];
  readonly defaultResolution: HostFreeConfigResolutionObservation;
  readonly configuredResolution: HostFreeConfigResolutionObservation;
  readonly loadedAgentModuleCount: number;
  readonly registryFindingCount: number;
  readonly registryFindings: readonly AgentRegistryFinding[];
  readonly declaredCompliance: DeclaredHarnessComplianceReport;
  readonly hostEnvIdentityKind: string;
  readonly agentResolutions: readonly HostFreeAgentResolutionObservation[];
}

function collectPathEntries(pathValue: string | undefined): string[] {
  if (pathValue === undefined || pathValue.length === 0) return [];
  const entries: string[] = [];
  for (const directory of pathValue.split(delimiter)) {
    if (directory.length === 0 || !existsSync(directory)) continue;
    for (const entry of readdirSync(directory)) {
      entries.push(entry);
    }
  }
  return entries;
}

function isHostMultiplexerEnvVar(key: string): boolean {
  return HOST_MULTIPLEXER_ENV_VARS.includes(key)
    || HOST_MULTIPLEXER_ENV_PREFIXES.some((prefix) => key.startsWith(prefix));
}

async function observeConfigResolution(productDir: string): Promise<HostFreeConfigResolutionObservation> {
  const result = await resolveConfig(productDir);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  return {
    ok: true,
    harnessEnvironment: result.value[HARNESS_ENVIRONMENT_SECTION] as HarnessEnvironmentConfig,
  };
}

/** Runs core harness-environment resolution and agent-registry checks inside the current process environment. */
export async function runHostFreeHarnessProbe(input: HostFreeProbeInput): Promise<HostFreeProbeResult> {
  const pathEntries = collectPathEntries(process.env.PATH);
  const multiplexerBinarySet = new Set(HOST_MULTIPLEXER_BINARIES);
  const multiplexerBinariesOnPath = pathEntries.filter((entry) => multiplexerBinarySet.has(entry));
  const envKeys = Object.keys(process.env);
  const multiplexerEnvVarsPresent = envKeys.filter((key) => isHostMultiplexerEnvVar(key));

  const [defaultResolution, configuredResolution, agentModules] = await Promise.all([
    observeConfigResolution(input.defaultProductDir),
    observeConfigResolution(input.configuredProductDir),
    loadAgentModuleExports(),
  ]);

  const registryFindings = agentRegistryFindings(AGENT_REGISTRY, agentModules);
  const declaredCompliance = evaluateDeclaredHarnessCompliance(AGENT_REGISTRY);
  const hostEnvIdentity = resolveAgentIdentity(process.env);

  const agentResolutions: HostFreeAgentResolutionObservation[] = AGENT_REGISTRY.map((agent) => {
    const agentEnv = { [agent.identityVariable]: input.sessionToken };
    const identity = resolveAgentIdentity(agentEnv);
    const selectedMethodologyBundle = selectMethodologyBundle(agentEnv);
    return {
      agentId: agent.id,
      identifiedKind: identity.kind,
      ...(identity.kind === AGENT_IDENTITY_KIND.IDENTIFIED
        ? { identifiedAgentId: identity.agent.id, identifiedSessionId: identity.sessionId }
        : {}),
      ...(selectedMethodologyBundle === undefined ? {} : { selectedMethodologyBundle }),
    };
  });

  return {
    pathEntries,
    multiplexerBinariesOnPath,
    envKeys,
    multiplexerEnvVarsPresent,
    defaultResolution,
    configuredResolution,
    loadedAgentModuleCount: agentModules.length,
    registryFindingCount: registryFindings.length,
    registryFindings,
    declaredCompliance,
    hostEnvIdentityKind: hostEnvIdentity.kind,
    agentResolutions,
  };
}

async function runCliEntrypoint(): Promise<void> {
  const inputPath = process.argv.at(2);
  if (inputPath === undefined) {
    throw new Error("host-free-probe requires an input JSON file path");
  }
  const input = JSON.parse(readFileSync(inputPath, "utf8")) as HostFreeProbeInput;
  const result = await runHostFreeHarnessProbe(input);
  process.stdout.write(JSON.stringify(result));
}

const invokedScriptPath = process.argv.at(1);
if (invokedScriptPath !== undefined && resolve(invokedScriptPath) === resolve(HOST_FREE_PROBE_PATH)) {
  await runCliEntrypoint();
}
