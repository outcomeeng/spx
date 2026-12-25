/**
 * Lock file compliance over an in-memory host: on macOS arm64, the guard starts its command only
 * through a lock file that opens, that the invoking account owns, that is a regular file on local
 * storage, and whose inode is the one it locked, and only with a ticket directory and tickets that
 * are its own and no symbolic links; on every other platform it executes directly
 * without opening any lock file.
 */

import { describe, expect, it } from "vitest";

import { createHostCommandLock, RESULT_STATUS } from "@/lib/host-command-lock";
import {
  arbitraryCommand,
  CLEAN_EXIT_CODE,
  UNSUPPORTED_PLATFORMS,
} from "@testing/generators/host-command-lock/host-command-lock";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  MemoryHost,
  VIOLATING_LOCK_FILES,
  VIOLATING_TICKETS,
} from "@testing/harnesses/host-command-lock/host-command-lock";

const command = sampleGeneratedValue(arbitraryCommand());

describe("the guard on a platform other than macOS arm64", () => {
  it.each(UNSUPPORTED_PLATFORMS)(
    "executes directly on $os $arch without opening any lock file even when lock-file checks would fail",
    async (platform) => {
      const [, failingOpenOptions] = VIOLATING_LOCK_FILES[0];
      const host = new MemoryHost(failingOpenOptions);

      const report = await createHostCommandLock(host.deps({ platform, childExitCode: CLEAN_EXIT_CODE })).run({
        command,
      });

      expect(report).toEqual({ exitCode: CLEAN_EXIT_CODE });
      expect(host.directoriesEnsured).toEqual([]);
      expect(host.lockFilesOpened).toEqual([]);
      expect(host.spawns).toHaveLength(1);
    },
  );
});

describe("the guard with a lock file that violates its discipline", () => {
  it.each(VIOLATING_LOCK_FILES)(
    "fails before start, tries no alternate path, and releases the descriptor when the lock file %s",
    async (_name, hostOptions) => {
      const host = new MemoryHost(hostOptions);

      const { exitCode, result } = await createHostCommandLock(host.deps({ childExitCode: CLEAN_EXIT_CODE })).run({
        command,
      });

      expect(result).toMatchObject({ started: false, status: RESULT_STATUS.LOCK_FILE_ERROR });
      expect(exitCode).not.toBe(CLEAN_EXIT_CODE);
      expect(host.spawns).toEqual([]);
      expect(host.lockFilesOpened.length).toBeLessThanOrEqual(1);
      expect(host.openGuardDescriptors()).toBe(0);
      expect(host.slotHeld()).toBe(false);
    },
  );
});

describe("the guard with a ticket directory or ticket that violates its discipline", () => {
  it.each(VIOLATING_TICKETS)(
    "fails before start, tries no alternate path, and releases every descriptor given %s",
    async (_name, hostOptions) => {
      const host = new MemoryHost(hostOptions);
      const namesBefore = host.ticketNames();

      const guard = host.launch({ childExitCode: CLEAN_EXIT_CODE });
      const { exitCode, result } = await guard.report;

      expect(result).toMatchObject({ started: false, status: RESULT_STATUS.LOCK_FILE_ERROR });
      expect(exitCode).not.toBe(CLEAN_EXIT_CODE);
      expect(host.spawns).toEqual([]);
      expect(guard.slotTakenAtMs).toBeUndefined();
      expect(host.lockFilesOpened.length).toBeLessThanOrEqual(1);
      expect(host.openGuardDescriptors()).toBe(0);
      expect(host.ticketNames()).toEqual(namesBefore);
    },
  );
});
