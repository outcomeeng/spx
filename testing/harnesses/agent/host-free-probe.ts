/**
 * Subprocess probe executed inside an isolated host-free OS environment to verify agent-domain
 * resume and search coordination with no host multiplexer binaries on `PATH` and no host
 * multiplexer environment variables set.
 *
 * @module harnesses/agent/host-free-probe
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { defaultAgentResumeCommandDeps, loadAgentResumeCandidates } from "@/commands/agent/resume";
import { defaultAgentSearchCommandDeps, loadAgentSearchResults } from "@/commands/agent/search";
import { AGENT_HOME_ENV, type AgentHomeDirs } from "@/domains/agent/home";
import { AGENT_SEARCH_SESSION_KINDS, AGENT_SESSION_STORE, compareAgentSessionText } from "@/domains/agent/protocol";
import { worktreeResumeScope } from "@/domains/agent/resume";
import { agentSearchQueryFromOptions, type TranscriptLocator } from "@/domains/agent/search";
import {
  HOST_MULTIPLEXER_BINARIES,
  HOST_MULTIPLEXER_ENV_VARS,
} from "@testing/harnesses/agent-environment/host-free-probe";
import {
  type AgentDomainComplianceReport,
  type AgentDomainDriverExerciseInput,
  evaluateAgentDomainHarnessCompliance,
} from "@testing/harnesses/agent/driver-compliance";

export const AGENT_HOST_FREE_PROBE_PATH = fileURLToPath(import.meta.url);

const HOST_MULTIPLEXER_ENV_PREFIXES: readonly string[] = [
  "TMUX_",
  "ZELLIJ_",
  "ORCA_",
  "WEZTERM_",
  "KITTY_",
];

export type AgentHostFreeProbeInput = AgentDomainDriverExerciseInput;

export interface AgentHostFreeProbeResult {
  readonly pathEntries: readonly string[];
  readonly multiplexerBinariesOnPath: readonly string[];
  readonly envKeys: readonly string[];
  readonly multiplexerEnvVarsPresent: readonly string[];
  readonly configuredResumeSessionIds: readonly string[];
  readonly defaultResumeSessionIds: readonly string[];
  readonly configuredDefaultSearchSessionIds: readonly string[];
  readonly configuredPickupSearchSessionIds: readonly string[];
  readonly configuredContainsSearchSessionIds: readonly string[];
  readonly configuredPerAgentSearchSessionIds: Readonly<Record<string, readonly string[]>>;
  readonly complianceSummary: {
    readonly declaredResumeKinds: readonly string[];
    readonly verifiedResumeKinds: readonly string[];
    readonly skippedResumeKinds: readonly string[];
    readonly declaredSearchKinds: readonly string[];
    readonly verifiedSearchKinds: readonly string[];
    readonly skippedSearchKinds: readonly string[];
    readonly findingCount: number;
  };
}

function inspectHostFreeProcessEnvironment(): {
  readonly pathEntries: readonly string[];
  readonly multiplexerBinariesOnPath: readonly string[];
  readonly envKeys: readonly string[];
  readonly multiplexerEnvVarsPresent: readonly string[];
} {
  const dirs = (process.env.PATH ?? "").split(delimiter).filter((dir) => dir.length > 0 && existsSync(dir));
  const pathEntries = dirs.flatMap((dir) => readdirSync(dir));
  const envKeys = Object.keys(process.env);
  return {
    pathEntries,
    multiplexerBinariesOnPath: pathEntries.filter((bin) => HOST_MULTIPLEXER_BINARIES.includes(bin)),
    envKeys,
    multiplexerEnvVarsPresent: envKeys.filter(
      (key) =>
        HOST_MULTIPLEXER_ENV_VARS.includes(key)
        || HOST_MULTIPLEXER_ENV_PREFIXES.some((prefix) => key.startsWith(prefix)),
    ),
  };
}

async function collectFilesRecursively(root: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const child = join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFilesRecursively(child)));
    } else if (entry.isFile() && entry.name.endsWith(AGENT_SESSION_STORE.JSONL_EXTENSION)) {
      files.push(child);
    }
  }
  return files;
}

const filesystemTranscriptLocator: TranscriptLocator = {
  async locate(roots, needle) {
    const matched: string[] = [];
    for (const root of roots) {
      for (const filePath of await collectFilesRecursively(root)) {
        const text = await readFile(filePath, AGENT_SESSION_STORE.TEXT_ENCODING).catch(() => "");
        if (text.includes(needle)) {
          matched.push(resolve(filePath));
        }
      }
    }
    return matched.sort(compareAgentSessionText);
  },
};

async function withConfiguredHomeEnv<T>(homes: AgentHomeDirs, callback: () => Promise<T>): Promise<T> {
  const vars: Readonly<Record<string, string>> = {
    [AGENT_HOME_ENV.CODEX]: homes.codex,
    [AGENT_HOME_ENV.CLAUDE]: homes.claudeCode,
    [AGENT_HOME_ENV.PI_AGENT]: homes.piAgent,
    [AGENT_HOME_ENV.PI_SESSIONS]: homes.piSessions,
  };
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(vars)) {
    previous.set(key, process.env[key]);
    process.env[key] = value;
  }
  try {
    return await callback();
  } finally {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/** Runs real on-disk agent resume and search coordination inside the current host-free process. */
export async function runAgentHostFreeProbe(input: AgentHostFreeProbeInput): Promise<AgentHostFreeProbeResult> {
  const { pathEntries, multiplexerBinariesOnPath, envKeys, multiplexerEnvVarsPresent } =
    inspectHostFreeProcessEnvironment();

  const configuredResumeCandidates = await withConfiguredHomeEnv(
    input.configuredHomeDirs,
    () =>
      loadAgentResumeCandidates({
        cwd: input.insideCwd,
        fallbackWorktreeRoot: input.worktreeRoot,
        scope: worktreeResumeScope(),
        deps: {
          ...defaultAgentResumeCommandDeps,
          nowMs: () => Date.now() + 1_000,
        },
      }),
  );

  const defaultResumeCandidates = await loadAgentResumeCandidates({
    cwd: input.insideCwd,
    fallbackWorktreeRoot: input.worktreeRoot,
    scope: worktreeResumeScope(),
    deps: {
      ...defaultAgentResumeCommandDeps,
      nowMs: () => Date.now() + 1_000,
    },
  });

  const configuredDefaultSearch = await withConfiguredHomeEnv(input.configuredHomeDirs, () =>
    loadAgentSearchResults({
      cwd: input.insideCwd,
      fallbackProductScopeRoot: input.worktreeRoot,
      query: agentSearchQueryFromOptions({}),
      deps: {
        ...defaultAgentSearchCommandDeps,
        nowMs: () => Date.now() + 1_000,
      },
    }));

  const configuredPickupSearch = await withConfiguredHomeEnv(input.configuredHomeDirs, () =>
    loadAgentSearchResults({
      cwd: input.insideCwd,
      fallbackProductScopeRoot: input.worktreeRoot,
      query: agentSearchQueryFromOptions({ pickupId: input.pickupId }),
      deps: {
        ...defaultAgentSearchCommandDeps,
        locator: filesystemTranscriptLocator,
        nowMs: () => Date.now() + 1_000,
      },
    }));

  const configuredContainsSearch = await withConfiguredHomeEnv(input.configuredHomeDirs, () =>
    loadAgentSearchResults({
      cwd: input.insideCwd,
      fallbackProductScopeRoot: input.worktreeRoot,
      query: agentSearchQueryFromOptions({ contains: input.contentNeedle }),
      deps: {
        ...defaultAgentSearchCommandDeps,
        locator: filesystemTranscriptLocator,
        nowMs: () => Date.now() + 1_000,
      },
    }));

  const configuredPerAgentSearchSessionIds: Record<string, readonly string[]> = {};
  for (const kind of AGENT_SEARCH_SESSION_KINDS) {
    const perAgent = await withConfiguredHomeEnv(input.configuredHomeDirs, () =>
      loadAgentSearchResults({
        cwd: input.insideCwd,
        fallbackProductScopeRoot: input.worktreeRoot,
        query: agentSearchQueryFromOptions({ agent: kind }),
        deps: {
          ...defaultAgentSearchCommandDeps,
          nowMs: () => Date.now() + 1_000,
        },
      }));
    configuredPerAgentSearchSessionIds[kind] = perAgent.map((result) => result.sessionId);
  }

  const compliance: AgentDomainComplianceReport = await evaluateAgentDomainHarnessCompliance(input);

  return {
    pathEntries,
    multiplexerBinariesOnPath,
    envKeys,
    multiplexerEnvVarsPresent,
    configuredResumeSessionIds: configuredResumeCandidates.map((candidate) => candidate.sessionId),
    defaultResumeSessionIds: defaultResumeCandidates.map((candidate) => candidate.sessionId),
    configuredDefaultSearchSessionIds: configuredDefaultSearch.map((result) => result.sessionId),
    configuredPickupSearchSessionIds: configuredPickupSearch.map((result) => result.sessionId),
    configuredContainsSearchSessionIds: configuredContainsSearch.map((result) => result.sessionId),
    configuredPerAgentSearchSessionIds,
    complianceSummary: {
      declaredResumeKinds: compliance.declaredResumeKinds,
      verifiedResumeKinds: compliance.verifiedResumeKinds,
      skippedResumeKinds: compliance.skippedResumeKinds,
      declaredSearchKinds: compliance.declaredSearchKinds,
      verifiedSearchKinds: compliance.verifiedSearchKinds,
      skippedSearchKinds: compliance.skippedSearchKinds,
      findingCount: compliance.findings.length,
    },
  };
}

const invokedScript = process.argv.at(1);
if (invokedScript !== undefined && resolve(invokedScript) === resolve(AGENT_HOST_FREE_PROBE_PATH)) {
  const inputFile = process.argv.at(2);
  if (inputFile === undefined) throw new Error("missing host-free probe input path");
  const payload = JSON.parse(readFileSync(inputFile, AGENT_SESSION_STORE.TEXT_ENCODING)) as AgentHostFreeProbeInput;
  process.stdout.write(JSON.stringify(await runAgentHostFreeProbe(payload)));
}
