/**
 * Delegating occupancy filesystem wrapper and claim read helper for occupancy-store tests.
 *
 * @module testing/harnesses/worktree/occupancy-fs-wrapper
 */

import { type OccupancyFileSystem, readClaim, type WorktreeClaimRecord } from "@/domains/worktree/occupancy-store";

/** Creates an {@link OccupancyFileSystem} delegating every method to `backing` except specified overrides. */
export function createDelegatingOccupancyFileSystem(
  backing: OccupancyFileSystem,
  overrides: Partial<OccupancyFileSystem> = {},
): OccupancyFileSystem {
  return {
    mkdir: (path, options) => (overrides.mkdir ? overrides.mkdir(path, options) : backing.mkdir(path, options)),
    writeFile: (path, data) => (overrides.writeFile ? overrides.writeFile(path, data) : backing.writeFile(path, data)),
    rename: (from, to) => (overrides.rename ? overrides.rename(from, to) : backing.rename(from, to)),
    symlink: (target, path) => (overrides.symlink ? overrides.symlink(target, path) : backing.symlink(target, path)),
    readlink: (path) => (overrides.readlink ? overrides.readlink(path) : backing.readlink(path)),
    readFile: (path, encoding) =>
      overrides.readFile ? overrides.readFile(path, encoding) : backing.readFile(path, encoding),
    rm: (path, options) => (overrides.rm ? overrides.rm(path, options) : backing.rm(path, options)),
  };
}

/** Reads a claim from `worktreesDir` and throws if the read operation fails. */
export async function readClaimOrThrow(
  worktreesDir: string,
  name: string,
  fs: OccupancyFileSystem,
): Promise<WorktreeClaimRecord | undefined> {
  const result = await readClaim(worktreesDir, name, { fs });
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
}
