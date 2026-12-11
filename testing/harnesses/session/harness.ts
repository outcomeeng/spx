/**
 * Session test harness — reusable fixture factory for session tests.
 *
 * Provides temp directory creation, session file writing, and status directory
 * lookup. All values derive from SESSION_STATUSES and DEFAULT_CONFIG — no
 * hardcoded status strings.
 *
 * @module session/testing/harness
 */

import { execa } from "execa";
import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { DEFAULT_CONFIG } from "@/config/defaults";
import { buildSessionFrontMatterContent, stringifySessionFrontMatter } from "@/domains/session/create";
import {
  DEFAULT_PRIORITY,
  SESSION_OUTPUT_MARKER,
  SESSION_STATUSES,
  type SessionPriority,
  type SessionStatus,
} from "@/domains/session/types";
import { sessionsScopeDir } from "@/lib/state-store";
import type { HandoffHeaderFixture } from "@testing/generators/session/session";
import { GIT_TEST_FLAGS, GIT_TEST_SUBCOMMANDS } from "@testing/harnesses/git-test-constants";
import { withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";
import { DEFAULT_GIT_DEPS_BRANCH } from "@testing/harnesses/session/git-deps";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";

export {
  createSessionGitDeps,
  DEFAULT_GIT_DEPS_BRANCH,
  HEAD_SHA,
  ORIGIN_DEFAULT_SHA,
  SESSION_GIT_DEPS_PATHS,
  type SessionGitDepsOverrides,
  WORKTREE_KIND,
  type WorktreeKind,
} from "@testing/harnesses/session/git-deps";

const { statusDirs } = DEFAULT_CONFIG.sessions;

/** Absolute path to the built CLI entry the l2 session tests invoke via `node`. */
export const SESSION_CLI_ENTRY = join(process.cwd(), "bin/spx.js");

/** Internal fields the JSON list output must not leak. */
export const SESSION_FORBIDDEN_JSON_RECORD_FIELD = {
  PATH: "path",
  METADATA: "metadata",
} as const;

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
  const result = await execa("node", [SESSION_CLI_ENTRY, ...args], { cwd, input, reject: false, env });
  return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode ?? 1 };
}

/** Commit message for the seed commit a session git fixture writes — a fixture value, not a git token. */
export const SESSION_FIXTURE_COMMIT_MESSAGE = "session cli fixture";

/** The `<HANDOFF_ID>` tag `spx session handoff` emits on success, carrying the session id. */
export const HANDOFF_ID_TAG_PATTERN = new RegExp(
  String
    .raw`<${SESSION_OUTPUT_MARKER.HANDOFF_ID}>\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}</${SESSION_OUTPUT_MARKER.HANDOFF_ID}>`,
);

/** A session id that resolves to no session file, exercising the per-id failure path. */
export const ABSENT_SESSION_ID = "nonexistent";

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

export function buildSessionMarkdownBody(title: string): string {
  return `# ${title}`;
}

/**
 * Compose stdin input for `spx session handoff` per the JSON-prefix input
 * contract: a single-line JSON object holding caller-supplied structured
 * fields, followed by a newline, followed by the body bytes verbatim.
 *
 * Uses `JSON.stringify` so every caller string is unambiguously quoted by
 * definition — no plain-scalar ambiguity, no `#`-as-comment truncation, no
 * leading-character traps.
 */
export function buildHandoffStdin(header: HandoffHeaderFixture, body: string): string {
  return `${JSON.stringify(header)}\n${body}`;
}

/**
 * Metadata options for writing a session file.
 */
export interface SessionMetadataOptions {
  /** Priority level. Defaults to medium. */
  priority?: SessionPriority;
  /** Git ref the session was cut from — a branch name or a commit SHA. */
  git_ref?: string;
  /** Handoff goal. */
  goal?: string;
  /** First next action. */
  next_step?: string;
  /** Spec paths to inject on pickup. */
  specs?: readonly string[];
  /** File paths to inject on pickup. */
  files?: readonly string[];
  /** Additional YAML fields as raw string lines. */
  extraYaml?: string[];
}

/**
 * Writes a session file with composed YAML front matter into
 * `join(baseDir, statusDirs[status])`. Shared by the explicit-`sessionsDir`
 * harness and the non-git fallback environment so both compose front matter the
 * same way.
 */
async function writeSessionFileAt(
  baseDir: string,
  status: SessionStatus,
  id: string,
  opts: SessionMetadataOptions,
): Promise<string> {
  const frontMatter = stringifySessionFrontMatter({
    priority: opts.priority ?? DEFAULT_PRIORITY,
    git_ref: opts.git_ref ?? DEFAULT_GIT_DEPS_BRANCH,
    goal: opts.goal ?? `Goal for ${id}`,
    next_step: opts.next_step ?? `Next step for ${id}`,
    specs: opts.specs,
    files: opts.files,
  });
  const lines = [
    ...frontMatter.split("\n"),
    ...(opts.extraYaml ?? []),
  ];
  const content = buildSessionFrontMatterContent(lines, `# Session ${id}\n`);
  const filePath = join(baseDir, statusDirs[status], `${id}.md`);
  await writeFile(filePath, content);
  return filePath;
}

/**
 * Session test harness interface.
 */
export interface SessionHarness {
  /** Absolute path to the temp sessions root directory. */
  readonly sessionsDir: string;

  /** Returns the absolute path to the directory for the given status. */
  statusDir(status: SessionStatus): string;

  /** Writes a session file with YAML front matter in the given status directory. */
  writeSession(status: SessionStatus, id: string, opts?: SessionMetadataOptions): Promise<string>;

  /**
   * Writes a session file with the exact `content` bytes in the given status
   * directory. Unlike `writeSession`, this performs no frontmatter composition,
   * so it can materialize sessions of any frontmatter shape — frontmatter that
   * omits a declared key or carries keys absent from the current shape — that
   * the structured writer cannot produce.
   */
  writeRawSession(status: SessionStatus, id: string, content: string): Promise<string>;

  /** Whether the session `id` currently has a file in the given status directory. */
  isInStatus(status: SessionStatus, id: string): Promise<boolean>;

  /** Removes the temp directory and all contents. */
  cleanup(): Promise<void>;
}

/**
 * Creates a session test harness with a temp directory containing
 * one subdirectory per member of SESSION_STATUSES.
 *
 * @returns A harness with helpers for writing sessions and cleanup
 */
export async function createSessionHarness(): Promise<SessionHarness> {
  const sessionsDir = await createTempDir("spx-session-harness-");

  // Create one subdirectory per status, derived from DEFAULT_CONFIG
  for (const status of SESSION_STATUSES) {
    await mkdir(join(sessionsDir, statusDirs[status]), { recursive: true });
  }

  return {
    sessionsDir,

    statusDir(status: SessionStatus): string {
      return join(sessionsDir, statusDirs[status]);
    },

    writeSession(
      status: SessionStatus,
      id: string,
      opts: SessionMetadataOptions = {},
    ): Promise<string> {
      return writeSessionFileAt(sessionsDir, status, id, opts);
    },

    async writeRawSession(
      status: SessionStatus,
      id: string,
      content: string,
    ): Promise<string> {
      const filePath = join(sessionsDir, statusDirs[status], `${id}.md`);
      await writeFile(filePath, content);
      return filePath;
    },

    async isInStatus(status: SessionStatus, id: string): Promise<boolean> {
      try {
        await access(join(sessionsDir, statusDirs[status], `${id}.md`));
        return true;
      } catch {
        return false;
      }
    },

    cleanup(): Promise<void> {
      return removeTempDir(sessionsDir);
    },
  };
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
  const sessionsRoot = sessionsScopeDir(cwd);
  for (const status of SESSION_STATUSES) {
    await mkdir(join(sessionsRoot, statusDirs[status]), { recursive: true });
  }

  return {
    cwd,

    statusDir(status: SessionStatus): string {
      return join(sessionsRoot, statusDirs[status]);
    },

    writeSession(
      status: SessionStatus,
      id: string,
      opts: SessionMetadataOptions = {},
    ): Promise<string> {
      return writeSessionFileAt(sessionsRoot, status, id, opts);
    },

    cleanup(): Promise<void> {
      return removeTempDir(cwd);
    },
  };
}
