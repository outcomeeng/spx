/**
 * A directory that lies outside `os.tmpdir()`, for tests that ask the temp-directory primitive to
 * remove a path it must refuse.
 *
 * @module harnesses/test-environment/outside-directory
 */

import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { PRODUCT_ROOT } from "@testing/harnesses/constants";

/** The gitignored directory of this checkout the outside directory is created in. */
const PARENT_DIRECTORY = join(PRODUCT_ROOT, ".spx");
const DIRECTORY_PREFIX = "outside-temp-root-";
const MARKER_FILE = "kept";

/** A directory outside the temp root that holds one file. */
export interface OutsideDirectory {
  readonly path: string;
  /** Whether the directory still holds the file it was created with. */
  isIntact(): boolean;
}

/** Creates the directory for the callback, and removes it and its one file afterwards. */
export async function withOutsideDirectory<T>(callback: (directory: OutsideDirectory) => Promise<T>): Promise<T> {
  const path = join(PARENT_DIRECTORY, `${DIRECTORY_PREFIX}${randomUUID()}`);
  const marker = join(path, MARKER_FILE);
  await mkdir(path, { recursive: true });
  await writeFile(marker, "");
  try {
    return await callback({ path, isIntact: () => existsSync(marker) });
  } finally {
    if (existsSync(marker)) await unlink(marker);
    if (existsSync(path)) await rmdir(path);
  }
}
