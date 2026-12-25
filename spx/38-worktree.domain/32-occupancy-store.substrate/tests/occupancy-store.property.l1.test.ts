import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  acquireClaim as acquireClaimBase,
  OCCUPANCY_CLAIM,
  OCCUPANCY_ERROR,
  type OccupancyFileSystem,
  type OccupancyFsOptions,
  type OccupancyWriteOptions,
  type ProcessProbe,
  removeClaim as removeClaimBase,
  type WorktreeClaimRecord,
  writeClaim,
} from "@/domains/worktree/occupancy-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { createInMemoryHookFileSystem } from "@testing/harnesses/hooks/in-memory-claim-store";
import {
  createLiveHolderProbe,
  createRecordingOccupancyFileSystem,
  OCCUPANCY_FS_OP,
} from "@testing/harnesses/worktree/harness";
import {
  createDelegatingOccupancyFileSystem,
  readClaimOrThrow,
} from "@testing/harnesses/worktree/occupancy-fs-wrapper";

function acquireClaim(
  worktreesDir: string,
  name: string,
  record: WorktreeClaimRecord,
  probe: ProcessProbe,
  options: OccupancyWriteOptions,
): ReturnType<typeof acquireClaimBase> {
  return acquireClaimBase(worktreesDir, name, record, probe, { ...options, operation: record });
}

function removeClaim(
  worktreesDir: string,
  name: string,
  owner: WorktreeClaimRecord,
  probe: ProcessProbe,
  options: OccupancyFsOptions,
): ReturnType<typeof removeClaimBase> {
  return removeClaimBase(worktreesDir, name, owner, probe, { ...options, operation: owner });
}

interface PausingGate {
  readonly fs: OccupancyFileSystem;
  readonly waitUntilPaused: () => Promise<void>;
  readonly resume: () => void;
}

function createPausingOccupancyFs(
  backing: OccupancyFileSystem,
  pauseOnWrite: boolean,
): PausingGate {
  let resumeFn: (() => void) | undefined;
  let markPaused: (() => void) | undefined;
  const paused = new Promise<void>((resolve) => {
    markPaused = resolve;
  });

  const pauseHere = async (): Promise<void> => {
    markPaused?.();
    await new Promise<void>((resolve) => {
      resumeFn = resolve;
    });
  };

  const fs = createDelegatingOccupancyFileSystem(backing, {
    writeFile: pauseOnWrite
      ? async (path, data) => {
        await backing.writeFile(path, data);
        await pauseHere();
      }
      : undefined,
    symlink: pauseOnWrite
      ? undefined
      : async (target, path) => {
        await backing.symlink(target, path);
        if (path.endsWith(OCCUPANCY_CLAIM.LOCK_EXTENSION)) {
          await pauseHere();
        }
      },
  });

  return {
    fs,
    waitUntilPaused: () => paused,
    resume: () => {
      resumeFn?.();
    },
  };
}

async function assertSerializedAgainstOverlappingAcquire(
  isRelease: boolean,
): Promise<void> {
  await fc.assert(
    fc.asyncProperty(
      WORKTREE_TEST_GENERATOR.worktreeName(),
      WORKTREE_TEST_GENERATOR.claimRecord(),
      WORKTREE_TEST_GENERATOR.claimRecord(),
      WORKTREE_TEST_GENERATOR.distinctRandomBytes(),
      async (name, firstRecord, secondRecord, [firstWriteToken, secondWriteToken]) => {
        const worktreesDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
        const backing = createInMemoryHookFileSystem().claims;
        if (isRelease) {
          await writeClaim(worktreesDir, name, firstRecord, { fs: backing, randomBytes: firstWriteToken });
        }
        const pausing = createPausingOccupancyFs(backing, false);
        const inFlight = isRelease
          ? removeClaim(worktreesDir, name, firstRecord, createLiveHolderProbe(firstRecord), { fs: pausing.fs })
          : acquireClaim(worktreesDir, name, firstRecord, createLiveHolderProbe(firstRecord), {
            fs: pausing.fs,
            randomBytes: firstWriteToken,
          });

        await pausing.waitUntilPaused();

        const overlapping = await acquireClaim(worktreesDir, name, secondRecord, createLiveHolderProbe(firstRecord), {
          fs: backing,
          randomBytes: secondWriteToken,
        });
        expect(overlapping).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_LOCK_BUSY });

        pausing.resume();
        expect((await inFlight).ok).toBe(true);
        const finalClaim = await readClaimOrThrow(worktreesDir, name, backing);
        if (isRelease) {
          expect(finalClaim).toBeUndefined();
        } else {
          expect(finalClaim).toEqual(firstRecord);
        }
      },
    ),
    { numRuns: WORKTREE_TEST_GENERATOR.counts.roundTripRunCount },
  );
}

describe("worktree occupancy claim store properties", () => {
  it("round-trips any claim record through write then read", async () => {
    const worktreesDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const fs = createInMemoryHookFileSystem().claims;

    await fc.assert(
      fc.asyncProperty(
        WORKTREE_TEST_GENERATOR.worktreeName(),
        WORKTREE_TEST_GENERATOR.claimRecord(),
        WORKTREE_TEST_GENERATOR.randomBytes(),
        async (name, record, randomBytes) => {
          const written = await writeClaim(worktreesDir, name, record, {
            fs,
            randomBytes,
          });
          expect(written.ok).toBe(true);
          expect(await readClaimOrThrow(worktreesDir, name, fs)).toEqual(record);
        },
      ),
      { numRuns: WORKTREE_TEST_GENERATOR.counts.roundTripRunCount },
    );
  });

  it("writes the claim atomically — concurrent reads observe no claim until rename publishes the complete record", async () => {
    await fc.assert(
      fc.asyncProperty(
        WORKTREE_TEST_GENERATOR.worktreeName(),
        WORKTREE_TEST_GENERATOR.claimRecord(),
        WORKTREE_TEST_GENERATOR.randomBytes(),
        async (name, record, randomBytes) => {
          const worktreesDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
          const backing = createInMemoryHookFileSystem().claims;
          const pausing = createPausingOccupancyFs(backing, true);
          const recording = createRecordingOccupancyFileSystem(pausing.fs);
          const write = writeClaim(worktreesDir, name, record, { fs: recording, randomBytes });

          await pausing.waitUntilPaused();
          expect(await readClaimOrThrow(worktreesDir, name, backing)).toBeUndefined();

          pausing.resume();
          const written = await write;
          expect(written.ok).toBe(true);
          if (!written.ok) throw new Error(written.error);
          const claimPath = written.value;

          const writeCall = recording.calls.find((call) => call.op === OCCUPANCY_FS_OP.WRITE_FILE);
          const renameCall = recording.calls.find((call) => call.op === OCCUPANCY_FS_OP.RENAME);
          expect(writeCall).toBeDefined();
          expect(renameCall).toBeDefined();

          const writtenPath = writeCall?.paths[0];
          expect(writtenPath).not.toBe(claimPath);
          expect(writtenPath?.startsWith(`${claimPath}.`)).toBe(true);
          expect(renameCall?.paths[0]).toBe(writtenPath);
          expect(renameCall?.paths[1]).toBe(claimPath);
          expect(claimPath.endsWith(OCCUPANCY_CLAIM.FILE_EXTENSION)).toBe(true);

          expect(await readClaimOrThrow(worktreesDir, name, backing)).toEqual(record);
        },
      ),
      { numRuns: WORKTREE_TEST_GENERATOR.counts.roundTripRunCount },
    );
  });

  it("serializes claim acquisition so an overlapping claimant cannot overwrite the in-progress claim", async () => {
    await assertSerializedAgainstOverlappingAcquire(false);
  });

  it("serializes claim release so an overlapping claimant cannot publish a successor before removal finishes", async () => {
    await assertSerializedAgainstOverlappingAcquire(true);
  });
});
