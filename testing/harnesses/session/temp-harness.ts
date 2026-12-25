/**
 * Session fixtures on the real file system, for level-2 tests: a session store in a temp directory,
 * the non-git layout, a committed git checkout, and the built CLI.
 *
 * @module harnesses/session/temp-harness
 */

import { execa } from "execa";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { defaultSessionFileSystem } from "@/commands/session/file-system";
import type { SessionStatus } from "@/domains/session/types";
import { sessionsScopeDir } from "@/lib/state-store";
import { GIT_TEST_FLAGS, GIT_TEST_SUBCOMMANDS } from "@testing/harnesses/git-test-constants";
import { withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";
import { createSessionStore, type SessionMetadataOptions, type SessionStore } from "@testing/harnesses/session/harness";
import { createTempDir, removeTempDir, withTempDir } from "@testing/harnesses/with-temp-dir";

/** Absolute path to the built CLI entry the l2 session tests invoke via `node`. */
export const SESSION_CLI_ENTRY = join(process.cwd(), "bin/spx.js");

/** Captured streams and exit code of a built-executable CLI run. */
export interface SessionCliResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

/**
 * Runs the built `spx` executable through `node bin/spx.js` for l2 session
 * tests. execa pipes stdio, so the child sees no TTY unless a flag forces it.
 *
 * @param args - CLI arguments after the entry path.
 * @param input - Optional stdin content piped to the process.
 * @param cwd - Working directory for the run (defaults to the test process cwd).
 * @param env - Extra environment variables layered onto the child process.
 */
export async function runSessionCli(
  args: readonly string[],
  input?: string,
  cwd: string = process.cwd(),
  env?: Record<string, string>,
): Promise<SessionCliResult> {
  const result = await execa(process.execPath, [SESSION_CLI_ENTRY, ...args], { cwd, input, reject: false, env });
  return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode ?? 1 };
}

/** Commit message for the seed commit a session git fixture writes — a fixture value, not a git token. */
export const SESSION_FIXTURE_COMMIT_MESSAGE = "session cli fixture";

/**
 * Provisions a non-bare git worktree with a single seed commit and invokes
 * `callback` with its toplevel — the main checkout from which `spx session
 * handoff` is permitted. Composes `withGitWorktreeEnv`, removing the temp
 * directory on both the return and throw paths.
 */
export async function withCommittedGitCwd(callback: (cwd: string) => Promise<void>): Promise<void> {
  await withGitWorktreeEnv(async (gitEnv) => {
    await gitEnv.runGit([
      GIT_TEST_SUBCOMMANDS.COMMIT,
      GIT_TEST_FLAGS.ALLOW_EMPTY,
      GIT_TEST_FLAGS.COMMIT_MESSAGE,
      SESSION_FIXTURE_COMMIT_MESSAGE,
    ]);
    await callback(gitEnv.productDir);
  });
}

/** A session store in a temp directory. */
export interface SessionHarness extends SessionStore {
  /** Removes the temp directory and all contents. */
  cleanup(): Promise<void>;
}

/** Creates a session store in a temp directory, with one subdirectory per member of SESSION_STATUSES. */
export async function createSessionHarness(): Promise<SessionHarness> {
  const sessionsDir = await createTempDir("spx-session-harness-");
  return {
    ...await createSessionStore(sessionsDir, defaultSessionFileSystem),
    cleanup: () => removeTempDir(sessionsDir),
  };
}

/** Hands the callback a session store and an empty working directory, each in a temp directory. */
export async function withTempReconcileStore(
  callback: (context: { readonly harness: SessionHarness; readonly cwd: string }) => Promise<void>,
): Promise<void> {
  const harness = await createSessionHarness();
  try {
    await withTempDir("spx-reconcile-", (cwd) => callback({ harness, cwd }));
  } finally {
    await harness.cleanup();
  }
}

/**
 * Session environment rooted at a non-git temporary directory, laid out at the
 * `.spx/sessions/` fallback location `resolveSessionConfig` resolves to when the
 * working directory is outside a git repository.
 *
 * Invoke a session subcommand with `cwd` set to this directory and no
 * `--sessions-dir`, so config resolution falls back to the current directory and
 * emits its non-git diagnostic.
 */
export interface NonGitSessionEnv {
  /** Absolute path to the non-git working directory to invoke the CLI from. */
  readonly cwd: string;
  /** Returns the absolute path to a fallback status directory under `.spx/sessions/`. */
  statusDir(status: SessionStatus): string;
  /** Writes a session file with YAML front matter into the given fallback status directory. */
  writeSession(status: SessionStatus, id: string, opts?: SessionMetadataOptions): Promise<string>;
  /** Removes the temp directory and all contents. */
  cleanup(): Promise<void>;
}

/**
 * Creates a non-git session environment: a temp directory holding the
 * `.spx/sessions/{claimable,doing,archive}` fallback layout, with no git repository.
 */
export async function createNonGitSessionEnv(): Promise<NonGitSessionEnv> {
  const cwd = await createTempDir("spx-session-nongit-");
  const { statusDir, writeSession } = await createSessionStore(sessionsScopeDir(cwd), defaultSessionFileSystem);

  return {
    cwd,
    statusDir,
    writeSession,

    cleanup(): Promise<void> {
      return removeTempDir(cwd);
    },
  };
}

/** Materializes `entryPath` under `root` as a readable file, creating its parent directories. */
export async function writeReadableEntry(root: string, entryPath: string): Promise<void> {
  const absolute = join(root, entryPath);
  await mkdir(dirname(absolute), { recursive: true });
  await writeFile(absolute, `content of ${entryPath}`);
}
