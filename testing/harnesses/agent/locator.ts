import { resolve, sep } from "node:path";

import { agentHomeDirsFromHomeDir } from "@/domains/agent/home";
import { AGENT_SESSION_KIND, AGENT_SESSION_STORE } from "@/domains/agent/protocol";
import {
  agentSearchQueryFromOptions,
  type AgentSearchQueryOptions,
  type AgentSearchResult,
  createRipgrepTranscriptLocator,
  searchAgentSessions,
  type TranscriptLocator,
} from "@/domains/agent/search";
import { createRipgrepRunner, type RipgrepRunner, type RipgrepRunResult } from "@/lib/ripgrep/runner";
import type {
  GeneratedInvalidNeedleCase,
  GeneratedRipgrepProcessOutcomeCase,
  GeneratedRipgrepRunCase,
} from "@testing/generators/agent/locator";
import type { GeneratedMovingSessionScenario } from "@testing/generators/agent/search";

import { MemoryAgentSessionFileSystem, writeClaudeMultiRecordTranscriptFile } from "./resume";

export interface TranscriptLocatorCall {
  readonly roots: readonly string[];
  readonly needle: string;
}

/**
 * The in-memory locator: names the store's transcripts whose text contains the needle, by the
 * same contract the production locator declares, and records every call so evidence can bound
 * the search's reads to the paths this locator named.
 */
export class MemoryTranscriptLocator implements TranscriptLocator {
  private readonly callList: TranscriptLocatorCall[] = [];
  private readonly namedPathSet = new Set<string>();

  constructor(private readonly fs: MemoryAgentSessionFileSystem) {}

  async locate(roots: readonly string[], needle: string): Promise<readonly string[]> {
    this.callList.push({ roots: [...roots], needle });
    const resolvedRoots = roots.map((root) => resolve(root));
    const named = this.fs
      .entries()
      .filter(([path]) => path.endsWith(AGENT_SESSION_STORE.JSONL_EXTENSION))
      .filter(([path]) => resolvedRoots.some((root) => path === root || path.startsWith(`${root}${sep}`)))
      .filter(([, content]) => content.includes(needle))
      .map(([path]) => path);
    for (const path of named) {
      this.namedPathSet.add(path);
    }
    return named;
  }

  calls(): readonly TranscriptLocatorCall[] {
    return [...this.callList];
  }

  needles(): readonly string[] {
    return this.callList.map((call) => call.needle);
  }

  namedPaths(): readonly string[] {
    return [...this.namedPathSet];
  }
}

/** A runner whose executable cannot be started: the failure-simulation exception at the process boundary. */
export function unstartableTranscriptLocatorRunner(): RipgrepRunner {
  return async () => ({ exitCode: null, stdout: new Uint8Array(), stderr: "" });
}

export interface LocatorSearchObservation {
  readonly results: readonly AgentSearchResult[];
  readonly error: unknown;
  readonly fs: MemoryAgentSessionFileSystem;
}

function movingSessionStore(scenario: GeneratedMovingSessionScenario): MemoryAgentSessionFileSystem {
  const fs = new MemoryAgentSessionFileSystem();
  writeClaudeMultiRecordTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.sessionId,
    records: scenario.records,
    modifiedAtMs: scenario.nowMs,
    marker: scenario.contentNeedle,
  });
  writeClaudeMultiRecordTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.decoySessionId,
    records: scenario.decoyRecords,
    modifiedAtMs: scenario.nowMs,
  });
  return fs;
}

async function observeSearch(
  scenario: GeneratedMovingSessionScenario,
  fs: MemoryAgentSessionFileSystem,
  locator: TranscriptLocator,
  query: AgentSearchQueryOptions,
): Promise<LocatorSearchObservation> {
  try {
    const results = await searchAgentSessions({
      agentHomeDirs: agentHomeDirsFromHomeDir(scenario.homeDir),
      nowMs: scenario.nowMs,
      productScopeRoot: scenario.productScopeRoot,
      branchAssociatedWorktreeRoots: [],
      fs,
      locator,
      query: agentSearchQueryFromOptions({ ...query, agent: AGENT_SESSION_KIND.CLAUDE_CODE }),
    });
    return { results, error: null, fs };
  } catch (error: unknown) {
    return { results: [], error, fs };
  }
}

/** The moving-session store searched through the production locator whose ripgrep cannot start. */
export async function searchWithUnavailableLocator(
  scenario: GeneratedMovingSessionScenario,
  query: AgentSearchQueryOptions,
): Promise<LocatorSearchObservation> {
  const fs = movingSessionStore(scenario);
  return observeSearch(scenario, fs, createRipgrepTranscriptLocator(unstartableTranscriptLocatorRunner()), query);
}

export interface RejectedNeedleObservation extends LocatorSearchObservation {
  readonly locator: MemoryTranscriptLocator;
}

/** The moving-session store searched with a selector value the locator can never search for. */
export async function searchWithRejectedNeedle(
  scenario: GeneratedMovingSessionScenario,
  invalidCase: GeneratedInvalidNeedleCase,
): Promise<RejectedNeedleObservation> {
  const fs = movingSessionStore(scenario);
  const locator = new MemoryTranscriptLocator(fs);
  return { ...(await observeSearch(scenario, fs, locator, invalidCase.query)), locator };
}

export interface LocatorRunObservation {
  readonly runCase: GeneratedRipgrepRunCase;
  /** The paths the locator named, or null when the locate call threw. */
  readonly paths: readonly string[] | null;
  readonly error: unknown;
}

/**
 * Drives each run case through the production locator over a runner reporting that run — the
 * contract probe at the process boundary — so the locate call's own outcome is observed.
 */
export async function observeLocatorRuns(
  cases: readonly GeneratedRipgrepRunCase[],
): Promise<readonly LocatorRunObservation[]> {
  const observations: LocatorRunObservation[] = [];
  for (const runCase of cases) {
    const locator = createRipgrepTranscriptLocator(async () => runCase.result);
    try {
      observations.push({ runCase, paths: await locator.locate([runCase.root], runCase.needle), error: null });
    } catch (error: unknown) {
      observations.push({ runCase, paths: null, error });
    }
  }
  return observations;
}

export interface RunnerOutcomeObservation {
  readonly outcomeCase: GeneratedRipgrepProcessOutcomeCase;
  readonly result: RipgrepRunResult;
}

/**
 * Drives each process outcome through the ripgrep runner with the process dependency replaced
 * by a contract probe returning that outcome, so the runner's own mapping is observed.
 */
export async function observeRunnerOutcomes(
  cases: readonly GeneratedRipgrepProcessOutcomeCase[],
): Promise<readonly RunnerOutcomeObservation[]> {
  const observations: RunnerOutcomeObservation[] = [];
  for (const outcomeCase of cases) {
    const runner = createRipgrepRunner({ runRipgrep: async () => outcomeCase.outcome });
    observations.push({ outcomeCase, result: await runner([]) });
  }
  return observations;
}
