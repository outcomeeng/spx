import { describe, expect, it } from "vitest";

import {
  OCCUPANCY_ERROR,
  type OccupancyFileSystem,
  readClaim,
  type WorktreeClaimRecord,
  writeClaim,
} from "@/domains/worktree/occupancy-store";
import type { RandomBytes } from "@/lib/atomic-file-write";
import { defaultOccupancyFileSystem } from "@/lib/worktree-occupancy-file-system";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { createInMemoryHookFileSystem } from "@testing/harnesses/hooks/in-memory-claim-store";
import { withTempDir } from "@testing/harnesses/with-temp-dir";
import { acquireClaimAsOperation, createProcessProbe } from "@testing/harnesses/worktree/harness";

interface BoundaryOutcome {
  readonly unclaimedAcquired: boolean;
  readonly unclaimedClaim: WorktreeClaimRecord | undefined;
  readonly deadAcquired: boolean;
  readonly deadClaim: WorktreeClaimRecord | undefined;
  readonly liveError: string | undefined;
  readonly liveClaim: WorktreeClaimRecord | undefined;
}

async function runAcquisitionRoundTrip(
  worktreesDir: string,
  fs: OccupancyFileSystem,
  names: readonly [string, string, string],
  holders: {
    readonly dead: WorktreeClaimRecord;
    readonly live: WorktreeClaimRecord;
    readonly claimant: WorktreeClaimRecord;
  },
  randomBytes: RandomBytes,
): Promise<BoundaryOutcome> {
  const [unclaimedName, deadName, liveName] = names;
  const host = holders.live.host;
  const probe = createProcessProbe({
    host,
    alivePids: new Set([holders.live.pid, holders.claimant.pid]),
    startTimes: new Map([
      [holders.live.pid, holders.live.startedAt],
      [holders.claimant.pid, holders.claimant.startedAt],
    ]),
  });

  const seededDead = await writeClaim(worktreesDir, deadName, holders.dead, { fs, randomBytes });
  if (!seededDead.ok) throw new Error(seededDead.error);
  const seededLive = await writeClaim(worktreesDir, liveName, holders.live, { fs, randomBytes });
  if (!seededLive.ok) throw new Error(seededLive.error);

  const unclaimedResult = await acquireClaimAsOperation(worktreesDir, unclaimedName, holders.claimant, probe, {
    fs,
    randomBytes,
  });
  const deadResult = await acquireClaimAsOperation(worktreesDir, deadName, holders.claimant, probe, {
    fs,
    randomBytes,
  });
  const liveResult = await acquireClaimAsOperation(worktreesDir, liveName, holders.claimant, probe, {
    fs,
    randomBytes,
  });

  const unclaimedAfter = await readClaim(worktreesDir, unclaimedName, { fs });
  const deadAfter = await readClaim(worktreesDir, deadName, { fs });
  const liveAfter = await readClaim(worktreesDir, liveName, { fs });

  if (!unclaimedAfter.ok || !deadAfter.ok || !liveAfter.ok) {
    throw new Error("expected claim reads to succeed");
  }

  return {
    unclaimedAcquired: unclaimedResult.ok,
    unclaimedClaim: unclaimedAfter.value,
    deadAcquired: deadResult.ok,
    deadClaim: deadAfter.value,
    liveError: liveResult.ok ? undefined : liveResult.error,
    liveClaim: liveAfter.value,
  };
}

describe("occupancy store real-filesystem boundary", () => {
  it("agrees between the in-memory claim store and a temporary directory across unclaimed, dead, and live worktrees", async () => {
    const [unclaimedName, deadName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const liveName = `${unclaimedName}-${deadName}`;
    const host = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host());
    const [deadPid, livePid, claimantPid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
    const [deadSession, liveSession] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const claimantSession = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const deadStartedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
    const liveStartedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
    const claimantStartedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const tempPrefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());

    const holders = {
      dead: { sessionId: deadSession, host, pid: deadPid, startedAt: deadStartedAt },
      live: { sessionId: liveSession, host, pid: livePid, startedAt: liveStartedAt },
      claimant: { sessionId: claimantSession, host, pid: claimantPid, startedAt: claimantStartedAt },
    };

    const inMemoryDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const inMemoryOutcome = await runAcquisitionRoundTrip(
      inMemoryDir,
      createInMemoryHookFileSystem().claims,
      [unclaimedName, deadName, liveName],
      holders,
      randomBytes,
    );

    const realOutcome = await withTempDir(tempPrefix, (tempDir) =>
      runAcquisitionRoundTrip(
        tempDir,
        defaultOccupancyFileSystem,
        [unclaimedName, deadName, liveName],
        holders,
        randomBytes,
      ));

    const expected: BoundaryOutcome = {
      unclaimedAcquired: true,
      unclaimedClaim: holders.claimant,
      deadAcquired: true,
      deadClaim: holders.claimant,
      liveError: OCCUPANCY_ERROR.CLAIM_HELD,
      liveClaim: holders.live,
    };

    expect(inMemoryOutcome).toEqual(expected);
    expect(realOutcome).toEqual(expected);
  });
});
