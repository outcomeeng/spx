/**
 * Session-environment test harness — builds live worktree-claim snapshots for
 * diagnose probe tests.
 *
 * @module testing/harnesses/session-environment/harness
 */

import { join } from "node:path";

import { gatherWorktreePoolSnapshot, type WorktreePoolSnapshot } from "@/commands/diagnose/probes";
import { HOOK_SESSION_START_ENV } from "@/domains/hooks/session-start";
import { type WorktreeClaimRecord, writeClaim } from "@/domains/worktree/occupancy-store";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { GIT_URL_SUFFIX, type GitFacts } from "@/lib/git/root";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { createInMemoryHookFileSystem } from "@testing/harnesses/hooks/in-memory-claim-store";
import { createProcessTable } from "@testing/harnesses/worktree/process-table";

export const SESSION_ENVIRONMENT_CLAIM_STATE = {
  LIVE: "live",
  ABSENT: "absent",
  DEAD: "dead",
} as const;

export type SessionEnvironmentClaimState =
  (typeof SESSION_ENVIRONMENT_CLAIM_STATE)[keyof typeof SESSION_ENVIRONMENT_CLAIM_STATE];

export interface SessionEnvironmentProbeFixtureOptions {
  readonly claimMatchesCurrentWorktree: boolean;
  readonly shellIdentity: boolean;
  readonly claimState?: SessionEnvironmentClaimState;
}

export interface SessionEnvironmentProbeFixture {
  readonly env: Readonly<Record<string, string>>;
  readonly claim: WorktreeClaimRecord;
  readonly snapshot: WorktreePoolSnapshot;
}

export async function withLiveClaimSessionEnvironmentProbeFixture(
  options: SessionEnvironmentProbeFixtureOptions,
  callback: (fixture: SessionEnvironmentProbeFixture) => Promise<void>,
): Promise<void> {
  const productDir = join("/in-memory-session-env", sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix()));
  const fs = createInMemoryHookFileSystem().claims;
  const [currentName, otherName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
  const currentWorktreeRoot = join(productDir, currentName);
  const claimedWorktreeRoot = options.claimMatchesCurrentWorktree
    ? currentWorktreeRoot
    : join(productDir, otherName);
  const worktreesDir = join(productDir, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName()));
  const claim = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
  const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
  const claimState = options.claimState ?? SESSION_ENVIRONMENT_CLAIM_STATE.LIVE;
  let claimPath = join(worktreesDir, `${worktreeClaimName(claimedWorktreeRoot)}.absent.json`);
  if (claimState !== SESSION_ENVIRONMENT_CLAIM_STATE.ABSENT) {
    const written = await writeClaim(worktreesDir, worktreeClaimName(claimedWorktreeRoot), claim, {
      fs,
      randomBytes,
    });
    if (!written.ok) throw new Error(written.error);
    claimPath = written.value;
  }

  const env = {
    ...(options.shellIdentity ? { [HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID]: claim.sessionId } : {}),
    [HOOK_SESSION_START_ENV.SPX_WORKTREE_CLAIM_PATH]: claimPath,
  };
  const facts: GitFacts = {
    worktreeRoot: currentWorktreeRoot,
    worktreeRoots: [currentWorktreeRoot],
    worktreeListRead: true,
    commonDir: join(productDir, `${currentName}${GIT_URL_SUFFIX}`),
    commonDirIsBare: true,
    originUrl: null,
  };
  const snapshot = await gatherWorktreePoolSnapshot({
    env,
    gatherGitFacts: async () => facts,
    fs,
    processTable: createProcessTable({
      host: claim.host,
      processes: claimState === SESSION_ENVIRONMENT_CLAIM_STATE.LIVE
        ? new Map([[claim.pid, { alive: true, startTime: claim.startedAt }]])
        : new Map(),
    }),
  });

  await callback({ env, claim, snapshot });
}
