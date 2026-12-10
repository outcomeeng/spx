import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";

import { requireBelowTempRoot, TEMP_ROOT } from "@testing/harnesses/temp-root";

/**
 * The base cleanup-owning temp-directory primitive: creates a fresh directory under
 * `os.tmpdir()`, invokes the callback with its path, removes the directory on both the
 * return and throw paths, and returns the callback's result. A cleanup failure is swallowed
 * so it never masks the callback's own result or error. Callback-scoped harnesses compose
 * on this primitive.
 */
export async function withTempDir<T>(
  prefix: string,
  callback: (dir: string) => Promise<T>,
): Promise<T> {
  const dir = await createTempDir(prefix);
  try {
    return await callback(dir);
  } finally {
    await removeTempDir(dir).catch(() => {});
  }
}

/**
 * Creates a fresh directory under `os.tmpdir()` for harnesses whose lifecycle cannot use the
 * callback-scoped `withTempDir` — a factory harness that returns a handle creates here and
 * removes through `removeTempDir`.
 */
export async function createTempDir(prefix: string): Promise<string> {
  requireBelowTempRoot(join(TEMP_ROOT, prefix));
  return mkdtemp(join(TEMP_ROOT, prefix));
}

/**
 * Removes a temp directory, refusing any resolved path that does not live under `os.tmpdir()`.
 */
export async function removeTempDir(dir: string): Promise<void> {
  await rm(requireBelowTempRoot(dir), { recursive: true, force: true });
}
