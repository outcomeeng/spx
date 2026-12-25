/**
 * Session-reconciliation harness: controlled probe boundaries and store
 * observations for the reconcile evidence.
 *
 * The controlled implementations here are Stage-5 failure simulations at the
 * injected boundaries `spx/17-state.adr.md` declares — a git runner whose
 * lookup fails fatally, and an entry reader whose read fails for a reason
 * outside the absent/directory codes. They expose outcomes and observations
 * only; every verdict predicate stays in the executed test files.
 *
 * @module testing/harnesses/session/reconcile
 */

import { join, relative, resolve } from "node:path";

import type { SessionFileSystem } from "@/commands/session/file-system";
import type { ReconcileDependencies } from "@/commands/session/reconcile";
import { SESSION_FILE_ENCODING } from "@/domains/session/types";
import type { GitDependencies } from "@/lib/git/root";
import { compareAsciiStrings } from "@/lib/state-store";
import { createInMemorySessionHarness, type InMemorySessionHarness } from "@testing/harnesses/session/harness";

/** Git's documented fatal exit status — a lookup git cannot answer. */
export const GIT_FATAL_EXIT_CODE = 128;

const GIT_FATAL_STDERR = "fatal: not a git repository";

/** The Node error code for a read denied by permissions — a non-absent, non-directory read failure. */
const ENTRY_PERMISSION_ERROR_CODE = "EACCES";

/**
 * A git runner whose every invocation reports git's fatal exit — the
 * failure-simulation double for a branch lookup git cannot answer.
 */
export function createFatalGitDeps(): GitDependencies {
  return {
    execa: async () => ({
      exitCode: GIT_FATAL_EXIT_CODE,
      stdout: "",
      stderr: GIT_FATAL_STDERR,
    }),
  };
}

/**
 * Reconcile read boundaries that read entries through `fs`, except the named
 * path, whose read fails with a permission error — the failure-simulation
 * double for an entry unreadable for a reason other than absence or being a
 * directory.
 */
export function createUnreadableEntryReconcileDeps(
  git: GitDependencies,
  fs: SessionFileSystem,
  cwd: string,
  unreadablePath: string,
): ReconcileDependencies {
  const unreadableAbsolute = resolve(cwd, unreadablePath);
  return {
    git,
    readFile: async (path, encoding) => {
      if (path === unreadableAbsolute) {
        throw Object.assign(new Error(`${ENTRY_PERMISSION_ERROR_CODE}: permission denied, open '${path}'`), {
          code: ENTRY_PERMISSION_ERROR_CODE,
        });
      }
      return fs.readFile(path, encoding);
    },
  };
}

/** Reconcile read boundaries that read entries through `fs`, with the supplied git runner. */
export function createReconcileDeps(git: GitDependencies, fs: SessionFileSystem): ReconcileDependencies {
  return { git, readFile: async (path, encoding) => fs.readFile(path, encoding) };
}

/** The session store and working directory one reconcile case runs against. */
export interface ReconcileStoreContext {
  readonly harness: InMemorySessionHarness;
  readonly cwd: string;
}

/** Runs `callback` against a fresh session store and an empty working directory, both held in memory. */
export async function withReconcileStore<T>(
  callback: (context: ReconcileStoreContext) => Promise<T>,
): Promise<T> {
  const harness = await createInMemorySessionHarness();
  return callback({ harness, cwd: harness.productDir });
}

/**
 * A byte-level observation of a directory tree in `fs`: every file's path
 * relative to `root`, mapped to its content, sorted by path.
 */
export async function snapshotDirectory(
  fs: SessionFileSystem,
  root: string,
): Promise<ReadonlyArray<readonly [string, string]>> {
  const entries: Array<readonly [string, string]> = [];
  const collect = async (directory: string): Promise<void> => {
    for (const name of await fs.readdir(directory)) {
      const path = join(directory, name);
      if ((await fs.stat(path)).isDirectory()) await collect(path);
      else entries.push([relative(root, path), await fs.readFile(path, SESSION_FILE_ENCODING)]);
    }
  };
  await collect(root);
  return entries.sort(([left], [right]) => compareAsciiStrings(left, right));
}
