import { join } from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import {
  acquireClaim as acquireClaimBase,
  claimFilePath,
  claimLockPath,
  claimLockTarget,
  OCCUPANCY_CLAIM,
  OCCUPANCY_ERROR,
  OCCUPANCY_STATUS,
  type OccupancyFileSystem,
  type ProcessProbe,
  readOccupancy,
  removeClaim as removeClaimBase,
  unreadableStartedAt,
  type WorktreeClaimRecord,
  writeClaim,
} from "@/domains/worktree/occupancy-store";
import { ERROR_CODE_NOT_FOUND, hasErrorCode } from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { createInMemoryHookFileSystem } from "@testing/harnesses/hooks/in-memory-claim-store";
import {
  acquireClaimAsOperation as acquireClaim,
  createDeadHolderProbe,
  createForeignHostProbe,
  createLiveHolderProbe,
  createProcessProbe,
  createUnreadableStartTimeProbe,
  removeClaimAsOperation as removeClaim,
  removeClaimBySessionIdAsOperation as removeClaimBySessionId,
} from "@testing/harnesses/worktree/harness";
import {
  createDelegatingOccupancyFileSystem,
  readClaimOrThrow,
} from "@testing/harnesses/worktree/occupancy-fs-wrapper";

let occupancyFs: OccupancyFileSystem;

beforeEach(() => {
  occupancyFs = createInMemoryHookFileSystem().claims;
});

async function withInMemoryWorktreesDir(
  prefix: string,
  callback: (worktreesDir: string) => Promise<void>,
): Promise<void> {
  const worktreesDir = join(sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot()), prefix);
  await occupancyFs.mkdir(worktreesDir, { recursive: true });
  await callback(worktreesDir);
}

function createThrowingProbe(): ProcessProbe {
  return {
    currentHost: () => {
      throw new Error(OCCUPANCY_ERROR.CLAIM_READ_FAILED);
    },
    isAlive: () => true,
    startTimeOf: () => undefined,
  };
}

async function expectLinkAbsent(path: string): Promise<void> {
  let target: string;
  try {
    target = await occupancyFs.readlink(path);
  } catch (error) {
    expect(hasErrorCode(error, ERROR_CODE_NOT_FOUND)).toBe(true);
    return;
  }
  throw new Error(`${OCCUPANCY_ERROR.CLAIM_UNLOCK_FAILED}: ${target}`);
}

async function expectLinkRecord(path: string, record: WorktreeClaimRecord): Promise<void> {
  const target = await occupancyFs.readlink(path);
  const parsed: unknown = JSON.parse(target);
  expect(parsed).toEqual(record);
}

function resolveLockPath(worktreesDir: string, name: string): string {
  const claimPath = claimFilePath(worktreesDir, name);
  expect(claimPath.ok).toBe(true);
  if (!claimPath.ok) throw new Error(claimPath.error);
  return claimLockPath(claimPath.value);
}

async function seedLockSymlink(worktreesDir: string, name: string, owner: WorktreeClaimRecord): Promise<string> {
  const lockPath = resolveLockPath(worktreesDir, name);
  await occupancyFs.mkdir(worktreesDir, { recursive: true });
  await occupancyFs.symlink(claimLockTarget(owner), lockPath);
  return lockPath;
}

function createReplacingStaleLockFs(
  backing: OccupancyFileSystem,
  lockPath: string,
  staleTarget: string,
  freshTarget: string,
): OccupancyFileSystem {
  let replaced = false;
  return createDelegatingOccupancyFileSystem(backing, {
    readlink: async (path) => {
      const target = await backing.readlink(path);
      if (!replaced && path === lockPath && target === staleTarget) {
        replaced = true;
        await backing.rm(path, { force: true, recursive: true });
        await backing.symlink(freshTarget, path);
      }
      return target;
    },
  });
}

function createFailingLockRemovalFs(backing: OccupancyFileSystem, lockPath: string): OccupancyFileSystem {
  let failed = false;
  return createDelegatingOccupancyFileSystem(backing, {
    rm: async (path, options) => {
      if (!failed && path === lockPath) {
        failed = true;
        throw new Error(OCCUPANCY_ERROR.CLAIM_UNLOCK_FAILED);
      }
      await backing.rm(path, options);
    },
  });
}

function sampleThreeOperationFixture(liveMask: readonly [boolean, boolean, boolean]) {
  const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
  const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
  const claimBase = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
  const [holderPid, firstOpPid, secondOpPid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
  const holderStartedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
  const firstOpStartedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
  const secondOpStartedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
  const record = { ...claimBase, pid: holderPid, startedAt: holderStartedAt };
  const firstOperation = { ...claimBase, pid: firstOpPid, startedAt: firstOpStartedAt };
  const secondOperation = { ...claimBase, pid: secondOpPid, startedAt: secondOpStartedAt };
  const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
  const entries = [
    [holderPid, holderStartedAt, liveMask[0]],
    [firstOpPid, firstOpStartedAt, liveMask[1]],
    [secondOpPid, secondOpStartedAt, liveMask[2]],
  ] as const;
  const alivePids = new Set(entries.filter(([, , alive]) => alive).map(([pid]) => pid));
  const startTimes = new Map(entries.filter(([, , alive]) => alive).map(([pid, startedAt]) => [pid, startedAt]));
  const probe = createProcessProbe({ host: claimBase.host, alivePids, startTimes });
  return { prefix, name, record, firstOperation, secondOperation, randomBytes, probe };
}

function sampleDistinctSessionRecords() {
  const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
  const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
  const claimBase = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
  const [firstSessionId, secondSessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
  const firstRecord = { ...claimBase, sessionId: firstSessionId };
  const secondRecord = { ...claimBase, sessionId: secondSessionId };
  const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
  return { prefix, name, firstRecord, secondRecord, randomBytes };
}

describe("worktree occupancy claim store", () => {
  it("writes a claim file holding the four-field record for an unclaimed worktree", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const record = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      const written = await writeClaim(worktreesDir, name, record, { fs: occupancyFs, randomBytes });
      expect(written.ok).toBe(true);
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(record);
    });
  });

  it("removes the claim file when the running worktree releases", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const record = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, record, { fs: occupancyFs, randomBytes });
      const removed = await removeClaim(worktreesDir, name, record, createLiveHolderProbe(record), {
        fs: occupancyFs,
      });
      expect(removed.ok).toBe(true);
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toBeUndefined();
    });
  });

  it("removes a claim written with an unreadable start time after the live holder start time becomes readable", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const claimBase = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const readableStartedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
    const storedRecord = { ...claimBase, startedAt: unreadableStartedAt(claimBase.pid) };
    const releaseRecord = { ...claimBase, startedAt: readableStartedAt };
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const probe = createProcessProbe({
      host: claimBase.host,
      alivePids: new Set([claimBase.pid]),
      startTimes: new Map([[claimBase.pid, readableStartedAt]]),
    });

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, storedRecord, { fs: occupancyFs, randomBytes });
      const removed = await removeClaim(worktreesDir, name, releaseRecord, probe, { fs: occupancyFs });

      expect(removed.ok).toBe(true);
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toBeUndefined();
    });
  });

  it("refuses to release a readable-start claim with an unreadable-start requester", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const storedRecord = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const releaseRecord = { ...storedRecord, startedAt: unreadableStartedAt(storedRecord.pid) };
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const probe = createProcessProbe({
      host: storedRecord.host,
      alivePids: new Set([storedRecord.pid]),
      startTimes: new Map(),
    });

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, storedRecord, { fs: occupancyFs, randomBytes });
      const removed = await removeClaim(worktreesDir, name, releaseRecord, probe, { fs: occupancyFs });

      expect(removed).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_RELEASE_NOT_OWNER });
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(storedRecord);
    });
  });

  it("removes a claim by its session id although its live process is not the caller's", async () => {
    const { prefix, name, firstRecord: storedRecord, secondRecord, randomBytes } = sampleDistinctSessionRecords();
    const callerOperation = { ...secondRecord, pid: storedRecord.pid + 1 };
    const probe = createProcessProbe({
      host: storedRecord.host,
      alivePids: new Set([storedRecord.pid, callerOperation.pid]),
      startTimes: new Map(),
    });

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, storedRecord, { fs: occupancyFs, randomBytes });
      const removed = await removeClaimBySessionId(
        worktreesDir,
        name,
        storedRecord.sessionId,
        callerOperation,
        probe,
        { fs: occupancyFs },
      );

      expect(removed.ok).toBe(true);
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toBeUndefined();
    });
  });

  it("refuses release by a session id other than the claim's and leaves the claim unchanged", async () => {
    const { prefix, name, firstRecord: storedRecord, secondRecord, randomBytes } = sampleDistinctSessionRecords();
    const probe = createProcessProbe({
      host: storedRecord.host,
      alivePids: new Set([storedRecord.pid]),
      startTimes: new Map(),
    });

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, storedRecord, { fs: occupancyFs, randomBytes });
      const removed = await removeClaimBySessionId(
        worktreesDir,
        name,
        secondRecord.sessionId,
        storedRecord,
        probe,
        { fs: occupancyFs },
      );

      expect(removed).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_RELEASE_NOT_OWNER });
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(storedRecord);
    });
  });

  it("refuses to replace a live-held claim and leaves the existing holder unchanged", async () => {
    const { prefix, name, firstRecord: existingRecord, secondRecord: nextRecord, randomBytes } =
      sampleDistinctSessionRecords();

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, existingRecord, { fs: occupancyFs, randomBytes });
      const acquired = await acquireClaim(
        worktreesDir,
        name,
        nextRecord,
        createLiveHolderProbe(existingRecord),
        { fs: occupancyFs, randomBytes },
      );

      expect(acquired).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_HELD });
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(existingRecord);
    });
  });

  it("treats a repeated acquisition by the same live holder as successful and keeps the claim unchanged", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const record = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, record, { fs: occupancyFs, randomBytes });
      const acquired = await acquireClaim(worktreesDir, name, record, createLiveHolderProbe(record), {
        fs: occupancyFs,
        randomBytes,
      });

      expect(acquired.ok).toBe(true);
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(record);
    });
  });

  it("treats a repeated acquisition as the same holder after an unreadable start time becomes readable", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const claimBase = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const readableStartedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
    const storedRecord = { ...claimBase, startedAt: unreadableStartedAt(claimBase.pid) };
    const retryRecord = { ...claimBase, startedAt: readableStartedAt };
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const probe = createProcessProbe({
      host: claimBase.host,
      alivePids: new Set([claimBase.pid]),
      startTimes: new Map([[claimBase.pid, readableStartedAt]]),
    });

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, storedRecord, { fs: occupancyFs, randomBytes });
      expect((await acquireClaim(worktreesDir, name, retryRecord, probe, { fs: occupancyFs, randomBytes })).ok).toBe(
        true,
      );
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(storedRecord);
    });
  });

  it("refuses repeated acquisition when the stored start time is readable but the requester start time is unreadable", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const storedRecord = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const retryRecord = { ...storedRecord, startedAt: unreadableStartedAt(storedRecord.pid) };
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const probe = createProcessProbe({
      host: storedRecord.host,
      alivePids: new Set([storedRecord.pid]),
      startTimes: new Map(),
    });

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, storedRecord, { fs: occupancyFs, randomBytes });
      const acquired = await acquireClaim(worktreesDir, name, retryRecord, probe, { fs: occupancyFs, randomBytes });
      expect(acquired).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_HELD });
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(storedRecord);
    });
  });

  it("keeps another holder's claim when an old holder releases after the claim has changed", async () => {
    const { prefix, name, firstRecord: oldRecord, secondRecord: currentRecord, randomBytes } =
      sampleDistinctSessionRecords();

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, currentRecord, { fs: occupancyFs, randomBytes });
      const removed = await removeClaim(worktreesDir, name, oldRecord, createLiveHolderProbe(oldRecord), {
        fs: occupancyFs,
      });

      expect(removed).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_RELEASE_NOT_OWNER });
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(currentRecord);
    });
  });

  it("does not remove a fresh claim-acquisition lock while releasing an old owner", async () => {
    const { prefix, name, firstRecord: oldRecord, secondRecord: freshRecord, randomBytes } =
      sampleDistinctSessionRecords();

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, oldRecord, { fs: occupancyFs, randomBytes });
      const lockPath = resolveLockPath(worktreesDir, name);
      const removed = await removeClaim(worktreesDir, name, oldRecord, createLiveHolderProbe(oldRecord), {
        fs: createReplacingStaleLockFs(
          occupancyFs,
          lockPath,
          claimLockTarget(oldRecord),
          claimLockTarget(freshRecord),
        ),
      });

      expect(removed.ok).toBe(true);
      await expectLinkRecord(lockPath, freshRecord);
    });
  });

  it("keeps a live operation residual lock after the claim is removed", async () => {
    const { prefix, name, record, firstOperation: operation, secondOperation: nextOperation, randomBytes, probe } =
      sampleThreeOperationFixture([false, true, true]);

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, record, { fs: occupancyFs, randomBytes });
      const lockPath = resolveLockPath(worktreesDir, name);

      const failedRelease = await removeClaimBase(worktreesDir, name, record, probe, {
        fs: createFailingLockRemovalFs(occupancyFs, lockPath),
        operation,
      });

      expect(failedRelease.ok).toBe(false);
      await expectLinkRecord(lockPath, operation);
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toBeUndefined();

      const acquired = await acquireClaimBase(worktreesDir, name, record, probe, {
        fs: occupancyFs,
        operation: nextOperation,
        randomBytes,
      });

      expect(acquired).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_LOCK_BUSY });
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toBeUndefined();
      await expectLinkRecord(lockPath, operation);
    });
  });

  it("treats release of an absent claim in an absent worktrees directory as success", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const record = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());

    await withInMemoryWorktreesDir(prefix, async (root) => {
      const removed = await removeClaim(
        join(root, name),
        name,
        record,
        createLiveHolderProbe(record),
        { fs: occupancyFs },
      );
      expect(removed.ok).toBe(true);
    });
  });

  it("replaces a residual claim whose holder is dead", async () => {
    const { prefix, name, firstRecord: existingRecord, secondRecord: nextRecord, randomBytes } =
      sampleDistinctSessionRecords();

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, existingRecord, { fs: occupancyFs, randomBytes });
      const acquired = await acquireClaim(
        worktreesDir,
        name,
        nextRecord,
        createDeadHolderProbe(existingRecord),
        { fs: occupancyFs, randomBytes },
      );

      expect(acquired.ok).toBe(true);
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(nextRecord);
    });
  });

  it("recovers a claim-acquisition lock whose owner process is dead", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const deadLockOwner = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const nextRecord = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      const lockPath = await seedLockSymlink(worktreesDir, name, deadLockOwner);
      const acquired = await acquireClaim(
        worktreesDir,
        name,
        nextRecord,
        createDeadHolderProbe(deadLockOwner),
        { fs: occupancyFs, randomBytes },
      );

      expect(acquired.ok).toBe(true);
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(nextRecord);
      await expectLinkAbsent(lockPath);
    });
  });

  it("keeps a claim-acquisition lock whose owner is alive with an unreadable start time", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const lockOwnerBase = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const lockOwner = { ...lockOwnerBase, startedAt: unreadableStartedAt(lockOwnerBase.pid) };
    const nextRecord = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      const lockPath = await seedLockSymlink(worktreesDir, name, lockOwner);
      const acquired = await acquireClaim(
        worktreesDir,
        name,
        nextRecord,
        createUnreadableStartTimeProbe(lockOwner),
        { fs: occupancyFs, randomBytes },
      );

      expect(acquired).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_LOCK_BUSY });
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toBeUndefined();
      await expectLinkRecord(lockPath, lockOwner);
    });
  });

  it("does not remove a fresh claim-acquisition lock after reading a stale lock owner", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const claimBase = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const [staleSessionId, freshSessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
    const [staleStartedAt, freshStartedAt] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctStartTimes());
    const [stalePid, freshPid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
    const staleLockOwner = { ...claimBase, sessionId: staleSessionId, pid: stalePid, startedAt: staleStartedAt };
    const freshLockOwner = { ...claimBase, sessionId: freshSessionId, pid: freshPid, startedAt: freshStartedAt };
    const nextRecord = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const probe = createProcessProbe({
      host: claimBase.host,
      alivePids: new Set([freshPid]),
      startTimes: new Map([[freshPid, freshStartedAt]]),
    });

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      const lockPath = await seedLockSymlink(worktreesDir, name, staleLockOwner);
      const acquired = await acquireClaim(worktreesDir, name, nextRecord, probe, {
        fs: createReplacingStaleLockFs(
          occupancyFs,
          lockPath,
          claimLockTarget(staleLockOwner),
          claimLockTarget(freshLockOwner),
        ),
        randomBytes,
      });

      expect(acquired).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_LOCK_BUSY });
      await expectLinkRecord(lockPath, freshLockOwner);
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toBeUndefined();
    });
  });

  it("recovers an orphaned claim-lock recovery marker whose owner process is dead", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const claimBase = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const [lockSessionId, recoverySessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
    const [lockPid, recoveryPid, nextPid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
    const lockOwner = { ...claimBase, sessionId: lockSessionId, pid: lockPid };
    const recoveryOwner = { ...claimBase, sessionId: recoverySessionId, pid: recoveryPid };
    const nextRecord = { ...claimBase, pid: nextPid };
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      const lockPath = await seedLockSymlink(worktreesDir, name, lockOwner);
      const recoveryPath = `${lockPath}${OCCUPANCY_CLAIM.LOCK_RECOVERY_EXTENSION}`;
      await occupancyFs.symlink(claimLockTarget(recoveryOwner), recoveryPath);

      const acquired = await acquireClaim(
        worktreesDir,
        name,
        nextRecord,
        createDeadHolderProbe(lockOwner),
        { fs: occupancyFs, randomBytes },
      );

      expect(acquired.ok).toBe(true);
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(nextRecord);
      await expectLinkAbsent(recoveryPath);
    });
  });

  it("keeps a claim-lock recovery marker whose owner is the live acquisition requester", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const claimBase = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const [lockSessionId, recoverySessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
    const [lockPid, recoveryPid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
    const [lockStartedAt, recoveryStartedAt] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctStartTimes());
    const lockOwner = { ...claimBase, sessionId: lockSessionId, pid: lockPid, startedAt: lockStartedAt };
    const nextRecord = { ...claimBase, sessionId: recoverySessionId, pid: recoveryPid, startedAt: recoveryStartedAt };
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const probe = createProcessProbe({
      host: claimBase.host,
      alivePids: new Set([recoveryPid]),
      startTimes: new Map([[recoveryPid, recoveryStartedAt]]),
    });

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      const lockPath = await seedLockSymlink(worktreesDir, name, lockOwner);
      const recoveryPath = `${lockPath}${OCCUPANCY_CLAIM.LOCK_RECOVERY_EXTENSION}`;
      await occupancyFs.symlink(claimLockTarget(nextRecord), recoveryPath);

      const acquired = await acquireClaim(worktreesDir, name, nextRecord, probe, { fs: occupancyFs, randomBytes });

      expect(acquired).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_LOCK_BUSY });
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toBeUndefined();
      await expectLinkRecord(lockPath, lockOwner);
      await expectLinkRecord(recoveryPath, nextRecord);
    });
  });

  it("keeps a live operation claim-acquisition lock while the claim exists", async () => {
    const { prefix, name, record, firstOperation: lockOperation, secondOperation: nextOperation, randomBytes, probe } =
      sampleThreeOperationFixture([false, true, true]);

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, record, { fs: occupancyFs, randomBytes });
      const lockPath = await seedLockSymlink(worktreesDir, name, lockOperation);

      const acquired = await acquireClaimBase(worktreesDir, name, record, probe, {
        fs: occupancyFs,
        operation: nextOperation,
        randomBytes,
      });

      expect(acquired).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_LOCK_BUSY });
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(record);
      await expectLinkRecord(lockPath, lockOperation);
    });
  });

  it("keeps a live operation claim-acquisition lock while releasing the claim", async () => {
    const {
      prefix,
      name,
      record,
      firstOperation: lockOperation,
      secondOperation: releaseOperation,
      randomBytes,
      probe,
    } = sampleThreeOperationFixture([false, true, true]);

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, record, { fs: occupancyFs, randomBytes });
      const lockPath = await seedLockSymlink(worktreesDir, name, lockOperation);

      const removed = await removeClaimBase(worktreesDir, name, record, probe, {
        fs: occupancyFs,
        operation: releaseOperation,
      });

      expect(removed).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_LOCK_BUSY });
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toEqual(record);
      await expectLinkRecord(lockPath, lockOperation);
    });
  });

  it("recovers a dead operation claim-acquisition lock while releasing the claim", async () => {
    const {
      prefix,
      name,
      record,
      firstOperation: deadOperation,
      secondOperation: releaseOperation,
      randomBytes,
      probe,
    } = sampleThreeOperationFixture([true, false, true]);

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, record, { fs: occupancyFs, randomBytes });
      const lockPath = await seedLockSymlink(worktreesDir, name, deadOperation);

      const removed = await removeClaimBase(worktreesDir, name, record, probe, {
        fs: occupancyFs,
        operation: releaseOperation,
      });

      expect(removed.ok).toBe(true);
      expect(await readClaimOrThrow(worktreesDir, name, occupancyFs)).toBeUndefined();
      await expectLinkAbsent(lockPath);
    });
  });

  it("keeps a claim-acquisition lock whose owner is on another host", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const [lockHost, claimantHost] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctHosts());
    const lockOwner = { ...sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord()), host: lockHost };
    const nextRecord = { ...sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord()), host: claimantHost };
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      const lockPath = await seedLockSymlink(worktreesDir, name, lockOwner);
      const acquired = await acquireClaim(
        worktreesDir,
        name,
        nextRecord,
        createForeignHostProbe(lockOwner, claimantHost),
        { fs: occupancyFs, randomBytes },
      );

      expect(acquired).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_LOCK_BUSY });
      await expectLinkRecord(lockPath, lockOwner);
    });
  });

  it("releases the claim-acquisition lock when the process probe throws during holder classification", async () => {
    const { prefix, name, firstRecord: existingRecord, secondRecord: nextRecord, randomBytes } =
      sampleDistinctSessionRecords();

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, existingRecord, { fs: occupancyFs, randomBytes });

      const failed = await acquireClaim(worktreesDir, name, nextRecord, createThrowingProbe(), {
        fs: occupancyFs,
        randomBytes,
      });
      expect(failed.ok).toBe(false);

      const recovered = await acquireClaim(
        worktreesDir,
        name,
        nextRecord,
        createDeadHolderProbe(existingRecord),
        { fs: occupancyFs, randomBytes },
      );
      expect(recovered.ok).toBe(true);
    });
  });

  it("keeps an existing claim-acquisition lock when recovery classification throws", async () => {
    const { prefix, name, firstRecord: existingLockOwner, secondRecord: nextRecord, randomBytes } =
      sampleDistinctSessionRecords();

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      const lockPath = await seedLockSymlink(worktreesDir, name, existingLockOwner);

      const failed = await acquireClaim(worktreesDir, name, nextRecord, createThrowingProbe(), {
        fs: occupancyFs,
        randomBytes,
      });
      expect(failed.ok).toBe(false);
      await expectLinkRecord(lockPath, existingLockOwner);

      const recovered = await acquireClaim(
        worktreesDir,
        name,
        nextRecord,
        createDeadHolderProbe(existingLockOwner),
        { fs: occupancyFs, randomBytes },
      );
      expect(recovered.ok).toBe(true);
    });
  });

  it("reads a live-held claim as occupied and a released worktree as unclaimed", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const name = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName());
    const record = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const probe = createLiveHolderProbe(record);
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());

    await withInMemoryWorktreesDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, record, { fs: occupancyFs, randomBytes });
      const held = await readOccupancy(worktreesDir, name, probe, { fs: occupancyFs });
      expect(held.ok).toBe(true);
      if (!held.ok) throw new Error(held.error);
      expect(held.value).toBe(OCCUPANCY_STATUS.RUNNING);

      await removeClaim(worktreesDir, name, record, probe, { fs: occupancyFs });
      const freed = await readOccupancy(worktreesDir, name, probe, { fs: occupancyFs });
      expect(freed.ok).toBe(true);
      if (!freed.ok) throw new Error(freed.error);
      expect(freed.value).toBe(OCCUPANCY_STATUS.FREE);
    });
  });
});
