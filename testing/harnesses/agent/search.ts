import { dirname, join, sep } from "node:path";

import {
  jsonAgentSearchSessions,
  loadAgentSearchResults,
  resolveAgentSearchBranchAssociatedWorktreeRoots,
  resolveAgentSearchProductScopeRoot,
} from "@/commands/agent/search";
import { DEFAULT_CONFIG } from "@/config/defaults";
import { agentHomeDirsFromHomeDir, piSessionStoreDir } from "@/domains/agent/home";
import {
  AGENT_RESUME_SCOPE,
  AGENT_SEARCH_DEFAULT_LIMIT,
  AGENT_SEARCH_MATCH_REASON,
  AGENT_SESSION_JSON_FIELDS,
  AGENT_SESSION_KIND,
  AGENT_SESSION_ROW_TYPE,
  AGENT_TRANSCRIPT_CODEX_OUTPUT,
  AGENT_TRANSCRIPT_CONTENT_TYPE,
  AGENT_TRANSCRIPT_PAYLOAD_TYPE,
  AGENT_TRANSCRIPT_TOOL_NAME,
  type AgentSearchMatchReason,
} from "@/domains/agent/protocol";
import {
  agentSessionJsonlName,
  claudeCodeSessionStoreDir,
  codexSessionStoreDir,
  discoverAgentResumeCandidates,
} from "@/domains/agent/resume";
import type { AgentResumeCandidate } from "@/domains/agent/resume";
import {
  type AgentSearchQuery,
  agentSearchQueryFromOptions,
  type AgentSearchQueryOptions,
  type AgentSearchResult,
  pickupIdSearchLiteral,
  searchAgentSessions,
  transcriptHasAcceptedBranchCommand,
} from "@/domains/agent/search";
import { resolveProductDir } from "@/domains/config/root";
import { AGENT_CLI, type AgentSinceDiagnostic, createAgentDomain } from "@/interfaces/cli/agent";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import {
  GIT_COMMON_DIR_ARGS,
  GIT_CORE_BARE_ARGS,
  GIT_CORE_BARE_TRUE,
  GIT_ROOT_COMMAND,
  GIT_SHOW_TOPLEVEL_ARGS,
  GIT_URL_SUFFIX,
  GIT_WORKTREE_LIST_PORCELAIN_ARGS,
  GIT_WORKTREE_PORCELAIN_BARE_LINE,
  GIT_WORKTREE_PORCELAIN_BRANCH_PREFIX,
  GIT_WORKTREE_PORCELAIN_PRUNABLE_LINE,
  GIT_WORKTREE_PORCELAIN_ROOT_PREFIX,
  type GitDependencies,
} from "@/lib/git/root";
import { sanitizeCliArgument } from "@/lib/sanitize-cli-argument";
import { STATE_STORE_SCOPE_PATH } from "@/lib/state-store";
import {
  arbitraryAgentBranch,
  arbitraryAgentResumeNowMs,
  arbitraryAgentResumeRecentOffsetMs,
  arbitraryAgentResumeSinceDuration,
  arbitraryAgentSessionCwd,
  arbitraryAgentSessionId,
  arbitraryAgentWorktreeRoot,
  arbitraryPartialNumericAgentSearchLimit,
  arbitraryRejectedAgentResumeSinceCases,
  arbitraryUnsafeAgentSearchLimit,
  sampleAgentResumeValue,
} from "@testing/generators/agent/resume";
import {
  AGENT_SEARCH_TRANSCRIPT_COMMAND_SAMPLE,
  type AgentSearchBranchCommandEvidenceCase,
  agentSearchBranchCommandEvidenceCases,
  agentSearchSwitchCommand,
  agentSearchSwitchCreateCommand,
  agentSearchWorktreeResetAddCommand,
  type GeneratedBetweenReachWindowsScenario,
  type GeneratedCodexBranchEvidenceScenario,
  type GeneratedMovingSessionScenario,
  type GeneratedSessionIdentityScenario,
  type GeneratedSinceWindowScenario,
} from "@testing/generators/agent/search";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import {
  arbitraryBarePoolLayoutCase,
  sampleMainCheckoutTestValue,
} from "@testing/generators/main-checkout/main-checkout";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

import { MemoryTranscriptLocator } from "./locator";
import { piTranscript, piTranscriptPath } from "./pi-resume";

import {
  agentResumeWorktreeRootResolver,
  type ClaudeTranscriptRecords,
  codexTranscript,
  ImmediateExit,
  MemoryAgentSessionFileSystem,
  writeClaudeMultiRecordTranscriptFile,
  writeClaudeProjectTranscriptFile,
  writeClaudeSubagentTranscriptFile,
  writeCodexSubagentTranscriptFile,
  writeCodexTranscriptFile,
} from "./resume";

interface SearchFixture {
  readonly fs: MemoryAgentSessionFileSystem;
  readonly homeDir: string;
  readonly productScopeRoot: string;
  readonly nowMs: number;
  readonly timestamp: string;
}

const SEARCH_SAMPLE = {
  PRODUCT_WIDE_HOME_DIR: 300,
  PRODUCT_WIDE_FOREIGN_ROOT: 301,
  PRODUCT_WIDE_INVOCATION_CWD: 302,
  PRODUCT_WIDE_SIBLING_CWD: 303,
  PRODUCT_WIDE_FOREIGN_CWD: 304,
  PRODUCT_WIDE_NOW_MS: 305,
  PRODUCT_WIDE_PICKUP_ID: 306,
  PRODUCT_WIDE_INVOCATION_SESSION_ID: 307,
  PRODUCT_WIDE_SIBLING_SESSION_ID: 308,
  PRODUCT_WIDE_RELOCATED_SESSION_ID: 391,
  PRODUCT_WIDE_RELOCATED_OPENING_CWD: 392,
  PRODUCT_WIDE_RELOCATED_CWD: 393,
  PRODUCT_WIDE_FOREIGN_SESSION_ID: 309,
  POOL_BRANCH_HOME_DIR: 310,
  POOL_BRANCH_NOW_MS: 311,
  POOL_BRANCH_SESSION_ID: 312,
  POOL_BRANCH_CWD: 313,
  PRODUCT_SCOPE_ROOT: 1,
  FOREIGN_PRODUCT_ROOT: 2,
  CODEX_CWD: 3,
  CLAUDE_CWD: 4,
  FOREIGN_CWD: 5,
  PICKUP_ID: 6,
  CODEX_SESSION_ID: 7,
  CLAUDE_SESSION_ID: 8,
  FOREIGN_SESSION_ID: 9,
  SUBAGENT_SESSION_ID: 10,
  JSON_HOME_DIR: 20,
  JSON_PRODUCT_SCOPE_ROOT: 21,
  JSON_CWD: 22,
  JSON_NOW_MS: 23,
  JSON_PICKUP_ID: 24,
  JSON_SESSION_ID: 25,
  FALLBACK_HOME_DIR: 30,
  FALLBACK_SCOPE_ROOT: 31,
  FALLBACK_FOREIGN_ROOT: 32,
  FALLBACK_CWD: 33,
  FALLBACK_FOREIGN_CWD: 34,
  FALLBACK_NOW_MS: 35,
  FALLBACK_PICKUP_ID: 36,
  FALLBACK_SESSION_ID: 37,
  FALLBACK_FOREIGN_SESSION_ID: 38,
  MAPPING_SINCE: 37,
  SINCE_CLI_HOME_DIR: 34,
  SINCE_CLI_PRODUCT_ROOT: 35,
  SINCE_CLI_NOW_MS: 36,
  REJECTED_SINCE_CWD: 38,
  REJECTED_SINCE_DURATIONS: 39,
  LIMIT_CWD: 40,
  UNSAFE_LIMIT: 41,
  PARTIAL_LIMIT_CWD: 42,
  PARTIAL_LIMIT: 43,
  MAPPING_LIMIT_FIXTURE: 44,
  MAPPING_ALL_FIXTURE: 47,
  COMPLIANCE_HOME_DIR: 70,
  COMPLIANCE_PRODUCT_SCOPE_ROOT: 71,
  COMPLIANCE_FOREIGN_ROOT: 72,
  COMPLIANCE_CODEX_CWD: 73,
  COMPLIANCE_CLAUDE_CWD: 74,
  COMPLIANCE_FOREIGN_CWD: 75,
  COMPLIANCE_NOW_MS: 76,
  COMPLIANCE_RECENT_OFFSET_MS: 77,
  COMPLIANCE_CODEX_SESSION_ID: 78,
  COMPLIANCE_CLAUDE_SESSION_ID: 79,
  COMPLIANCE_STALE_SESSION_ID: 80,
  COMPLIANCE_FOREIGN_SESSION_ID: 81,
  AGENT_ONLY_HOME_DIR: 90,
  AGENT_ONLY_PRODUCT_SCOPE_ROOT: 91,
  AGENT_ONLY_CODEX_CWD: 92,
  AGENT_ONLY_CLAUDE_CWD: 93,
  AGENT_ONLY_NOW_MS: 94,
  AGENT_ONLY_CODEX_SESSION_ID: 95,
  AGENT_ONLY_CLAUDE_SESSION_ID: 96,
  SELECTOR_HOME_DIR: 100,
  SELECTOR_PRODUCT_SCOPE_ROOT: 101,
  SELECTOR_CWD: 102,
  SELECTOR_NOW_MS: 103,
  MATCHING_LITERAL: 104,
  OTHER_LITERAL: 105,
  TARGET_BRANCH: 106,
  OTHER_BRANCH: 107,
  CODEX_WITHOUT_LITERAL: 108,
  CODEX_WITH_LITERAL: 109,
  SESSION_WRONG_BRANCH: 110,
  SESSION_RIGHT_BRANCH: 111,
  EXCLUSION_HOME_DIR: 50,
  EXCLUSION_PRODUCT_SCOPE_ROOT: 51,
  EXCLUSION_FOREIGN_ROOT: 52,
  EXCLUSION_CWD: 53,
  EXCLUSION_FOREIGN_CWD: 54,
  EXCLUSION_NOW_MS: 55,
  EXCLUSION_RECENT_OFFSET_MS: 56,
  EXCLUSION_PICKUP_ID: 57,
  EXCLUSION_INCLUDED_SESSION_ID: 58,
  EXCLUSION_SUBAGENT_SESSION_ID: 59,
  EXCLUSION_STALE_SESSION_ID: 60,
  EXCLUSION_FOREIGN_SESSION_ID: 61,
  EXCLUSION_HANDOFF_SESSION_ID: 62,
  BRANCH_HOME_DIR: 120,
  BRANCH_PRODUCT_SCOPE_ROOT: 121,
  BRANCH_ASSOCIATED_ROOT: 122,
  BRANCH_ASSOCIATED_CWD: 123,
  BRANCH_UNASSOCIATED_ROOT: 124,
  BRANCH_UNASSOCIATED_CWD: 125,
  BRANCH_NOW_MS: 126,
  BRANCH_TARGET_BRANCH: 127,
  BRANCH_OTHER_BRANCH: 128,
  BRANCH_ASSOCIATED_SESSION_ID: 129,
  BRANCH_UNASSOCIATED_SESSION_ID: 130,
  BRANCH_CLAUDE_ASSOCIATED_SESSION_ID: 131,
  BRANCH_BARE_ROOT: 132,
  BRANCH_PRUNABLE_ROOT: 133,
  COMMAND_HOME_DIR: 134,
  COMMAND_PRODUCT_SCOPE_ROOT: 135,
  COMMAND_CWD: 136,
  COMMAND_NOW_MS: 137,
  COMMAND_TARGET_BRANCH: 138,
  COMMAND_OTHER_BRANCH: 139,
  COMMAND_CODEX_SESSION_ID: 140,
  COMMAND_CLAUDE_SESSION_ID: 141,
  BRANCH_ONLY_HOME_DIR: 142,
  BRANCH_ONLY_PRODUCT_SCOPE_ROOT: 143,
  BRANCH_ONLY_CWD: 144,
  BRANCH_ONLY_NOW_MS: 145,
  BRANCH_ONLY_TARGET_BRANCH: 146,
  BRANCH_ONLY_OTHER_BRANCH: 147,
  BRANCH_ONLY_SESSION_ID: 148,
  BRANCH_SUBAGENT_HOME_DIR: 149,
  BRANCH_SUBAGENT_PRODUCT_SCOPE_ROOT: 150,
  BRANCH_SUBAGENT_CWD: 151,
  BRANCH_SUBAGENT_EVIDENCE_CWD: 175,
  BRANCH_SUBAGENT_NOW_MS: 152,
  BRANCH_SUBAGENT_TARGET_BRANCH: 153,
  BRANCH_SUBAGENT_SESSION_ID: 154,
  BRANCH_SUBAGENT_TRANSCRIPT_ID: 173,
  BRANCH_SUBAGENT_OTHER_BRANCH: 174,
  BRANCH_SUBAGENT_COMMAND_CWD: 198,
  BRANCH_SUBAGENT_COMMAND_EVIDENCE_CWD: 199,
  BRANCH_SUBAGENT_COMMAND_SESSION_ID: 200,
  BRANCH_SUBAGENT_COMMAND_TRANSCRIPT_ID: 201,
  BRANCH_SUBAGENT_SCOPED_PARENT_CWD: 202,
  BRANCH_SUBAGENT_SCOPED_EVIDENCE_CWD: 203,
  BRANCH_SUBAGENT_SCOPED_SESSION_ID: 204,
  BRANCH_SUBAGENT_SCOPED_TRANSCRIPT_ID: 205,
  STALE_BRANCH_EVIDENCE_HOME_DIR: 176,
  STALE_BRANCH_EVIDENCE_PRODUCT_SCOPE_ROOT: 177,
  STALE_BRANCH_EVIDENCE_CWD: 178,
  STALE_BRANCH_EVIDENCE_SUBAGENT_CWD: 179,
  STALE_BRANCH_EVIDENCE_NOW_MS: 180,
  STALE_BRANCH_EVIDENCE_TARGET_BRANCH: 181,
  STALE_BRANCH_EVIDENCE_OTHER_BRANCH: 182,
  STALE_BRANCH_EVIDENCE_COMMAND_SESSION_ID: 183,
  STALE_BRANCH_EVIDENCE_COMMAND_TRANSCRIPT_ID: 184,
  STALE_BRANCH_EVIDENCE_PARENT_SESSION_ID: 185,
  STALE_BRANCH_EVIDENCE_SUBAGENT_TRANSCRIPT_ID: 186,
  STALE_BRANCH_EVIDENCE_OUTSIDE_SESSION_ID: 188,
  STALE_BRANCH_EVIDENCE_OUTSIDE_TRANSCRIPT_ID: 189,
  STALE_BRANCH_EVIDENCE_COMMAND_SUBAGENT_TRANSCRIPT_ID: 194,
  STALE_BRANCH_EVIDENCE_FUTURE_SESSION_ID: 195,
  STALE_BRANCH_EVIDENCE_FUTURE_TRANSCRIPT_ID: 196,
  STALE_BRANCH_EVIDENCE_OUTSIDE_SUBAGENT_TRANSCRIPT_ID: 197,
  BRANCH_METADATA_HOME_DIR: 155,
  BRANCH_METADATA_PRODUCT_SCOPE_ROOT: 156,
  BRANCH_METADATA_CWD: 157,
  BRANCH_METADATA_NOW_MS: 158,
  BRANCH_METADATA_TARGET_BRANCH: 159,
  BRANCH_METADATA_OTHER_BRANCH: 160,
  BRANCH_METADATA_SESSION_ID: 161,
  BRANCH_METADATA_CLAUDE_CWD: 173,
  BRANCH_METADATA_CLAUDE_SESSION_ID: 174,
  BRANCH_METADATA_FOREIGN_ROOT: 170,
  BRANCH_METADATA_FOREIGN_CWD: 171,
  BRANCH_METADATA_FOREIGN_SESSION_ID: 172,
  BRANCH_METADATA_SUBAGENT_CWD: 190,
  BRANCH_METADATA_SUBAGENT_TRANSCRIPT_ID: 191,
  BRANCH_METADATA_DUPLICATE_SESSION_ID: 206,
  BRANCH_METADATA_DUPLICATE_OLDER_TRANSCRIPT_ID: 207,
  BRANCH_METADATA_DUPLICATE_NEWER_TRANSCRIPT_ID: 208,
  CONTENT_DUPLICATE_SESSION_ID: 209,
  CONTENT_DUPLICATE_OLDER_TRANSCRIPT_ID: 210,
  CONTENT_DUPLICATE_NEWER_TRANSCRIPT_ID: 211,
  CONTENT_DUPLICATE_LITERAL: 212,
  BRANCH_ROOT_HOME_DIR: 162,
  BRANCH_ROOT_PRODUCT_SCOPE_ROOT: 163,
  BRANCH_ROOT_ASSOCIATED_ROOT: 164,
  BRANCH_ROOT_ASSOCIATED_CWD: 165,
  BRANCH_ROOT_NOW_MS: 166,
  BRANCH_ROOT_TARGET_BRANCH: 167,
  BRANCH_ROOT_OTHER_BRANCH: 168,
  BRANCH_ROOT_SESSION_ID: 169,
  BRANCH_ROOT_SUBAGENT_CWD: 192,
  BRANCH_ROOT_SUBAGENT_TRANSCRIPT_ID: 193,
  MAPPING_CONTAINS: 1,
  MAPPING_SESSION_ID: 2,
  MAPPING_BRANCH: 3,
} as const;

function searchFixture(sampleOffset: number = SEARCH_SAMPLE.PRODUCT_SCOPE_ROOT): SearchFixture {
  const productScopeRoot = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), sampleOffset);
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), sampleOffset + 1);
  return {
    fs: new MemoryAgentSessionFileSystem(),
    homeDir: sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), sampleOffset + 2),
    productScopeRoot,
    nowMs,
    timestamp: new Date(nowMs).toISOString(),
  };
}

/**
 * Provisions a real bare-repository worktree pool so the local worktree root and the
 * Git common-dir product root are genuinely different paths, then resolves the search
 * scope from inside one of its worktrees. A scripted git double cannot supply this
 * evidence: it would have to encode which root the resolver is expected to read.
 */
function scriptBarePoolGitDependencies(
  productRoot: string,
  bareDirName: string,
  worktrees: ReadonlyArray<{ readonly path: string; readonly branch?: string }>,
  invocationWorktree: string,
): GitDependencies {
  const bareDir = join(productRoot, bareDirName);
  const porcelainBlocks = [
    `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${bareDir}\n${GIT_WORKTREE_PORCELAIN_BARE_LINE}`,
    ...worktrees.map((wt) =>
      wt.branch === undefined
        ? `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${wt.path}`
        : `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${wt.path}\n${GIT_WORKTREE_PORCELAIN_BRANCH_PREFIX}${wt.branch}`
    ),
  ];
  const porcelain = `${porcelainBlocks.join("\n\n")}\n`;
  const succeed = (args: readonly string[], stdout: string) => ({ args, exitCode: 0, stdout, stderr: "" });
  return createRecordingGitRunner({
    commands: [
      succeed(GIT_SHOW_TOPLEVEL_ARGS, invocationWorktree),
      succeed(GIT_COMMON_DIR_ARGS, bareDir),
      succeed(GIT_CORE_BARE_ARGS, GIT_CORE_BARE_TRUE),
      succeed(GIT_WORKTREE_LIST_PORCELAIN_ARGS, porcelain),
    ],
  });
}

export async function withAgentSearchProductScopeEvidence(
  callback: (evidence: {
    readonly resolvedRoot: string;
    readonly resolvedWorktreeRoot: string;
    readonly productRoot: string;
    readonly worktreeRoot: string;
  }) => void | Promise<void>,
): Promise<void> {
  const layoutCase = sampleMainCheckoutTestValue(arbitraryBarePoolLayoutCase());
  const productRoot = join("/in-memory-bare-pool", layoutCase.mainCheckoutName);
  const worktreeRoot = join(productRoot, layoutCase.mainCheckoutName);
  const gitDeps = scriptBarePoolGitDependencies(
    productRoot,
    `${layoutCase.mainCheckoutName}${GIT_URL_SUFFIX}`,
    [{ path: worktreeRoot, branch: layoutCase.spec.worktrees[0].branch }],
    worktreeRoot,
  );
  const roots = await resolveAgentSearchProductScopeRoot(worktreeRoot, worktreeRoot, gitDeps);
  await callback({
    resolvedRoot: roots.productScopeRoot,
    resolvedWorktreeRoot: roots.worktreeRoot,
    productRoot: dirname(worktreeRoot),
    worktreeRoot,
  });
}

/**
 * Records a session inside a sibling pool worktree whose transcript carries no branch
 * identity, then runs `--branch` for that worktree's branch through the scripted bare-pool git runner.
 */
export async function withAgentSearchPoolBranchWorktreeEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly sessionId: string;
    readonly branchReason: AgentSearchMatchReason;
  }) => void | Promise<void>,
): Promise<void> {
  const layoutCase = sampleMainCheckoutTestValue(arbitraryBarePoolLayoutCase());
  const productRoot = join("/in-memory-bare-pool", layoutCase.mainCheckoutName);
  const invocationWorktree = join(productRoot, layoutCase.mainCheckoutName);
  const siblingWorktree = join(productRoot, layoutCase.otherNames[0]);
  const siblingBranch = layoutCase.spec.worktrees[1].branch;
  if (siblingBranch === undefined) {
    throw new Error("bare-pool layout fixture must check the sibling worktree out on a branch");
  }
  const gitDeps = scriptBarePoolGitDependencies(
    productRoot,
    `${layoutCase.mainCheckoutName}${GIT_URL_SUFFIX}`,
    [
      { path: invocationWorktree, branch: layoutCase.spec.worktrees[0].branch },
      { path: siblingWorktree, branch: siblingBranch },
    ],
    invocationWorktree,
  );
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.POOL_BRANCH_HOME_DIR);
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.POOL_BRANCH_NOW_MS);
  const sessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.POOL_BRANCH_SESSION_ID);

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId,
    cwd: sampleAgentResumeValue(arbitraryAgentSessionCwd(siblingWorktree), SEARCH_SAMPLE.POOL_BRANCH_CWD),
    timestamp: new Date(nowMs).toISOString(),
    modifiedAtMs: nowMs,
  });

  await callback({
    results: await loadAgentSearchResults({
      cwd: invocationWorktree,
      fallbackProductScopeRoot: invocationWorktree,
      query: agentSearchQueryFromOptions({ branch: siblingBranch }),
      deps: {
        fs,
        locator: new MemoryTranscriptLocator(fs),
        agentHomeDirs: () => agentHomeDirsFromHomeDir(homeDir),
        nowMs: () => nowMs,
        resolveProductScopeRoot: (cwd, fallback) => resolveAgentSearchProductScopeRoot(cwd, fallback, gitDeps),
        resolveBranchAssociatedWorktreeRoots: (cwd, branch) =>
          resolveAgentSearchBranchAssociatedWorktreeRoots(cwd, branch, gitDeps),
      },
    }),
    sessionId,
    branchReason: AGENT_SEARCH_MATCH_REASON.BRANCH,
  });
}

/**
 * Records one top-level session per scope — the invocation worktree, a sibling worktree
 * of the same pool, and an unrelated product — then runs each non-branch selector through
 * the scripted bare-pool git runner. Distinct modification times fix the result order.
 */
export async function withAgentSearchProductWideSelectorEvidence(
  callback: (evidence: {
    readonly pickupResults: readonly AgentSearchResult[];
    readonly containsResults: readonly AgentSearchResult[];
    readonly agentResults: readonly AgentSearchResult[];
    readonly siblingSessionIdResults: readonly AgentSearchResult[];
    readonly foreignSessionIdResults: readonly AgentSearchResult[];
    readonly invocationSessionId: string;
    readonly siblingSessionId: string;
    readonly foreignSessionId: string;
    readonly relocatedSessionId: string;
    readonly relocatedCwd: string;
  }) => void | Promise<void>,
): Promise<void> {
  const layoutCase = sampleMainCheckoutTestValue(arbitraryBarePoolLayoutCase());
  const productRoot = join("/in-memory-bare-pool", layoutCase.mainCheckoutName);
  const invocationWorktree = join(productRoot, layoutCase.mainCheckoutName);
  const siblingWorktree = join(productRoot, layoutCase.otherNames[0]);
  const gitDeps = scriptBarePoolGitDependencies(
    productRoot,
    `${layoutCase.mainCheckoutName}${GIT_URL_SUFFIX}`,
    [
      { path: invocationWorktree, branch: layoutCase.spec.worktrees[0].branch },
      { path: siblingWorktree, branch: layoutCase.spec.worktrees[1].branch },
    ],
    invocationWorktree,
  );
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.PRODUCT_WIDE_HOME_DIR);
  const foreignProductRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.PRODUCT_WIDE_FOREIGN_ROOT,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.PRODUCT_WIDE_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const pickupId = sampleAgentResumeValue(arbitraryDomainLiteral(), SEARCH_SAMPLE.PRODUCT_WIDE_PICKUP_ID);
  const marker = pickupIdSearchLiteral(pickupId);
  const invocationSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.PRODUCT_WIDE_INVOCATION_SESSION_ID,
  );
  const siblingSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.PRODUCT_WIDE_SIBLING_SESSION_ID,
  );
  const foreignSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.PRODUCT_WIDE_FOREIGN_SESSION_ID,
  );

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: invocationSessionId,
    cwd: sampleAgentResumeValue(
      arbitraryAgentSessionCwd(invocationWorktree),
      SEARCH_SAMPLE.PRODUCT_WIDE_INVOCATION_CWD,
    ),
    timestamp,
    marker,
    modifiedAtMs: nowMs,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: siblingSessionId,
    cwd: sampleAgentResumeValue(
      arbitraryAgentSessionCwd(siblingWorktree),
      SEARCH_SAMPLE.PRODUCT_WIDE_SIBLING_CWD,
    ),
    timestamp,
    marker,
    modifiedAtMs: nowMs - 1,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: foreignSessionId,
    cwd: sampleAgentResumeValue(
      arbitraryAgentSessionCwd(foreignProductRoot),
      SEARCH_SAMPLE.PRODUCT_WIDE_FOREIGN_CWD,
    ),
    timestamp,
    marker,
    modifiedAtMs: nowMs - 2,
  });

  // A record-reading adapter whose opening record sits in another product and whose later
  // record sits in this one: exclusion here is decided from the recorded sequence, not the
  // opening value.
  const relocatedSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.PRODUCT_WIDE_RELOCATED_SESSION_ID,
  );
  const relocatedCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(invocationWorktree),
    SEARCH_SAMPLE.PRODUCT_WIDE_RELOCATED_CWD,
  );
  writeClaudeMultiRecordTranscriptFile(fs, homeDir, {
    sessionId: relocatedSessionId,
    records: [
      {
        cwd: sampleAgentResumeValue(
          arbitraryAgentSessionCwd(foreignProductRoot),
          SEARCH_SAMPLE.PRODUCT_WIDE_RELOCATED_OPENING_CWD,
        ),
        timestamp,
      },
      { cwd: relocatedCwd, timestamp },
    ],
    marker,
    modifiedAtMs: nowMs - 3,
  });

  const productWideResults = async (options: AgentSearchQueryOptions): Promise<AgentSearchResult[]> =>
    loadAgentSearchResults({
      cwd: invocationWorktree,
      fallbackProductScopeRoot: invocationWorktree,
      query: agentSearchQueryFromOptions(options),
      deps: {
        fs,
        locator: new MemoryTranscriptLocator(fs),
        agentHomeDirs: () => agentHomeDirsFromHomeDir(homeDir),
        nowMs: () => nowMs,
        resolveProductScopeRoot: (cwd, fallback) => resolveAgentSearchProductScopeRoot(cwd, fallback, gitDeps),
        resolveBranchAssociatedWorktreeRoots: (cwd, branch) =>
          resolveAgentSearchBranchAssociatedWorktreeRoots(cwd, branch, gitDeps),
      },
    });

  await callback({
    pickupResults: await productWideResults({ pickupId }),
    containsResults: await productWideResults({ contains: marker }),
    agentResults: await productWideResults({ agent: AGENT_SESSION_KIND.CODEX }),
    siblingSessionIdResults: await productWideResults({ sessionId: siblingSessionId }),
    foreignSessionIdResults: await productWideResults({ sessionId: foreignSessionId }),
    invocationSessionId,
    siblingSessionId,
    foreignSessionId,
    relocatedSessionId,
    relocatedCwd,
  });
}

export async function withAgentSearchPickupMarkerEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly codexSessionId: string;
    readonly claudeSessionId: string;
    readonly foreignSessionId: string;
    readonly subagentSessionId: string;
    readonly codexCwd: string;
    readonly claudeCwd: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot());
  const productScopeRoot = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.PRODUCT_SCOPE_ROOT);
  const foreignProductRoot = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.FOREIGN_PRODUCT_ROOT);
  const codexCwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(productScopeRoot), SEARCH_SAMPLE.CODEX_CWD);
  const claudeCwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(productScopeRoot), SEARCH_SAMPLE.CLAUDE_CWD);
  const foreignCwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(foreignProductRoot), SEARCH_SAMPLE.FOREIGN_CWD);
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs());
  const timestamp = new Date(nowMs).toISOString();
  const pickupId = sampleAgentResumeValue(arbitraryDomainLiteral(), SEARCH_SAMPLE.PICKUP_ID);
  const pickupMarker = pickupIdSearchLiteral(pickupId);
  const codexSessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.CODEX_SESSION_ID);
  const claudeSessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.CLAUDE_SESSION_ID);
  const foreignSessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.FOREIGN_SESSION_ID);
  const subagentSessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.SUBAGENT_SESSION_ID);

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: codexSessionId,
    cwd: codexCwd,
    timestamp,
    marker: pickupMarker,
    modifiedAtMs: nowMs,
  });
  writeClaudeProjectTranscriptFile(fs, homeDir, {
    sessionId: claudeSessionId,
    cwd: claudeCwd,
    timestamp,
    marker: pickupMarker,
    modifiedAtMs: nowMs - 1,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: foreignSessionId,
    cwd: foreignCwd,
    timestamp,
    marker: pickupMarker,
    modifiedAtMs: nowMs,
  });
  writeClaudeSubagentTranscriptFile(fs, homeDir, {
    sessionId: subagentSessionId,
    cwd: claudeCwd,
    timestamp,
    marker: pickupMarker,
    modifiedAtMs: nowMs,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ pickupId }),
  });

  callback({
    results,
    codexSessionId,
    claudeSessionId,
    foreignSessionId,
    subagentSessionId,
    codexCwd,
    claudeCwd,
  });
}

export async function withAgentSearchJsonMetadataEvidence(
  callback: (evidence: {
    readonly records: readonly Record<string, unknown>[];
    readonly sessionId: string;
    readonly cwd: string;
    readonly sourcePath: string;
    readonly modifiedAtMs: number;
    readonly updatedAt: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.JSON_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.JSON_PRODUCT_SCOPE_ROOT,
  );
  const cwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(productScopeRoot), SEARCH_SAMPLE.JSON_CWD);
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.JSON_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const pickupId = sampleAgentResumeValue(arbitraryDomainLiteral(), SEARCH_SAMPLE.JSON_PICKUP_ID);
  const sessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.JSON_SESSION_ID);
  const sourcePath = writeCodexTranscriptFile(fs, homeDir, {
    sessionId,
    cwd,
    timestamp,
    marker: pickupIdSearchLiteral(pickupId),
    modifiedAtMs: nowMs,
  });
  const stdout: string[] = [];
  const stderr: string[] = [];
  const program = createCliProgram({
    domains: [
      createAgentDomain({
        searchDeps: {
          fs,
          locator: new MemoryTranscriptLocator(fs),
          agentHomeDirs: () => agentHomeDirsFromHomeDir(homeDir),
          nowMs: () => nowMs,
          resolveProductScopeRoot: async () => ({ productScopeRoot, worktreeRoot: productScopeRoot }),
          resolveBranchAssociatedWorktreeRoots: async () => [],
        },
      }),
    ],
    processCwd: () => cwd,
    writeStdout: (output) => stdout.push(output),
    writeStderr: (output) => stderr.push(output),
  });

  await program.parseAsync([
    AGENT_CLI.commandName,
    AGENT_CLI.searchCommandName,
    AGENT_CLI.flags.pickupId,
    pickupId,
    AGENT_CLI.flags.json,
  ], { from: SPX_COMMANDER_PARSE_SOURCE });

  callback({
    records: JSON.parse(stdout.join("")) as readonly Record<string, unknown>[],
    sessionId,
    cwd,
    sourcePath,
    modifiedAtMs: nowMs,
    updatedAt: timestamp,
  });
}

export async function withAgentSearchFallbackScopeEvidence(
  callback: (evidence: {
    readonly stdout: string;
    readonly stderr: string;
    readonly warning: string;
    readonly sessionId: string;
    readonly foreignSessionId: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.FALLBACK_HOME_DIR);
  const fallbackProductScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.FALLBACK_SCOPE_ROOT,
  );
  const foreignProductRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.FALLBACK_FOREIGN_ROOT,
  );
  const cwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(fallbackProductScopeRoot), SEARCH_SAMPLE.FALLBACK_CWD);
  const foreignCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(foreignProductRoot),
    SEARCH_SAMPLE.FALLBACK_FOREIGN_CWD,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.FALLBACK_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const pickupId = sampleAgentResumeValue(arbitraryDomainLiteral(), SEARCH_SAMPLE.FALLBACK_PICKUP_ID);
  const pickupMarker = pickupIdSearchLiteral(pickupId);
  const sessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.FALLBACK_SESSION_ID);
  const foreignSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.FALLBACK_FOREIGN_SESSION_ID,
  );
  const warning = resolveProductDir(fallbackProductScopeRoot).warning;
  if (warning === undefined) {
    throw new Error("agent search fallback scope fixture must be outside a git worktree");
  }

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId,
    cwd,
    timestamp,
    marker: pickupMarker,
    modifiedAtMs: nowMs,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: foreignSessionId,
    cwd: foreignCwd,
    timestamp,
    marker: pickupMarker,
    modifiedAtMs: nowMs,
  });

  const stdout: string[] = [];
  const stderr: string[] = [];
  const program = createCliProgram({
    domains: [
      createAgentDomain({
        searchDeps: {
          fs,
          locator: new MemoryTranscriptLocator(fs),
          agentHomeDirs: () => agentHomeDirsFromHomeDir(homeDir),
          nowMs: () => nowMs,
          resolveProductScopeRoot: async (_cwd, fallbackRoot) => ({
            productScopeRoot: fallbackRoot,
            worktreeRoot: fallbackRoot,
          }),
          resolveBranchAssociatedWorktreeRoots: async () => [],
        },
      }),
    ],
    processCwd: () => fallbackProductScopeRoot,
    writeStdout: (output) => stdout.push(output),
    writeStderr: (output) => stderr.push(output),
  });

  await program.parseAsync([
    AGENT_CLI.commandName,
    AGENT_CLI.searchCommandName,
    AGENT_CLI.flags.pickupId,
    pickupId,
  ], { from: SPX_COMMANDER_PARSE_SOURCE });

  callback({
    stdout: stdout.join(""),
    stderr: stderr.join(""),
    warning,
    sessionId,
    foreignSessionId,
  });
}

export async function withAgentSearchUnsafeLimitEvidence(
  callback: (evidence: {
    readonly error: unknown;
    readonly stderr: string;
    readonly unsafeLimit: string;
    readonly sanitizedLimit: string;
  }) => void,
): Promise<void> {
  const cwd = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.LIMIT_CWD);
  const unsafeLimit = sampleAgentResumeValue(arbitraryUnsafeAgentSearchLimit(), SEARCH_SAMPLE.UNSAFE_LIMIT);
  const stderr: string[] = [];
  const program = createCliProgram({
    domains: [createAgentDomain()],
    processCwd: () => cwd,
    writeStderr: (output) => stderr.push(output),
  });
  program.exitOverride();

  let error: unknown = null;
  try {
    await program.parseAsync([
      AGENT_CLI.commandName,
      AGENT_CLI.searchCommandName,
      AGENT_CLI.flags.limit,
      unsafeLimit,
    ], { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (caught) {
    error = caught;
  }
  callback({
    error,
    stderr: stderr.join(""),
    unsafeLimit,
    sanitizedLimit: sanitizeCliArgument(unsafeLimit),
  });
}

/** The since duration crossing the real CLI string parser, not a pre-parsed millisecond value. */
export async function withAgentSearchSinceCliEvidence(
  callback: (evidence: {
    readonly records: readonly Record<string, unknown>[];
    readonly insideSessionId: string;
    readonly outsideSessionId: string;
    readonly sinceText: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.SINCE_CLI_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.SINCE_CLI_PRODUCT_ROOT,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.SINCE_CLI_NOW_MS);
  const since = sampleAgentResumeValue(arbitraryAgentResumeSinceDuration(), SEARCH_SAMPLE.MAPPING_SINCE);
  const branch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.MAPPING_BRANCH);
  const insideSessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.MAPPING_SESSION_ID);
  const outsideSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.PRODUCT_WIDE_FOREIGN_SESSION_ID,
  );
  const insideModifiedAtMs = nowMs - Math.floor(since.durationMs / 2);
  const outsideModifiedAtMs = nowMs - since.durationMs * 2;
  writeClaudeProjectTranscriptFile(fs, homeDir, {
    sessionId: insideSessionId,
    cwd: sampleAgentResumeValue(arbitraryAgentSessionCwd(productScopeRoot), SEARCH_SAMPLE.CLAUDE_CWD),
    timestamp: new Date(insideModifiedAtMs).toISOString(),
    branch,
    modifiedAtMs: insideModifiedAtMs,
  });
  writeClaudeProjectTranscriptFile(fs, homeDir, {
    sessionId: outsideSessionId,
    cwd: sampleAgentResumeValue(arbitraryAgentSessionCwd(productScopeRoot), SEARCH_SAMPLE.CODEX_CWD),
    timestamp: new Date(outsideModifiedAtMs).toISOString(),
    branch,
    modifiedAtMs: outsideModifiedAtMs,
  });

  const stdout: string[] = [];
  const program = createCliProgram({
    domains: [
      createAgentDomain({
        searchDeps: {
          fs,
          locator: new MemoryTranscriptLocator(fs),
          agentHomeDirs: () => agentHomeDirsFromHomeDir(homeDir),
          nowMs: () => nowMs,
          resolveProductScopeRoot: async () => ({ productScopeRoot, worktreeRoot: productScopeRoot }),
          resolveBranchAssociatedWorktreeRoots: async () => [],
        },
      }),
    ],
    processCwd: () => productScopeRoot,
    writeStdout: (output) => stdout.push(output),
  });

  await program.parseAsync([
    AGENT_CLI.commandName,
    AGENT_CLI.searchCommandName,
    AGENT_CLI.flags.branch,
    branch,
    AGENT_CLI.flags.since,
    since.text,
    AGENT_CLI.flags.json,
  ], { from: SPX_COMMANDER_PARSE_SOURCE });

  callback({
    records: JSON.parse(stdout.join("")) as readonly Record<string, unknown>[],
    insideSessionId,
    outsideSessionId,
    sinceText: since.text,
  });
}

export async function withAgentSearchRejectedSinceEvidence(
  callback: (evidence: {
    readonly attempts: readonly {
      readonly rejectedDuration: string;
      readonly sanitizedDuration: string;
      readonly expectedDiagnostic: AgentSinceDiagnostic;
      readonly error: unknown;
      readonly exitCode: number | null;
      readonly stderr: string;
      readonly stdout: string;
    }[];
  }) => void,
): Promise<void> {
  const cwd = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.REJECTED_SINCE_CWD);
  const rejectedCases = sampleAgentResumeValue(
    arbitraryRejectedAgentResumeSinceCases(),
    SEARCH_SAMPLE.REJECTED_SINCE_DURATIONS,
  );
  const attempts: {
    readonly rejectedDuration: string;
    readonly sanitizedDuration: string;
    readonly expectedDiagnostic: AgentSinceDiagnostic;
    readonly error: unknown;
    readonly exitCode: number | null;
    readonly stderr: string;
    readonly stdout: string;
  }[] = [];

  for (const { text: rejectedDuration, diagnostic } of rejectedCases) {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const program = createCliProgram({
      domains: [createAgentDomain()],
      processCwd: () => cwd,
      writeStdout: (output) => stdout.push(output),
      writeStderr: (output) => stderr.push(output),
      exit: (exitCode) => {
        throw new ImmediateExit(exitCode);
      },
    });
    program.exitOverride();

    let error: unknown = null;
    try {
      await program.parseAsync([
        AGENT_CLI.commandName,
        AGENT_CLI.searchCommandName,
        AGENT_CLI.flags.since,
        rejectedDuration,
      ], { from: SPX_COMMANDER_PARSE_SOURCE });
    } catch (caught) {
      error = caught;
    }
    attempts.push({
      rejectedDuration,
      sanitizedDuration: sanitizeCliArgument(rejectedDuration),
      expectedDiagnostic: diagnostic,
      error,
      exitCode: error instanceof ImmediateExit ? error.exitCode : null,
      stderr: stderr.join(""),
      stdout: stdout.join(""),
    });
  }

  callback({ attempts });
}

export async function withAgentSearchPartialLimitEvidence(
  callback: (evidence: {
    readonly error: unknown;
    readonly stderr: string;
    readonly partialNumericLimit: string;
    readonly sanitizedLimit: string;
  }) => void,
): Promise<void> {
  const cwd = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.PARTIAL_LIMIT_CWD);
  const partialNumericLimit = sampleAgentResumeValue(
    arbitraryPartialNumericAgentSearchLimit(),
    SEARCH_SAMPLE.PARTIAL_LIMIT,
  );
  const stderr: string[] = [];
  const program = createCliProgram({
    domains: [createAgentDomain()],
    processCwd: () => cwd,
    writeStderr: (output) => stderr.push(output),
  });
  program.exitOverride();

  let error: unknown = null;
  try {
    await program.parseAsync([
      AGENT_CLI.commandName,
      AGENT_CLI.searchCommandName,
      AGENT_CLI.flags.limit,
      partialNumericLimit,
    ], { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (caught) {
    error = caught;
  }
  callback({
    error,
    stderr: stderr.join(""),
    partialNumericLimit,
    sanitizedLimit: sanitizeCliArgument(partialNumericLimit),
  });
}

export async function withAgentSearchBranchWorktreeEvidence(
  callback: (evidence: {
    readonly results: readonly { readonly sessionId: string; readonly matches: readonly string[] }[];
    readonly associatedSessionId: string;
    readonly claudeAssociatedSessionId: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.BRANCH_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_PRODUCT_SCOPE_ROOT,
  );
  const branchAssociatedRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_ASSOCIATED_ROOT,
  );
  const associatedCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(branchAssociatedRoot),
    SEARCH_SAMPLE.BRANCH_ASSOCIATED_CWD,
  );
  const unassociatedRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_UNASSOCIATED_ROOT,
  );
  const bareRoot = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.BRANCH_BARE_ROOT);
  const prunableRoot = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.BRANCH_PRUNABLE_ROOT);
  const unassociatedCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(unassociatedRoot),
    SEARCH_SAMPLE.BRANCH_UNASSOCIATED_CWD,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.BRANCH_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const targetBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_TARGET_BRANCH);
  const otherBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_OTHER_BRANCH);
  const associatedSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_ASSOCIATED_SESSION_ID,
  );
  const claudeAssociatedSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_CLAUDE_ASSOCIATED_SESSION_ID,
  );
  const unassociatedSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_UNASSOCIATED_SESSION_ID,
  );

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: associatedSessionId,
    cwd: associatedCwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs,
  });
  writeClaudeProjectTranscriptFile(fs, homeDir, {
    sessionId: claudeAssociatedSessionId,
    cwd: associatedCwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs - 1,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: unassociatedSessionId,
    cwd: unassociatedCwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs - 2,
  });
  const git: GitDependencies = {
    execa: async (command, args, options) => {
      if (command !== GIT_ROOT_COMMAND.EXECUTABLE || args.join(" ") !== GIT_WORKTREE_LIST_PORCELAIN_ARGS.join(" ")) {
        throw new Error("agent search branch-associated fixture only supports git worktree list");
      }
      if (options?.cwd !== productScopeRoot) {
        throw new Error("agent search branch-associated fixture must resolve roots from product scope");
      }
      return {
        exitCode: 0,
        stdout: [
          `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${productScopeRoot}`,
          `${GIT_WORKTREE_PORCELAIN_BRANCH_PREFIX}${otherBranch}`,
          "",
          `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${bareRoot}`,
          GIT_WORKTREE_PORCELAIN_BARE_LINE,
          `${GIT_WORKTREE_PORCELAIN_BRANCH_PREFIX}${targetBranch}`,
          "",
          `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${prunableRoot}`,
          GIT_WORKTREE_PORCELAIN_PRUNABLE_LINE,
          `${GIT_WORKTREE_PORCELAIN_BRANCH_PREFIX}${targetBranch}`,
          "",
          `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${branchAssociatedRoot}${sep}`,
          `${GIT_WORKTREE_PORCELAIN_BRANCH_PREFIX}${targetBranch}`,
          "",
          `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${unassociatedRoot}`,
          `${GIT_WORKTREE_PORCELAIN_BRANCH_PREFIX}${otherBranch}`,
        ].join("\n"),
        stderr: "",
      };
    },
  };

  const output = await jsonAgentSearchSessions({
    cwd: unassociatedRoot,
    fallbackProductScopeRoot: productScopeRoot,
    query: agentSearchQueryFromOptions({ branch: targetBranch }),
    deps: {
      fs,
      locator: new MemoryTranscriptLocator(fs),
      agentHomeDirs: () => agentHomeDirsFromHomeDir(homeDir),
      nowMs: () => nowMs,
      resolveProductScopeRoot: async () => ({ productScopeRoot, worktreeRoot: productScopeRoot }),
      resolveBranchAssociatedWorktreeRoots: async (cwd, branch) =>
        resolveAgentSearchBranchAssociatedWorktreeRoots(cwd, branch, git),
    },
  });
  const results = JSON.parse(output) as readonly { readonly sessionId: string; readonly matches: readonly string[] }[];

  callback({ results, associatedSessionId, claudeAssociatedSessionId });
}

export async function withAgentSearchBranchCommandEvidence(
  callback: (evidence: {
    readonly results: readonly { readonly sessionId: string; readonly matches: readonly string[] }[];
    readonly codexSessionId: string;
    readonly claudeSessionId: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.COMMAND_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.COMMAND_PRODUCT_SCOPE_ROOT,
  );
  const cwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(productScopeRoot), SEARCH_SAMPLE.COMMAND_CWD);
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.COMMAND_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const targetBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.COMMAND_TARGET_BRANCH);
  const otherBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.COMMAND_OTHER_BRANCH);
  const codexSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.COMMAND_CODEX_SESSION_ID,
  );
  const claudeSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.COMMAND_CLAUDE_SESSION_ID,
  );

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: codexSessionId,
    cwd,
    timestamp,
    branch: otherBranch,
    marker: codexExecCommandRows(agentSearchSwitchCreateCommand(targetBranch)),
    modifiedAtMs: nowMs,
  });
  writeClaudeProjectTranscriptFile(fs, homeDir, {
    sessionId: claudeSessionId,
    cwd,
    timestamp,
    branch: otherBranch,
    marker: claudeBashCommandRows(agentSearchWorktreeResetAddCommand(targetBranch)),
    modifiedAtMs: nowMs - 1,
  });

  const output = await jsonAgentSearchSessions({
    cwd: productScopeRoot,
    fallbackProductScopeRoot: productScopeRoot,
    query: agentSearchQueryFromOptions({ branch: targetBranch }),
    deps: {
      fs,
      locator: new MemoryTranscriptLocator(fs),
      agentHomeDirs: () => agentHomeDirsFromHomeDir(homeDir),
      nowMs: () => nowMs,
      resolveProductScopeRoot: async () => ({ productScopeRoot, worktreeRoot: productScopeRoot }),
      resolveBranchAssociatedWorktreeRoots: async () => [],
    },
  });
  const results = JSON.parse(output) as readonly { readonly sessionId: string; readonly matches: readonly string[] }[];

  callback({ results, codexSessionId, claudeSessionId });
}

export async function withAgentSearchGitFailureEvidence(
  callback: (evidence: { readonly roots: readonly string[] }) => void,
): Promise<void> {
  const cwd = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.BRANCH_PRODUCT_SCOPE_ROOT);
  const branch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_TARGET_BRANCH);
  const git: GitDependencies = {
    execa: async () => {
      throw new Error("git unavailable");
    },
  };

  callback({ roots: await resolveAgentSearchBranchAssociatedWorktreeRoots(cwd, branch, git) });
}

export function withAgentSearchOptionMappingEvidence(
  callback: (evidence: {
    readonly pickup: { readonly query: AgentSearchQuery; readonly pickupId: string };
    readonly contains: { readonly query: AgentSearchQuery; readonly literal: string };
    readonly session: { readonly query: AgentSearchQuery; readonly sessionId: string };
    readonly branch: { readonly query: AgentSearchQuery; readonly branch: string };
    readonly agent: AgentSearchQuery;
    readonly limit: { readonly query: AgentSearchQuery; readonly limit: number };
    readonly since: { readonly query: AgentSearchQuery; readonly sinceMs: number };
    readonly all: AgentSearchQuery;
  }) => void,
): void {
  const pickupId = sampleAgentResumeValue(arbitraryDomainLiteral());
  const contains = sampleAgentResumeValue(arbitraryDomainLiteral(), SEARCH_SAMPLE.MAPPING_CONTAINS);
  const sessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.MAPPING_SESSION_ID);
  const branch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.MAPPING_BRANCH);
  const explicitLimit = AGENT_SEARCH_DEFAULT_LIMIT + 1;
  const since = sampleAgentResumeValue(arbitraryAgentResumeSinceDuration(), SEARCH_SAMPLE.MAPPING_SINCE);
  callback({
    pickup: { query: agentSearchQueryFromOptions({ pickupId }), pickupId },
    contains: { query: agentSearchQueryFromOptions({ contains }), literal: contains },
    session: { query: agentSearchQueryFromOptions({ sessionId }), sessionId },
    branch: { query: agentSearchQueryFromOptions({ branch }), branch },
    agent: agentSearchQueryFromOptions({ agent: AGENT_SESSION_KIND.CLAUDE_CODE }),
    limit: { query: agentSearchQueryFromOptions({ limit: explicitLimit }), limit: explicitLimit },
    since: { query: agentSearchQueryFromOptions({ sinceMs: since.durationMs }), sinceMs: since.durationMs },
    all: agentSearchQueryFromOptions({ all: true }),
  });
}

export function withAgentSearchBranchCommandMappingEvidence(
  callback: (evidence: {
    readonly declaredCases: readonly {
      readonly input: AgentSearchBranchCommandEvidenceCase;
      readonly accepted: boolean;
    }[];
    readonly failedAccepted: readonly boolean[];
    readonly incompleteAccepted: readonly boolean[];
  }) => void,
): void {
  const branch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.MAPPING_BRANCH);
  callback({
    declaredCases: agentSearchBranchCommandEvidenceCases(branch).map((input) => ({
      input,
      accepted: transcriptHasAcceptedBranchCommand(codexExecCommandRows(input.command), input.branch ?? branch),
    })),
    failedAccepted: [
      failedCodexExecCommandRows(agentSearchSwitchCommand(branch)),
      unknownCodexExecCommandRows(agentSearchSwitchCommand(branch)),
      failedClaudeBashCommandRows(agentSearchSwitchCommand(branch)),
      unknownClaudeBashCommandRows(agentSearchSwitchCommand(branch)),
    ].map((rows) => transcriptHasAcceptedBranchCommand(rows, branch)),
    incompleteAccepted: [
      codexExecFunctionCallRow(agentSearchSwitchCommand(branch)),
      claudeBashToolUseRow(agentSearchSwitchCommand(branch)),
    ].map((rows) => transcriptHasAcceptedBranchCommand(rows, branch)),
  });
}

export async function withAgentSearchExplicitLimitEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly matchingSessionIds: readonly string[];
    readonly explicitLimit: number;
  }) => void,
): Promise<void> {
  const fixture = searchFixture(SEARCH_SAMPLE.MAPPING_LIMIT_FIXTURE);
  const cwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(fixture.productScopeRoot), SEARCH_SAMPLE.LIMIT_CWD);
  const pickupId = sampleAgentResumeValue(arbitraryDomainLiteral(), SEARCH_SAMPLE.PICKUP_ID);
  const marker = pickupIdSearchLiteral(pickupId);
  const explicitLimit = AGENT_SEARCH_DEFAULT_LIMIT + 1;
  const sessionCount = explicitLimit + 1;
  const matchingSessionIds = Array.from(
    { length: sessionCount },
    (_value, index) => sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.CODEX_SESSION_ID + index),
  );

  for (const [index, sessionId] of matchingSessionIds.entries()) {
    const modifiedAtMs = fixture.nowMs - index;
    writeCodexTranscriptFile(fixture.fs, fixture.homeDir, {
      sessionId,
      cwd,
      timestamp: new Date(modifiedAtMs).toISOString(),
      marker,
      modifiedAtMs,
    });
  }

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(fixture.homeDir),
    nowMs: fixture.nowMs,
    productScopeRoot: fixture.productScopeRoot,
    fs: fixture.fs,
    locator: new MemoryTranscriptLocator(fixture.fs),
    query: agentSearchQueryFromOptions({ pickupId, limit: explicitLimit }),
  });

  callback({ results, matchingSessionIds, explicitLimit });
}

export async function withAgentSearchAllSessionsEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly recentSessionId: string;
    readonly staleSessionId: string;
  }) => void,
): Promise<void> {
  const fixture = searchFixture(SEARCH_SAMPLE.MAPPING_ALL_FIXTURE);
  const cwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(fixture.productScopeRoot), SEARCH_SAMPLE.CODEX_CWD);
  const recentSessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.CODEX_SESSION_ID);
  const staleSessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.COMPLIANCE_STALE_SESSION_ID);

  writeCodexTranscriptFile(fixture.fs, fixture.homeDir, {
    sessionId: recentSessionId,
    cwd,
    timestamp: fixture.timestamp,
    modifiedAtMs: fixture.nowMs,
  });
  writeCodexTranscriptFile(fixture.fs, fixture.homeDir, {
    sessionId: staleSessionId,
    cwd,
    timestamp: new Date(0).toISOString(),
    modifiedAtMs: 0,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(fixture.homeDir),
    nowMs: fixture.nowMs,
    productScopeRoot: fixture.productScopeRoot,
    fs: fixture.fs,
    locator: new MemoryTranscriptLocator(fixture.fs),
    query: agentSearchQueryFromOptions({ all: true }),
  });

  callback({ results, recentSessionId, staleSessionId });
}

export async function withAgentSearchOlderDuplicateEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly sessionId: string;
    readonly olderSourcePath: string;
  }) => void,
): Promise<void> {
  const fixture = searchFixture(SEARCH_SAMPLE.MAPPING_ALL_FIXTURE);
  const cwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(fixture.productScopeRoot), SEARCH_SAMPLE.CODEX_CWD);
  const sessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.CONTENT_DUPLICATE_SESSION_ID);
  const contains = sampleAgentResumeValue(arbitraryDomainLiteral(), SEARCH_SAMPLE.CONTENT_DUPLICATE_LITERAL);
  const branch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_METADATA_TARGET_BRANCH);
  const olderSourcePath = writeCodexTranscriptFile(fixture.fs, fixture.homeDir, {
    sessionId,
    transcriptId: sampleAgentResumeValue(
      arbitraryAgentSessionId(),
      SEARCH_SAMPLE.CONTENT_DUPLICATE_OLDER_TRANSCRIPT_ID,
    ),
    cwd,
    timestamp: new Date(fixture.nowMs - 1).toISOString(),
    marker: contains,
    modifiedAtMs: fixture.nowMs - 1,
  });
  writeCodexTranscriptFile(fixture.fs, fixture.homeDir, {
    sessionId,
    transcriptId: sampleAgentResumeValue(
      arbitraryAgentSessionId(),
      SEARCH_SAMPLE.CONTENT_DUPLICATE_NEWER_TRANSCRIPT_ID,
    ),
    cwd,
    timestamp: fixture.timestamp,
    branch,
    modifiedAtMs: fixture.nowMs,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(fixture.homeDir),
    nowMs: fixture.nowMs,
    productScopeRoot: fixture.productScopeRoot,
    fs: fixture.fs,
    locator: new MemoryTranscriptLocator(fixture.fs),
    query: agentSearchQueryFromOptions({ branch, contains }),
  });

  callback({ results, sessionId, olderSourcePath });
}

export function withAgentSearchDefaultQueryEvidence(
  callback: (evidence: { readonly query: AgentSearchQuery }) => void,
): void {
  callback({ query: agentSearchQueryFromOptions({}) });
}

export async function withAgentSearchAllScopedSessionsEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly codexSessionId: string;
    readonly claudeSessionId: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.COMPLIANCE_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.COMPLIANCE_PRODUCT_SCOPE_ROOT,
  );
  const foreignProductRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.COMPLIANCE_FOREIGN_ROOT,
  );
  const codexCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.COMPLIANCE_CODEX_CWD,
  );
  const claudeCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.COMPLIANCE_CLAUDE_CWD,
  );
  const foreignCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(foreignProductRoot),
    SEARCH_SAMPLE.COMPLIANCE_FOREIGN_CWD,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.COMPLIANCE_NOW_MS);
  const recentOffsetMs = sampleAgentResumeValue(
    arbitraryAgentResumeRecentOffsetMs(),
    SEARCH_SAMPLE.COMPLIANCE_RECENT_OFFSET_MS,
  );
  const timestamp = new Date(nowMs - recentOffsetMs).toISOString();
  const codexSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.COMPLIANCE_CODEX_SESSION_ID,
  );
  const claudeSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.COMPLIANCE_CLAUDE_SESSION_ID,
  );
  const staleSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.COMPLIANCE_STALE_SESSION_ID,
  );
  const foreignSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.COMPLIANCE_FOREIGN_SESSION_ID,
  );

  writeCodexTranscriptFile(fs, homeDir, { sessionId: codexSessionId, cwd: codexCwd, timestamp, modifiedAtMs: nowMs });
  writeClaudeProjectTranscriptFile(fs, homeDir, {
    sessionId: claudeSessionId,
    cwd: claudeCwd,
    timestamp,
    modifiedAtMs: nowMs - recentOffsetMs,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: staleSessionId,
    cwd: codexCwd,
    timestamp: new Date(0).toISOString(),
    modifiedAtMs: 0,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: foreignSessionId,
    cwd: foreignCwd,
    timestamp,
    modifiedAtMs: nowMs,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({}),
  });

  callback({ results, codexSessionId, claudeSessionId });
}

export async function withAgentSearchSelectedKindEvidence(
  callback: (evidence: { readonly results: readonly AgentSearchResult[]; readonly codexSessionId: string }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.AGENT_ONLY_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.AGENT_ONLY_PRODUCT_SCOPE_ROOT,
  );
  const codexCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.AGENT_ONLY_CODEX_CWD,
  );
  const claudeCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.AGENT_ONLY_CLAUDE_CWD,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.AGENT_ONLY_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const codexSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.AGENT_ONLY_CODEX_SESSION_ID,
  );
  const claudeSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.AGENT_ONLY_CLAUDE_SESSION_ID,
  );

  writeCodexTranscriptFile(fs, homeDir, { sessionId: codexSessionId, cwd: codexCwd, timestamp, modifiedAtMs: nowMs });
  writeClaudeProjectTranscriptFile(fs, homeDir, {
    sessionId: claudeSessionId,
    cwd: claudeCwd,
    timestamp,
    modifiedAtMs: nowMs,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ agent: AGENT_SESSION_KIND.CODEX }),
  });

  callback({ results, codexSessionId });
}

export async function withAgentSearchSelectorIntersectionEvidence(
  callback: (evidence: {
    readonly agentAndContent: readonly AgentSearchResult[];
    readonly sessionAndBranch: readonly AgentSearchResult[];
    readonly codexWithLiteral: string;
    readonly sessionRightBranch: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.SELECTOR_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.SELECTOR_PRODUCT_SCOPE_ROOT,
  );
  const cwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(productScopeRoot), SEARCH_SAMPLE.SELECTOR_CWD);
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.SELECTOR_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const matchingLiteral = sampleAgentResumeValue(arbitraryDomainLiteral(), SEARCH_SAMPLE.MATCHING_LITERAL);
  const otherLiteral = sampleAgentResumeValue(arbitraryDomainLiteral(), SEARCH_SAMPLE.OTHER_LITERAL);
  const targetBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.TARGET_BRANCH);
  const otherBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.OTHER_BRANCH);
  const codexWithoutLiteral = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.CODEX_WITHOUT_LITERAL);
  const codexWithLiteral = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.CODEX_WITH_LITERAL);
  const sessionWrongBranch = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.SESSION_WRONG_BRANCH);
  const sessionRightBranch = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.SESSION_RIGHT_BRANCH);

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: codexWithoutLiteral,
    cwd,
    timestamp,
    marker: otherLiteral,
    modifiedAtMs: nowMs,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: codexWithLiteral,
    cwd,
    timestamp,
    marker: matchingLiteral,
    modifiedAtMs: nowMs - 1,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: sessionWrongBranch,
    cwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs - 2,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: sessionRightBranch,
    cwd,
    timestamp,
    branch: targetBranch,
    modifiedAtMs: nowMs - 3,
  });

  const agentAndContent = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ agent: AGENT_SESSION_KIND.CODEX, contains: matchingLiteral }),
  });
  const sessionAndBranch = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ sessionId: sessionRightBranch, branch: targetBranch }),
  });

  callback({ agentAndContent, sessionAndBranch, codexWithLiteral, sessionRightBranch });
}

export async function withAgentSearchDefaultLimitEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly matchingSessionIds: readonly string[];
  }) => void,
): Promise<void> {
  const fixture = searchFixture();
  const cwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(fixture.productScopeRoot), 2);
  const pickupId = sampleAgentResumeValue(arbitraryDomainLiteral(), 4);
  const marker = pickupIdSearchLiteral(pickupId);
  const sessionCount = AGENT_SEARCH_DEFAULT_LIMIT + 1;
  const matchingSessionIds = Array.from(
    { length: sessionCount },
    (_value, index) => sampleAgentResumeValue(arbitraryAgentSessionId(), 10 + index),
  );

  for (const [index, sessionId] of matchingSessionIds.entries()) {
    const modifiedAtMs = fixture.nowMs - index;
    writeCodexTranscriptFile(fixture.fs, fixture.homeDir, {
      sessionId,
      cwd,
      timestamp: new Date(modifiedAtMs).toISOString(),
      marker,
      modifiedAtMs,
    });
  }

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(fixture.homeDir),
    nowMs: fixture.nowMs,
    productScopeRoot: fixture.productScopeRoot,
    fs: fixture.fs,
    locator: new MemoryTranscriptLocator(fixture.fs),
    query: agentSearchQueryFromOptions({ pickupId }),
  });

  callback({ results, matchingSessionIds });
}

export async function withAgentSearchExclusionEvidence(
  callback: (evidence: { readonly results: readonly AgentSearchResult[]; readonly includedSessionId: string }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.EXCLUSION_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.EXCLUSION_PRODUCT_SCOPE_ROOT,
  );
  const foreignProductRoot = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.EXCLUSION_FOREIGN_ROOT);
  const cwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(productScopeRoot), SEARCH_SAMPLE.EXCLUSION_CWD);
  const foreignCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(foreignProductRoot),
    SEARCH_SAMPLE.EXCLUSION_FOREIGN_CWD,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.EXCLUSION_NOW_MS);
  const recentOffsetMs = sampleAgentResumeValue(
    arbitraryAgentResumeRecentOffsetMs(),
    SEARCH_SAMPLE.EXCLUSION_RECENT_OFFSET_MS,
  );
  const pickupId = sampleAgentResumeValue(arbitraryDomainLiteral(), SEARCH_SAMPLE.EXCLUSION_PICKUP_ID);
  const marker = pickupIdSearchLiteral(pickupId);
  const includedSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.EXCLUSION_INCLUDED_SESSION_ID,
  );
  const subagentSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.EXCLUSION_SUBAGENT_SESSION_ID,
  );
  const staleSessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.EXCLUSION_STALE_SESSION_ID);
  const foreignSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.EXCLUSION_FOREIGN_SESSION_ID,
  );
  const handoffSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.EXCLUSION_HANDOFF_SESSION_ID,
  );
  const recentTimestamp = new Date(nowMs - recentOffsetMs).toISOString();

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: includedSessionId,
    cwd,
    timestamp: recentTimestamp,
    marker,
    modifiedAtMs: nowMs - recentOffsetMs,
  });
  writeCodexSubagentTranscriptFile(fs, homeDir, {
    sessionId: subagentSessionId,
    cwd,
    timestamp: recentTimestamp,
    marker,
    modifiedAtMs: nowMs - recentOffsetMs,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: staleSessionId,
    cwd,
    timestamp: new Date(0).toISOString(),
    marker,
    modifiedAtMs: 0,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: foreignSessionId,
    cwd: foreignCwd,
    timestamp: recentTimestamp,
    marker,
    modifiedAtMs: nowMs - recentOffsetMs,
  });
  fs.writeFile(
    join(
      productScopeRoot,
      STATE_STORE_SCOPE_PATH.SPX_DIR,
      STATE_STORE_SCOPE_PATH.SESSIONS_SCOPE,
      DEFAULT_CONFIG.sessions.statusDirs.doing,
      agentSessionJsonlName(handoffSessionId),
    ),
    `${codexTranscript({ sessionId: handoffSessionId, cwd, timestamp: recentTimestamp })}\n${marker}`,
    nowMs - recentOffsetMs,
  );

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ pickupId }),
  });

  callback({ results, includedSessionId });
}

export async function withAgentSearchBranchExistenceEvidence(
  callback: (evidence: {
    readonly observedBranches: readonly string[];
    readonly results: readonly unknown[];
    readonly targetBranch: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.BRANCH_ONLY_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_ONLY_PRODUCT_SCOPE_ROOT,
  );
  const cwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(productScopeRoot), SEARCH_SAMPLE.BRANCH_ONLY_CWD);
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.BRANCH_ONLY_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const targetBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_ONLY_TARGET_BRANCH);
  const otherBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_ONLY_OTHER_BRANCH);
  const sessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.BRANCH_ONLY_SESSION_ID);

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId,
    cwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs,
  });

  const stdout: string[] = [];
  const stderr: string[] = [];
  const observedExistingBranches: string[] = [];
  const program = createCliProgram({
    domains: [
      createAgentDomain({
        searchDeps: {
          fs,
          locator: new MemoryTranscriptLocator(fs),
          agentHomeDirs: () => agentHomeDirsFromHomeDir(homeDir),
          nowMs: () => nowMs,
          resolveProductScopeRoot: async () => ({ productScopeRoot, worktreeRoot: productScopeRoot }),
          resolveBranchAssociatedWorktreeRoots: async (_cwd, branch) => {
            observedExistingBranches.push(branch);
            return [];
          },
        },
      }),
    ],
    processCwd: () => cwd,
    writeStdout: (output) => stdout.push(output),
    writeStderr: (output) => stderr.push(output),
  });

  await program.parseAsync([
    AGENT_CLI.commandName,
    AGENT_CLI.searchCommandName,
    AGENT_CLI.flags.branch,
    targetBranch,
    AGENT_CLI.flags.json,
  ], { from: SPX_COMMANDER_PARSE_SOURCE });

  callback({
    observedBranches: observedExistingBranches,
    results: JSON.parse(stdout.join("")) as readonly unknown[],
    targetBranch,
  });
}

export async function withAgentSearchMetadataBranchEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly wrongBranchResults: readonly AgentSearchResult[];
    readonly sessionId: string;
    readonly claudeSessionId: string;
    readonly foreignSessionId: string;
    readonly cwd: string;
    readonly claudeCwd: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.BRANCH_METADATA_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_METADATA_PRODUCT_SCOPE_ROOT,
  );
  const cwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.BRANCH_METADATA_CWD,
  );
  const foreignRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_METADATA_FOREIGN_ROOT,
  );
  const foreignCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(foreignRoot),
    SEARCH_SAMPLE.BRANCH_METADATA_FOREIGN_CWD,
  );
  const claudeCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.BRANCH_METADATA_CLAUDE_CWD,
  );
  const subagentCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.BRANCH_METADATA_SUBAGENT_CWD,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.BRANCH_METADATA_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const targetBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_METADATA_TARGET_BRANCH);
  const otherBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_METADATA_OTHER_BRANCH);
  const sessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.BRANCH_METADATA_SESSION_ID);
  const claudeSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_METADATA_CLAUDE_SESSION_ID,
  );
  const subagentTranscriptId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_METADATA_SUBAGENT_TRANSCRIPT_ID,
  );
  const foreignSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_METADATA_FOREIGN_SESSION_ID,
  );

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId,
    cwd,
    timestamp,
    branch: targetBranch,
    modifiedAtMs: nowMs,
  });
  writeClaudeProjectTranscriptFile(fs, homeDir, {
    sessionId: claudeSessionId,
    cwd: claudeCwd,
    timestamp,
    branch: targetBranch,
    modifiedAtMs: nowMs - 3,
  });
  writeCodexSubagentTranscriptFile(fs, homeDir, {
    sessionId,
    transcriptId: subagentTranscriptId,
    cwd: subagentCwd,
    timestamp,
    branch: targetBranch,
    modifiedAtMs: nowMs - 2,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: foreignSessionId,
    cwd: foreignCwd,
    timestamp,
    branch: targetBranch,
    modifiedAtMs: nowMs - 1,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    branchAssociatedWorktreeRoots: [],
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ branch: targetBranch }),
  });
  const wrongBranchResults = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    branchAssociatedWorktreeRoots: [],
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ branch: otherBranch }),
  });

  callback({ results, wrongBranchResults, sessionId, claudeSessionId, foreignSessionId, cwd, claudeCwd });
}

export async function withAgentSearchStaleMetadataEvidence(
  callback: (evidence: { readonly results: readonly AgentSearchResult[] }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.BRANCH_METADATA_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_METADATA_PRODUCT_SCOPE_ROOT,
  );
  const cwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.BRANCH_METADATA_CWD,
  );
  const foreignRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_METADATA_FOREIGN_ROOT,
  );
  const foreignCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(foreignRoot),
    SEARCH_SAMPLE.BRANCH_METADATA_FOREIGN_CWD,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.BRANCH_METADATA_NOW_MS);
  const targetBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_METADATA_TARGET_BRANCH);
  const otherBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_METADATA_OTHER_BRANCH);
  const sessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_METADATA_DUPLICATE_SESSION_ID,
  );

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId,
    transcriptId: sampleAgentResumeValue(
      arbitraryAgentSessionId(),
      SEARCH_SAMPLE.BRANCH_METADATA_DUPLICATE_OLDER_TRANSCRIPT_ID,
    ),
    cwd,
    timestamp: new Date(nowMs - 1).toISOString(),
    branch: targetBranch,
    modifiedAtMs: nowMs - 1,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId,
    transcriptId: sampleAgentResumeValue(
      arbitraryAgentSessionId(),
      SEARCH_SAMPLE.BRANCH_METADATA_DUPLICATE_NEWER_TRANSCRIPT_ID,
    ),
    cwd: foreignCwd,
    timestamp: new Date(nowMs).toISOString(),
    branch: otherBranch,
    modifiedAtMs: nowMs,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    branchAssociatedWorktreeRoots: [],
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ branch: targetBranch }),
  });

  callback({ results });
}

export async function withAgentSearchWorktreeRootEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly missingRootResults: readonly AgentSearchResult[];
    readonly sessionId: string;
    readonly cwd: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.BRANCH_ROOT_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_ROOT_PRODUCT_SCOPE_ROOT,
  );
  const branchAssociatedRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_ROOT_ASSOCIATED_ROOT,
  );
  const cwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(branchAssociatedRoot),
    SEARCH_SAMPLE.BRANCH_ROOT_ASSOCIATED_CWD,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.BRANCH_ROOT_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const targetBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_ROOT_TARGET_BRANCH);
  const otherBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_ROOT_OTHER_BRANCH);
  const sessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.BRANCH_ROOT_SESSION_ID);

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId,
    cwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    branchAssociatedWorktreeRoots: [branchAssociatedRoot],
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ branch: targetBranch }),
  });
  const missingRootResults = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    branchAssociatedWorktreeRoots: [],
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ branch: targetBranch }),
  });

  callback({ results, missingRootResults, sessionId, cwd });
}

export async function withAgentSearchSubagentMetadataEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly sessionId: string;
    readonly evidenceCwd: string;
    readonly parentSourcePath: string;
    readonly subagentTranscriptId: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.BRANCH_SUBAGENT_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_PRODUCT_SCOPE_ROOT,
  );
  const cwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(productScopeRoot), SEARCH_SAMPLE.BRANCH_SUBAGENT_CWD);
  const evidenceCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_EVIDENCE_CWD,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.BRANCH_SUBAGENT_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const targetBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_SUBAGENT_TARGET_BRANCH);
  const otherBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_SUBAGENT_OTHER_BRANCH);
  const sessionId = sampleAgentResumeValue(arbitraryAgentSessionId(), SEARCH_SAMPLE.BRANCH_SUBAGENT_SESSION_ID);
  const subagentTranscriptId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_TRANSCRIPT_ID,
  );

  const parentSourcePath = writeCodexTranscriptFile(fs, homeDir, {
    sessionId,
    cwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs - 1,
  });
  writeCodexSubagentTranscriptFile(fs, homeDir, {
    sessionId,
    transcriptId: subagentTranscriptId,
    cwd: evidenceCwd,
    timestamp,
    branch: targetBranch,
    modifiedAtMs: nowMs,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ branch: targetBranch }),
  });

  callback({ results, sessionId, evidenceCwd, parentSourcePath, subagentTranscriptId });
}

export async function withAgentSearchSubagentCommandEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly sessionId: string;
    readonly evidenceCwd: string;
    readonly parentSourcePath: string;
    readonly subagentTranscriptId: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.BRANCH_SUBAGENT_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_PRODUCT_SCOPE_ROOT,
  );
  const cwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_COMMAND_CWD,
  );
  const evidenceCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_COMMAND_EVIDENCE_CWD,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.BRANCH_SUBAGENT_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const targetBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_SUBAGENT_TARGET_BRANCH);
  const otherBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_SUBAGENT_OTHER_BRANCH);
  const sessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_COMMAND_SESSION_ID,
  );
  const subagentTranscriptId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_COMMAND_TRANSCRIPT_ID,
  );

  const parentSourcePath = writeCodexTranscriptFile(fs, homeDir, {
    sessionId,
    cwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs - 1,
  });
  writeCodexSubagentTranscriptFile(fs, homeDir, {
    sessionId,
    transcriptId: subagentTranscriptId,
    cwd: evidenceCwd,
    timestamp,
    branch: otherBranch,
    marker: codexExecCommandRows(agentSearchSwitchCommand(targetBranch)),
    modifiedAtMs: nowMs,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ branch: targetBranch }),
  });

  callback({ results, sessionId, evidenceCwd, parentSourcePath, subagentTranscriptId });
}

export async function withAgentSearchSubagentScopeEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly sessionId: string;
    readonly evidenceCwd: string;
    readonly parentSourcePath: string;
    readonly subagentTranscriptId: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.BRANCH_SUBAGENT_HOME_DIR);
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_PRODUCT_SCOPE_ROOT,
  );
  const foreignRoot = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), SEARCH_SAMPLE.FOREIGN_PRODUCT_ROOT);
  const parentCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(foreignRoot),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_SCOPED_PARENT_CWD,
  );
  const evidenceCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_SCOPED_EVIDENCE_CWD,
  );
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.BRANCH_SUBAGENT_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const targetBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_SUBAGENT_TARGET_BRANCH);
  const otherBranch = sampleAgentResumeValue(arbitraryAgentBranch(), SEARCH_SAMPLE.BRANCH_SUBAGENT_OTHER_BRANCH);
  const sessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_SCOPED_SESSION_ID,
  );
  const subagentTranscriptId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.BRANCH_SUBAGENT_SCOPED_TRANSCRIPT_ID,
  );

  const parentSourcePath = writeCodexTranscriptFile(fs, homeDir, {
    sessionId,
    cwd: parentCwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs - 1,
  });
  writeCodexSubagentTranscriptFile(fs, homeDir, {
    sessionId,
    transcriptId: subagentTranscriptId,
    cwd: evidenceCwd,
    timestamp,
    branch: targetBranch,
    modifiedAtMs: nowMs,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ branch: targetBranch }),
  });

  callback({ results, sessionId, evidenceCwd, parentSourcePath, subagentTranscriptId });
}

export async function withAgentSearchOlderBranchEvidence(
  callback: (evidence: {
    readonly results: readonly AgentSearchResult[];
    readonly commandSessionId: string;
    readonly parentSessionId: string;
    readonly outsideSessionId: string;
    readonly futureSessionId: string;
    readonly cwd: string;
    readonly subagentCwd: string;
    readonly parentSourcePath: string;
    readonly nowMs: number;
    readonly otherBranch: string;
  }) => void,
): Promise<void> {
  const fs = new MemoryAgentSessionFileSystem();
  const homeDir = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_HOME_DIR,
  );
  const productScopeRoot = sampleAgentResumeValue(
    arbitraryAgentWorktreeRoot(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_PRODUCT_SCOPE_ROOT,
  );
  const cwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_CWD,
  );
  const subagentCwd = sampleAgentResumeValue(
    arbitraryAgentSessionCwd(productScopeRoot),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_SUBAGENT_CWD,
  );
  const outsideCwd = join(homeDir, "outside-product");
  const nowMs = sampleAgentResumeValue(arbitraryAgentResumeNowMs(), SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_NOW_MS);
  const timestamp = new Date(nowMs).toISOString();
  const staleTimestamp = new Date(0).toISOString();
  const targetBranch = sampleAgentResumeValue(
    arbitraryAgentBranch(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_TARGET_BRANCH,
  );
  const otherBranch = sampleAgentResumeValue(
    arbitraryAgentBranch(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_OTHER_BRANCH,
  );
  const commandSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_COMMAND_SESSION_ID,
  );
  const commandTranscriptId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_COMMAND_TRANSCRIPT_ID,
  );
  const parentSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_PARENT_SESSION_ID,
  );
  const subagentTranscriptId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_SUBAGENT_TRANSCRIPT_ID,
  );
  const outsideSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_OUTSIDE_SESSION_ID,
  );
  const outsideTranscriptId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_OUTSIDE_TRANSCRIPT_ID,
  );
  const futureSessionId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_FUTURE_SESSION_ID,
  );
  const futureTranscriptId = sampleAgentResumeValue(
    arbitraryAgentSessionId(),
    SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_FUTURE_TRANSCRIPT_ID,
  );

  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: commandSessionId,
    cwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: commandSessionId,
    transcriptId: commandTranscriptId,
    cwd,
    timestamp: staleTimestamp,
    branch: otherBranch,
    marker: codexExecCommandRows(agentSearchSwitchCommand(targetBranch)),
    modifiedAtMs: 0,
  });
  writeCodexSubagentTranscriptFile(fs, homeDir, {
    sessionId: commandSessionId,
    transcriptId: sampleAgentResumeValue(
      arbitraryAgentSessionId(),
      SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_COMMAND_SUBAGENT_TRANSCRIPT_ID,
    ),
    cwd: subagentCwd,
    timestamp: staleTimestamp,
    branch: targetBranch,
    modifiedAtMs: 0,
  });
  const parentSourcePath = writeCodexTranscriptFile(fs, homeDir, {
    sessionId: parentSessionId,
    cwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs - 1,
  });
  writeCodexSubagentTranscriptFile(fs, homeDir, {
    sessionId: parentSessionId,
    transcriptId: subagentTranscriptId,
    cwd: subagentCwd,
    timestamp: staleTimestamp,
    branch: targetBranch,
    modifiedAtMs: 0,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: outsideSessionId,
    cwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs - 2,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: outsideSessionId,
    transcriptId: outsideTranscriptId,
    cwd: outsideCwd,
    timestamp: staleTimestamp,
    branch: otherBranch,
    marker: codexExecCommandRows(agentSearchSwitchCommand(targetBranch)),
    modifiedAtMs: 0,
  });
  writeCodexSubagentTranscriptFile(fs, homeDir, {
    sessionId: outsideSessionId,
    transcriptId: sampleAgentResumeValue(
      arbitraryAgentSessionId(),
      SEARCH_SAMPLE.STALE_BRANCH_EVIDENCE_OUTSIDE_SUBAGENT_TRANSCRIPT_ID,
    ),
    cwd: outsideCwd,
    timestamp: staleTimestamp,
    branch: targetBranch,
    modifiedAtMs: 0,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: futureSessionId,
    cwd,
    timestamp,
    branch: otherBranch,
    modifiedAtMs: nowMs - 3,
  });
  writeCodexTranscriptFile(fs, homeDir, {
    sessionId: futureSessionId,
    transcriptId: futureTranscriptId,
    cwd,
    timestamp,
    branch: otherBranch,
    marker: codexExecCommandRows(agentSearchSwitchCommand(targetBranch)),
    modifiedAtMs: nowMs + 1,
  });

  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(homeDir),
    nowMs,
    productScopeRoot,
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ branch: targetBranch }),
  });

  callback({
    results,
    commandSessionId,
    parentSessionId,
    outsideSessionId,
    futureSessionId,
    cwd,
    subagentCwd,
    parentSourcePath,
    nowMs,
    otherBranch,
  });
}

function codexExecCommandRows(command: string): string {
  return [
    codexExecFunctionCallRow(command),
    codexExecFunctionCallOutputRow(0),
  ].join("\n");
}

function failedCodexExecCommandRows(command: string): string {
  return [
    codexExecFunctionCallRow(command),
    codexExecFunctionCallOutputRow(1),
  ].join("\n");
}

function unknownCodexExecCommandRows(command: string): string {
  return [
    codexExecFunctionCallRow(command),
    codexExecFunctionCallOutputWithoutExitCodeRow(),
  ].join("\n");
}

function codexExecFunctionCallRow(command: string): string {
  return JSON.stringify({
    [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_SESSION_ROW_TYPE.CODEX_RESPONSE_ITEM,
    [AGENT_SESSION_JSON_FIELDS.PAYLOAD]: {
      [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_TRANSCRIPT_PAYLOAD_TYPE.FUNCTION_CALL,
      [AGENT_SESSION_JSON_FIELDS.NAME]: AGENT_TRANSCRIPT_TOOL_NAME.CODEX_EXEC_COMMAND,
      [AGENT_SESSION_JSON_FIELDS.CALL_ID]: AGENT_SEARCH_TRANSCRIPT_COMMAND_SAMPLE.CODEX_CALL_ID,
      [AGENT_SESSION_JSON_FIELDS.ARGUMENTS]: JSON.stringify({
        [AGENT_SESSION_JSON_FIELDS.CMD]: command,
      }),
    },
  });
}

function codexExecFunctionCallOutputRow(exitCode: number): string {
  return JSON.stringify({
    [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_SESSION_ROW_TYPE.CODEX_RESPONSE_ITEM,
    [AGENT_SESSION_JSON_FIELDS.PAYLOAD]: {
      [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_TRANSCRIPT_PAYLOAD_TYPE.FUNCTION_CALL_OUTPUT,
      [AGENT_SESSION_JSON_FIELDS.CALL_ID]: AGENT_SEARCH_TRANSCRIPT_COMMAND_SAMPLE.CODEX_CALL_ID,
      [AGENT_SESSION_JSON_FIELDS.OUTPUT]: `${AGENT_TRANSCRIPT_CODEX_OUTPUT.PROCESS_EXITED_WITH_CODE} ${exitCode}`,
    },
  });
}

function codexExecFunctionCallOutputWithoutExitCodeRow(): string {
  return JSON.stringify({
    [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_SESSION_ROW_TYPE.CODEX_RESPONSE_ITEM,
    [AGENT_SESSION_JSON_FIELDS.PAYLOAD]: {
      [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_TRANSCRIPT_PAYLOAD_TYPE.FUNCTION_CALL_OUTPUT,
      [AGENT_SESSION_JSON_FIELDS.CALL_ID]: AGENT_SEARCH_TRANSCRIPT_COMMAND_SAMPLE.CODEX_CALL_ID,
    },
  });
}

function claudeBashCommandRows(command: string): string {
  return [
    claudeBashToolUseRow(command),
    claudeBashToolResultRow(false),
  ].join("\n");
}

function failedClaudeBashCommandRows(command: string): string {
  return [
    claudeBashToolUseRow(command),
    claudeBashToolResultRow(true),
  ].join("\n");
}

function unknownClaudeBashCommandRows(command: string): string {
  return [
    claudeBashToolUseRow(command),
    claudeBashToolResultWithoutStatusRow(),
  ].join("\n");
}

function claudeBashToolUseRow(command: string): string {
  return JSON.stringify({
    [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_SESSION_ROW_TYPE.CLAUDE_ASSISTANT,
    [AGENT_SESSION_JSON_FIELDS.MESSAGE]: {
      [AGENT_SESSION_JSON_FIELDS.CONTENT]: [
        {
          [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_TRANSCRIPT_CONTENT_TYPE.TOOL_USE,
          [AGENT_SESSION_JSON_FIELDS.ID]: AGENT_SEARCH_TRANSCRIPT_COMMAND_SAMPLE.CLAUDE_TOOL_USE_ID,
          [AGENT_SESSION_JSON_FIELDS.NAME]: AGENT_TRANSCRIPT_TOOL_NAME.CLAUDE_BASH,
          [AGENT_SESSION_JSON_FIELDS.INPUT]: {
            [AGENT_SESSION_JSON_FIELDS.COMMAND]: command,
          },
        },
      ],
    },
  });
}

function claudeBashToolResultRow(isError: boolean): string {
  return JSON.stringify({
    [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_SESSION_ROW_TYPE.CLAUDE_USER,
    [AGENT_SESSION_JSON_FIELDS.MESSAGE]: {
      [AGENT_SESSION_JSON_FIELDS.CONTENT]: [
        {
          [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_TRANSCRIPT_CONTENT_TYPE.TOOL_RESULT,
          [AGENT_SESSION_JSON_FIELDS.TOOL_USE_ID]: AGENT_SEARCH_TRANSCRIPT_COMMAND_SAMPLE.CLAUDE_TOOL_USE_ID,
          [AGENT_SESSION_JSON_FIELDS.IS_ERROR]: isError,
        },
      ],
    },
  });
}

function claudeBashToolResultWithoutStatusRow(): string {
  return JSON.stringify({
    [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_SESSION_ROW_TYPE.CLAUDE_USER,
    [AGENT_SESSION_JSON_FIELDS.MESSAGE]: {
      [AGENT_SESSION_JSON_FIELDS.CONTENT]: [
        {
          [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_TRANSCRIPT_CONTENT_TYPE.TOOL_RESULT,
          [AGENT_SESSION_JSON_FIELDS.TOOL_USE_ID]: AGENT_SEARCH_TRANSCRIPT_COMMAND_SAMPLE.CLAUDE_TOOL_USE_ID,
        },
      ],
    },
  });
}

/**
 * The moving-session store: the drawn session plus the decoy and wholly foreign
 * sessions it is distinguished from, searched under one query. Returns the store
 * and its observations; every predicate belongs to the calling test.
 */
export interface MovingSessionSearchObservation {
  readonly results: readonly AgentSearchResult[];
  readonly fs: MemoryAgentSessionFileSystem;
  readonly locator: MemoryTranscriptLocator;
  readonly sessionPath: string;
  readonly decoyPath: string;
  readonly foreignOnlyPath: string;
  readonly outOfScopeBranchPath: string;
}

export async function searchMovingSessionStore(
  scenario: GeneratedMovingSessionScenario,
  query: AgentSearchQueryOptions = {},
): Promise<MovingSessionSearchObservation> {
  const fs = new MemoryAgentSessionFileSystem();
  const sessionPath = writeClaudeMultiRecordTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.sessionId,
    records: scenario.records,
    modifiedAtMs: scenario.nowMs,
    marker: scenario.contentNeedle,
  });
  const decoyPath = writeClaudeMultiRecordTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.decoySessionId,
    records: scenario.decoyRecords,
    modifiedAtMs: scenario.nowMs,
  });
  const foreignOnlyPath = writeClaudeMultiRecordTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.foreignOnlySessionId,
    records: scenario.foreignOnlyRecords,
    modifiedAtMs: scenario.nowMs,
  });

  const outOfScopeBranchPath = writeClaudeMultiRecordTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.outOfScopeBranchSessionId,
    records: scenario.outOfScopeBranchRecords,
    modifiedAtMs: scenario.nowMs,
  });

  const locator = new MemoryTranscriptLocator(fs);
  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(scenario.homeDir),
    nowMs: scenario.nowMs,
    productScopeRoot: scenario.productScopeRoot,
    branchAssociatedWorktreeRoots: [],
    fs,
    locator,
    query: agentSearchQueryFromOptions(query),
  });

  return { results, fs, locator, sessionPath, decoyPath, foreignOnlyPath, outOfScopeBranchPath };
}

export interface SessionIdentitySearchObservation {
  readonly results: readonly AgentSearchResult[];
  readonly fs: MemoryAgentSessionFileSystem;
  readonly locator: MemoryTranscriptLocator;
  readonly storeRoot: string;
  readonly targetPath: string;
  /** Every transcript path the store holds; a read of any other path was composed, not listed or located. */
  readonly storedPaths: readonly string[];
  /** The project directories holding those transcripts. */
  readonly projectDirs: readonly string[];
}

/** Writes one session's transcript where the scenario's agent files it, and returns that path. */
function writeSessionIdentityTranscript(
  fs: MemoryAgentSessionFileSystem,
  scenario: GeneratedSessionIdentityScenario,
  sessionId: string,
  records: ClaudeTranscriptRecords,
): string {
  const [opening] = records;
  switch (scenario.agent) {
    case AGENT_SESSION_KIND.CLAUDE_CODE:
      return writeClaudeMultiRecordTranscriptFile(fs, scenario.homeDir, {
        sessionId,
        records,
        modifiedAtMs: scenario.nowMs,
      });
    case AGENT_SESSION_KIND.CODEX:
      return writeCodexTranscriptFile(fs, scenario.homeDir, {
        sessionId,
        cwd: opening.cwd,
        timestamp: opening.timestamp,
        modifiedAtMs: scenario.nowMs,
      });
    case AGENT_SESSION_KIND.PI: {
      const path = piTranscriptPath(scenario.homeDir, agentSessionJsonlName(sessionId));
      fs.writeFile(path, piTranscript({ sessionId, cwd: opening.cwd, timestamp: opening.timestamp }), scenario.nowMs);
      return path;
    }
  }
}

/** The root of the store the scenario's agent files its transcripts under. */
function sessionIdentityStoreRoot(scenario: GeneratedSessionIdentityScenario): string {
  const homes = agentHomeDirsFromHomeDir(scenario.homeDir);
  switch (scenario.agent) {
    case AGENT_SESSION_KIND.CLAUDE_CODE:
      return claudeCodeSessionStoreDir(homes.claudeCode);
    case AGENT_SESSION_KIND.CODEX:
      return codexSessionStoreDir(homes.codex);
    case AGENT_SESSION_KIND.PI:
      return piSessionStoreDir(homes.piAgent, homes.piSessions);
  }
}

/**
 * The located session beside decoys, filed where the scenario's agent keeps transcripts: under a
 * foreign project directory for Claude Code, and directly under the store for Codex and Pi.
 */
export async function searchSessionIdentityStore(
  scenario: GeneratedSessionIdentityScenario,
  query: AgentSearchQueryOptions,
): Promise<SessionIdentitySearchObservation> {
  const fs = new MemoryAgentSessionFileSystem();
  const targetPath = writeSessionIdentityTranscript(fs, scenario, scenario.sessionId, scenario.records);
  const productDecoyPath = writeSessionIdentityTranscript(
    fs,
    scenario,
    scenario.productDecoySessionId,
    scenario.productDecoyRecords,
  );
  const foreignDecoyPath = writeSessionIdentityTranscript(
    fs,
    scenario,
    scenario.foreignDecoySessionId,
    scenario.foreignDecoyRecords,
  );

  const locator = new MemoryTranscriptLocator(fs);
  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(scenario.homeDir),
    nowMs: scenario.nowMs,
    productScopeRoot: scenario.productScopeRoot,
    branchAssociatedWorktreeRoots: [],
    fs,
    locator,
    query: agentSearchQueryFromOptions(query),
  });

  const storedPaths = [targetPath, productDecoyPath, foreignDecoyPath];
  return {
    results,
    fs,
    locator,
    storeRoot: sessionIdentityStoreRoot(scenario),
    targetPath,
    storedPaths,
    projectDirs: scenario.agent === AGENT_SESSION_KIND.CLAUDE_CODE ? storedPaths.map((path) => dirname(path)) : [],
  };
}

export interface CodexBranchEvidenceObservation {
  readonly results: readonly AgentSearchResult[];
  readonly fs: MemoryAgentSessionFileSystem;
  readonly locator: MemoryTranscriptLocator;
  readonly parentPath: string;
  readonly hitPath: string;
  readonly missPath: string;
}

/** A Codex parent and two subagents, one naming the branch only inside an accepted command. */
export async function searchCodexBranchEvidenceStore(
  scenario: GeneratedCodexBranchEvidenceScenario,
): Promise<CodexBranchEvidenceObservation> {
  const fs = new MemoryAgentSessionFileSystem();
  const timestamp = new Date(scenario.nowMs).toISOString();
  const parentPath = writeCodexTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.parentSessionId,
    cwd: scenario.parentCwd,
    timestamp,
    branch: scenario.otherBranch,
    modifiedAtMs: scenario.nowMs - 2,
  });
  const hitPath = writeCodexSubagentTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.parentSessionId,
    transcriptId: scenario.hitTranscriptId,
    cwd: scenario.hitCwd,
    timestamp,
    branch: scenario.otherBranch,
    marker: codexExecCommandRows(agentSearchSwitchCommand(scenario.targetBranch)),
    modifiedAtMs: scenario.nowMs - 1,
  });
  const missPath = writeCodexSubagentTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.parentSessionId,
    transcriptId: scenario.missTranscriptId,
    cwd: scenario.missCwd,
    timestamp,
    branch: scenario.otherBranch,
    modifiedAtMs: scenario.nowMs,
  });

  const locator = new MemoryTranscriptLocator(fs);
  const results = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(scenario.homeDir),
    nowMs: scenario.nowMs,
    productScopeRoot: scenario.productScopeRoot,
    branchAssociatedWorktreeRoots: [],
    fs,
    locator,
    query: agentSearchQueryFromOptions({ branch: scenario.targetBranch }),
  });

  return { results, fs, locator, parentPath, hitPath, missPath };
}

/** The two-session since-window store searched under one reach window. */
export async function searchSinceWindowStore(
  scenario: GeneratedSinceWindowScenario,
  query: AgentSearchQueryOptions,
): Promise<readonly AgentSearchResult[]> {
  const fs = new MemoryAgentSessionFileSystem();
  writeClaudeProjectTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.insideSessionId,
    cwd: scenario.insideCwd,
    timestamp: new Date(scenario.insideContentTimestampMs).toISOString(),
    branch: scenario.branch,
    modifiedAtMs: scenario.insideModifiedAtMs,
  });
  writeClaudeProjectTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.outsideSessionId,
    cwd: scenario.outsideCwd,
    timestamp: new Date(scenario.outsideContentTimestampMs).toISOString(),
    branch: scenario.branch,
    modifiedAtMs: scenario.outsideModifiedAtMs,
  });

  return searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(scenario.homeDir),
    nowMs: scenario.nowMs,
    productScopeRoot: scenario.productScopeRoot,
    branchAssociatedWorktreeRoots: [],
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions(query),
  });
}

/** One session offered to both consumers' default reach windows. */
export interface ReachWindowConsumerObservation {
  readonly searched: readonly AgentSearchResult[];
  readonly resumable: readonly AgentResumeCandidate[];
}

export async function searchAndResumeBetweenReachWindows(
  scenario: GeneratedBetweenReachWindowsScenario,
): Promise<ReachWindowConsumerObservation> {
  const fs = new MemoryAgentSessionFileSystem();
  writeClaudeProjectTranscriptFile(fs, scenario.homeDir, {
    sessionId: scenario.sessionId,
    cwd: scenario.cwd,
    timestamp: new Date(scenario.modifiedAtMs).toISOString(),
    branch: scenario.branch,
    modifiedAtMs: scenario.modifiedAtMs,
  });

  const searched = await searchAgentSessions({
    agentHomeDirs: agentHomeDirsFromHomeDir(scenario.homeDir),
    nowMs: scenario.nowMs,
    productScopeRoot: scenario.productScopeRoot,
    branchAssociatedWorktreeRoots: [],
    fs,
    locator: new MemoryTranscriptLocator(fs),
    query: agentSearchQueryFromOptions({ branch: scenario.branch }),
  });
  const resumable = await discoverAgentResumeCandidates({
    invocationDir: scenario.cwd,
    agentHomeDirs: agentHomeDirsFromHomeDir(scenario.homeDir),
    nowMs: scenario.nowMs,
    scope: { kind: AGENT_RESUME_SCOPE.BRANCH, branch: scenario.branch },
    fs,
    resolveWorktreeRoot: agentResumeWorktreeRootResolver(scenario.productScopeRoot),
  });

  return { searched, resumable };
}
