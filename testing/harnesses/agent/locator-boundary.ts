/**
 * Real-boundary Level 2 harness for agent resume and search: runs real filesystem
 * transcript stores, real git repositories, and real ripgrep searches alongside
 * their in-memory counterparts so Level 2 evidence verifies agreement.
 *
 * @module testing/harnesses/agent/locator-boundary
 */

import { mkdir, realpath, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { defaultAgentResumeCommandDeps, listAgentResumeSessions } from "@/commands/agent/resume";
import { defaultAgentSearchCommandDeps, jsonAgentSearchSessions } from "@/commands/agent/search";
import { agentHomeDirsFromHomeDir } from "@/domains/agent/home";
import { AGENT_SESSION_STORE } from "@/domains/agent/protocol";
import { agentSessionJsonlName, claudeProjectDirName, worktreeResumeScope } from "@/domains/agent/resume";
import {
  agentSearchQueryFromOptions,
  type AgentSearchResult,
  createRipgrepTranscriptLocator,
  TRANSCRIPT_LOCATOR_DIAGNOSTIC,
} from "@/domains/agent/search";
import { defaultRipgrepRunner, RIPGREP_COMMAND, type RipgrepRunner } from "@/lib/ripgrep/runner";
import type { GeneratedLocatorStoreCase } from "@testing/generators/agent/locator";
import { arbitraryAgentSessionId, sampleAgentResumeValue } from "@testing/generators/agent/resume";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { MemoryTranscriptLocator } from "@testing/harnesses/agent/locator";
import { piTranscript, piTranscriptPath } from "@testing/harnesses/agent/pi-resume";
import {
  agentResumeWorktreeRootResolver,
  claudeCodeTranscript,
  codexTranscript,
  codexTranscriptPath,
  MemoryAgentSessionFileSystem,
} from "@testing/harnesses/agent/resume";
import { withGitEnv } from "@testing/harnesses/with-git-env";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const LOCATOR_STORE_TEMP_PREFIX = "spx-agent-search-locator-";
const AGENT_BOUNDARY_TEMP_PREFIX = "spx-agent-boundary-";

export interface RipgrepLocatorStoreObservation {
  readonly named: readonly string[];
  readonly hitPath: string;
  readonly missPath: string;
}

/** Fails with the install diagnostic when the runner cannot start ripgrep, before any store is built. */
async function requireRipgrep(runner: RipgrepRunner): Promise<void> {
  const probe = await runner([RIPGREP_COMMAND.VERSION]);
  if (probe.exitCode === null) {
    throw new Error(`${TRANSCRIPT_LOCATOR_DIAGNOSTIC.UNAVAILABLE}; the locator scenario needs the binary on PATH`);
  }
}

/**
 * A two-file temporary store searched by the production ripgrep locator. The binary is
 * verified before the store is built, so a machine without ripgrep fails with the install
 * diagnostic rather than inside the locator call.
 */
export async function withRipgrepLocatorStore(
  storeCase: GeneratedLocatorStoreCase,
  callback: (observation: RipgrepLocatorStoreObservation) => void,
): Promise<void> {
  await requireRipgrep(defaultRipgrepRunner);
  await withTempDir(LOCATOR_STORE_TEMP_PREFIX, async (dir) => {
    const hitPath = join(dir, storeCase.hitFileName);
    const missPath = join(dir, storeCase.missFileName);
    await writeFile(hitPath, storeCase.hitContent, AGENT_SESSION_STORE.TEXT_ENCODING);
    await writeFile(missPath, storeCase.missContent, AGENT_SESSION_STORE.TEXT_ENCODING);
    const named = await createRipgrepTranscriptLocator(defaultRipgrepRunner).locate([dir], storeCase.needle);
    callback({ named: named.map((path) => resolve(path)), hitPath: resolve(hitPath), missPath: resolve(missPath) });
  });
}

async function writeRealFile(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, AGENT_SESSION_STORE.TEXT_ENCODING);
}

function claudeTranscriptPath(homeDir: string, cwd: string, sessionId: string): string {
  return join(
    agentHomeDirsFromHomeDir(homeDir).claudeCode,
    claudeProjectDirName(cwd),
    agentSessionJsonlName(sessionId),
  );
}

export interface ResumeRealBoundaryObservation {
  readonly inMemoryOutput: string;
  readonly realOutput: string;
  readonly insideSessionIds: readonly [string, string, string];
  readonly outsideSessionIds: readonly [string, string, string];
}

/**
 * Runs `spx agent resume --list` over one Codex, one Claude Code, and one Pi transcript recorded
 * inside a worktree and one of each outside it, once in memory with scripted git answers and once
 * in temporary agent homes beside a temporary git worktree, from a subdirectory of each.
 */
export async function observeResumeRealBoundary(): Promise<ResumeRealBoundaryObservation> {
  const nowMs = Date.now();
  const timestamp = new Date(nowMs).toISOString();
  const insideCodex = sampleAgentResumeValue(arbitraryAgentSessionId(), 701);
  const insideClaude = sampleAgentResumeValue(arbitraryAgentSessionId(), 702);
  const insidePi = sampleAgentResumeValue(arbitraryAgentSessionId(), 703);
  const outsideCodex = sampleAgentResumeValue(arbitraryAgentSessionId(), 704);
  const outsideClaude = sampleAgentResumeValue(arbitraryAgentSessionId(), 705);
  const outsidePi = sampleAgentResumeValue(arbitraryAgentSessionId(), 706);

  const inMemoryHome = "/in-memory-agent-resume-home";
  const inMemoryWorktree = "/in-memory-agent-resume-worktree";
  const inMemorySubdir = join(inMemoryWorktree, "nested", "subdir");
  const inMemoryOutside = "/in-memory-agent-resume-outside";
  const memFs = new MemoryAgentSessionFileSystem();
  memFs.writeFile(
    codexTranscriptPath(inMemoryHome, agentSessionJsonlName(insideCodex)),
    codexTranscript({ sessionId: insideCodex, cwd: inMemorySubdir, timestamp }),
    nowMs,
  );
  memFs.writeFile(
    claudeTranscriptPath(inMemoryHome, inMemorySubdir, insideClaude),
    claudeCodeTranscript({ sessionId: insideClaude, cwd: inMemorySubdir, timestamp }),
    nowMs - 1000,
  );
  memFs.writeFile(
    piTranscriptPath(inMemoryHome, agentSessionJsonlName(insidePi)),
    piTranscript({ sessionId: insidePi, cwd: inMemorySubdir, timestamp }),
    nowMs - 2000,
  );
  memFs.writeFile(
    codexTranscriptPath(inMemoryHome, agentSessionJsonlName(outsideCodex)),
    codexTranscript({ sessionId: outsideCodex, cwd: inMemoryOutside, timestamp }),
    nowMs,
  );
  memFs.writeFile(
    claudeTranscriptPath(inMemoryHome, inMemoryOutside, outsideClaude),
    claudeCodeTranscript({ sessionId: outsideClaude, cwd: inMemoryOutside, timestamp }),
    nowMs,
  );
  memFs.writeFile(
    piTranscriptPath(inMemoryHome, agentSessionJsonlName(outsidePi)),
    piTranscript({ sessionId: outsidePi, cwd: inMemoryOutside, timestamp }),
    nowMs,
  );

  const inMemoryOutput = await listAgentResumeSessions({
    cwd: inMemorySubdir,
    fallbackWorktreeRoot: inMemoryWorktree,
    scope: worktreeResumeScope(),
    deps: {
      ...defaultAgentResumeCommandDeps,
      fs: memFs,
      agentHomeDirs: () => agentHomeDirsFromHomeDir(inMemoryHome),
      nowMs: () => nowMs,
      resolveWorktreeRoot: agentResumeWorktreeRootResolver(inMemoryWorktree),
    },
  });

  let realOutput = "";
  await withTempDir(AGENT_BOUNDARY_TEMP_PREFIX, async (tempBase) => {
    const realHome = join(await realpath(tempBase), "home");
    const outsideDir = join(await realpath(tempBase), "outside");
    await mkdir(realHome, { recursive: true });
    await mkdir(outsideDir, { recursive: true });

    await withGitEnv(async ({ path: repoDir }) => {
      const worktreeRoot = await realpath(repoDir);
      const subdir = join(worktreeRoot, "nested", "subdir");
      await mkdir(subdir, { recursive: true });

      await writeRealFile(
        codexTranscriptPath(realHome, agentSessionJsonlName(insideCodex)),
        codexTranscript({ sessionId: insideCodex, cwd: subdir, timestamp }),
      );
      await writeRealFile(
        claudeTranscriptPath(realHome, subdir, insideClaude),
        claudeCodeTranscript({ sessionId: insideClaude, cwd: subdir, timestamp }),
      );
      await writeRealFile(
        piTranscriptPath(realHome, agentSessionJsonlName(insidePi)),
        piTranscript({ sessionId: insidePi, cwd: subdir, timestamp }),
      );
      await writeRealFile(
        codexTranscriptPath(realHome, agentSessionJsonlName(outsideCodex)),
        codexTranscript({ sessionId: outsideCodex, cwd: outsideDir, timestamp }),
      );
      await writeRealFile(
        claudeTranscriptPath(realHome, outsideDir, outsideClaude),
        claudeCodeTranscript({ sessionId: outsideClaude, cwd: outsideDir, timestamp }),
      );
      await writeRealFile(
        piTranscriptPath(realHome, agentSessionJsonlName(outsidePi)),
        piTranscript({ sessionId: outsidePi, cwd: outsideDir, timestamp }),
      );

      realOutput = await listAgentResumeSessions({
        cwd: subdir,
        fallbackWorktreeRoot: worktreeRoot,
        scope: worktreeResumeScope(),
        deps: {
          ...defaultAgentResumeCommandDeps,
          agentHomeDirs: () => agentHomeDirsFromHomeDir(realHome),
          nowMs: () => nowMs,
        },
      });
    });
  });

  return {
    inMemoryOutput,
    realOutput,
    insideSessionIds: [insideCodex, insideClaude, insidePi],
    outsideSessionIds: [outsideCodex, outsideClaude, outsidePi],
  };
}

export interface SearchRealBoundaryObservation {
  readonly inMemoryResults: readonly AgentSearchResult[];
  readonly realResults: readonly AgentSearchResult[];
  readonly insideSessionId: string;
  readonly outsideSessionId: string;
}

/**
 * Runs `spx agent search --contains <literal> --json` over two transcripts carrying one literal
 * (one inside the product, one outside), once in memory with scripted locator and git answers and
 * once in temporary agent homes searched by real ripgrep beside a temporary git repository.
 */
export async function observeSearchRealBoundary(): Promise<SearchRealBoundaryObservation> {
  await requireRipgrep(defaultRipgrepRunner);
  const nowMs = Date.now();
  const timestamp = new Date(nowMs).toISOString();
  const literal = sampleGeneratedValue(arbitraryDomainLiteral());
  const insideSessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), 711);
  const outsideSessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), 712);

  const inMemoryHome = "/in-memory-agent-search-home";
  const inMemoryProduct = "/in-memory-agent-search-product";
  const inMemoryOutside = "/in-memory-agent-search-outside";
  const memFs = new MemoryAgentSessionFileSystem();
  const withMarker = (transcript: string): string =>
    `${transcript}\n${JSON.stringify({ type: "event_msg", payload: { message: literal } })}\n`;
  memFs.writeFile(
    codexTranscriptPath(inMemoryHome, agentSessionJsonlName(insideSessionId)),
    withMarker(codexTranscript({ sessionId: insideSessionId, cwd: inMemoryProduct, timestamp })),
    nowMs,
  );
  memFs.writeFile(
    codexTranscriptPath(inMemoryHome, agentSessionJsonlName(outsideSessionId)),
    withMarker(codexTranscript({ sessionId: outsideSessionId, cwd: inMemoryOutside, timestamp })),
    nowMs,
  );

  const inMemoryJson = await jsonAgentSearchSessions({
    cwd: inMemoryProduct,
    fallbackProductScopeRoot: inMemoryProduct,
    query: agentSearchQueryFromOptions({ contains: literal }),
    deps: {
      ...defaultAgentSearchCommandDeps,
      fs: memFs,
      locator: new MemoryTranscriptLocator(memFs),
      agentHomeDirs: () => agentHomeDirsFromHomeDir(inMemoryHome),
      nowMs: () => nowMs,
      resolveProductScopeRoot: async () => ({ productScopeRoot: inMemoryProduct, worktreeRoot: inMemoryProduct }),
      resolveBranchAssociatedWorktreeRoots: async () => [],
    },
  });

  let realJson = "[]";
  await withTempDir(AGENT_BOUNDARY_TEMP_PREFIX, async (tempBase) => {
    const realHome = join(await realpath(tempBase), "home");
    const outsideDir = join(await realpath(tempBase), "outside");
    await mkdir(realHome, { recursive: true });
    await mkdir(outsideDir, { recursive: true });

    await withGitEnv(async ({ path: repoDir }) => {
      const productRoot = await realpath(repoDir);
      await writeRealFile(
        codexTranscriptPath(realHome, agentSessionJsonlName(insideSessionId)),
        withMarker(codexTranscript({ sessionId: insideSessionId, cwd: productRoot, timestamp })),
      );
      await writeRealFile(
        codexTranscriptPath(realHome, agentSessionJsonlName(outsideSessionId)),
        withMarker(codexTranscript({ sessionId: outsideSessionId, cwd: outsideDir, timestamp })),
      );

      realJson = await jsonAgentSearchSessions({
        cwd: productRoot,
        fallbackProductScopeRoot: productRoot,
        query: agentSearchQueryFromOptions({ contains: literal }),
        deps: {
          ...defaultAgentSearchCommandDeps,
          agentHomeDirs: () => agentHomeDirsFromHomeDir(realHome),
          nowMs: () => nowMs,
        },
      });
    });
  });

  return {
    inMemoryResults: JSON.parse(inMemoryJson) as AgentSearchResult[],
    realResults: JSON.parse(realJson) as AgentSearchResult[],
    insideSessionId,
    outsideSessionId,
  };
}
