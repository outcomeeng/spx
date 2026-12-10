/**
 * The root every temp directory of a test lies under, and the guard that keeps the temp-directory
 * primitive below it.
 *
 * @module testing/harnesses/temp-root
 */

import { tmpdir } from "node:os";
import { resolve, sep } from "node:path";

/** The resolved OS temp root. */
export const TEMP_ROOT = resolve(tmpdir());

const TEMP_ROOT_WITH_SEPARATOR = TEMP_ROOT.endsWith(sep) ? TEMP_ROOT : TEMP_ROOT + sep;

/** The resolved path, when it lies below the OS temp root; throws, naming the path, when it does not. */
export function requireBelowTempRoot(path: string): string {
  const resolved = resolve(path);
  if (!resolved.startsWith(TEMP_ROOT_WITH_SEPARATOR)) {
    throw new Error(`Refusing a temp directory outside os.tmpdir(): ${resolved}`);
  }
  return resolved;
}
