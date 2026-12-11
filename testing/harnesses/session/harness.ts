/**
 * Session test harness — reusable fixture factory for session tests.
 *
 * Writes session files and looks up status directories over any session file
 * system, and keeps a session store in memory for level-1 tests. All values
 * derive from SESSION_STATUSES and DEFAULT_CONFIG — no hardcoded status strings.
 *
 * @module session/testing/harness
 */

import { dirname, join } from "node:path";

import type { SessionFileSystem } from "@/commands/session/file-system";
import { DEFAULT_CONFIG } from "@/config/defaults";
import { buildSessionFrontMatterContent, stringifySessionFrontMatter } from "@/domains/session/create";
import {
  DEFAULT_PRIORITY,
  SESSION_FILE_ENCODING,
  SESSION_OUTPUT_MARKER,
  SESSION_STATUSES,
  type SessionPriority,
  type SessionStatus,
} from "@/domains/session/types";
import type { HandoffHeaderFixture } from "@testing/generators/session/session";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { DEFAULT_GIT_DEPS_BRANCH } from "@testing/harnesses/session/git-deps";
import { createInMemorySessionFileSystem } from "@testing/harnesses/session/in-memory-file-system";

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

/** Internal fields the JSON list output must not leak. */
export const SESSION_FORBIDDEN_JSON_RECORD_FIELD = {
  PATH: "path",
  METADATA: "metadata",
} as const;

/** The `<HANDOFF_ID>` tag `spx session handoff` emits on success, carrying the session id. */
export const HANDOFF_ID_TAG_PATTERN = new RegExp(
  String
    .raw`<${SESSION_OUTPUT_MARKER.HANDOFF_ID}>\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}</${SESSION_OUTPUT_MARKER.HANDOFF_ID}>`,
);

/** A session id that resolves to no session file, exercising the per-id failure path. */
export const ABSENT_SESSION_ID = "nonexistent";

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

/** A session store and the operations that arrange and observe it, over one session file system. */
export interface SessionStore {
  /** Absolute path to the sessions root directory. */
  readonly sessionsDir: string;

  /** The file system the sessions live in, for the session commands to use. */
  readonly fs: SessionFileSystem;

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

  /** The exact content of the session `id` in the given status directory. */
  readSession(status: SessionStatus, id: string): Promise<string>;

  /** Whether the session `id` currently has a file in the given status directory. */
  isInStatus(status: SessionStatus, id: string): Promise<boolean>;
}

/** Creates the store at `sessionsDir` in `fs`, with one subdirectory per member of SESSION_STATUSES. */
export async function createSessionStore(sessionsDir: string, fs: SessionFileSystem): Promise<SessionStore> {
  const statusDir = (status: SessionStatus): string => join(sessionsDir, statusDirs[status]);
  const sessionFile = (status: SessionStatus, id: string): string => join(statusDir(status), `${id}.md`);

  for (const status of SESSION_STATUSES) await fs.mkdir(statusDir(status), { recursive: true });

  const writeRawSession = async (status: SessionStatus, id: string, content: string): Promise<string> => {
    const filePath = sessionFile(status, id);
    await fs.writeFile(filePath, content, SESSION_FILE_ENCODING);
    return filePath;
  };

  return {
    sessionsDir,
    fs,
    statusDir,
    writeRawSession,

    async writeSession(status, id, opts = {}) {
      const frontMatter = stringifySessionFrontMatter({
        priority: opts.priority ?? DEFAULT_PRIORITY,
        git_ref: opts.git_ref ?? DEFAULT_GIT_DEPS_BRANCH,
        goal: opts.goal ?? `Goal for ${id}`,
        next_step: opts.next_step ?? `Next step for ${id}`,
        specs: opts.specs,
        files: opts.files,
      });
      const lines = [...frontMatter.split("\n"), ...(opts.extraYaml ?? [])];
      return writeRawSession(status, id, buildSessionFrontMatterContent(lines, `# Session ${id}\n`));
    },

    readSession: async (status, id) => fs.readFile(sessionFile(status, id), SESSION_FILE_ENCODING),

    async isInStatus(status, id) {
      try {
        return (await fs.stat(sessionFile(status, id))).isFile();
      } catch {
        return false;
      }
    },
  };
}

const IN_MEMORY_DIRECTORY = {
  SESSIONS: "sessions",
  PRODUCT: "product",
} as const;

/** A session store held in memory, beside an empty working directory in the same file system. */
export interface InMemorySessionHarness extends SessionStore {
  /** Absolute path to the working directory, empty until a test writes to it. */
  readonly productDir: string;

  /** Writes a file at a path relative to the working directory, creating its parent directories. */
  writeProductFile(relativePath: string, content: string): Promise<string>;
}

/** Creates an empty session store in memory, with one subdirectory per member of SESSION_STATUSES. */
export async function createInMemorySessionHarness(): Promise<InMemorySessionHarness> {
  const fs = createInMemorySessionFileSystem();
  const root = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const productDir = join(root, IN_MEMORY_DIRECTORY.PRODUCT);
  await fs.mkdir(productDir, { recursive: true });

  return {
    ...await createSessionStore(join(root, IN_MEMORY_DIRECTORY.SESSIONS), fs),
    productDir,

    async writeProductFile(relativePath, content) {
      const filePath = join(productDir, relativePath);
      await fs.mkdir(dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, content, SESSION_FILE_ENCODING);
      return filePath;
    },
  };
}
