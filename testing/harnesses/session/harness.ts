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
import {
  GIT_COMMON_DIR_ARGS,
  GIT_CORE_BARE_ARGS,
  GIT_CURRENT_BRANCH_ARGS,
  GIT_HEAD_SHA_ARGS,
  GIT_ORIGIN_HEAD_REF_ARGS,
  GIT_REMOTE_GET_URL_ORIGIN_ARGS,
  GIT_ROOT_COMMAND,
  GIT_SHOW_TOPLEVEL_ARGS,
  GIT_STATUS_PORCELAIN_ARGS,
  type GitDependencies,
  REMOTE_ORIGIN_REF_PREFIX,
} from "@/lib/git/root";
import type { HandoffHeaderFixture } from "@testing/generators/session/session";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createInMemorySessionFileSystem } from "@testing/harnesses/session/in-memory-file-system";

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

/** Worktree kind the handoff git-context double simulates. */
export const WORKTREE_KIND = {
  MAIN_CHECKOUT: "main-checkout",
  NON_MAIN: "non-main",
} as const;

export type WorktreeKind = (typeof WORKTREE_KIND)[keyof typeof WORKTREE_KIND];

/**
 * Caller-overridable git state for the handoff git-context double.
 *
 * The double simulates the worktree kind, HEAD state, default branch, and
 * working-tree cleanliness that `spx session handoff` reads when it resolves
 * `git_ref` and applies the handoff-base gate. Defaults represent the common
 * case: the main checkout on `main` with a clean tree.
 */
export interface SessionGitDepsOverrides {
  /** Main checkout (working tree at the Git common-dir product root) or non-main checkout. Default main checkout. */
  readonly worktreeKind?: WorktreeKind;
  /** Checked-out branch name, or `null` when HEAD is detached. Default "main". */
  readonly branch?: string | null;
  /** Working tree clean (empty `git status --porcelain`). Default `true`. */
  readonly clean?: boolean;
  /** Default branch name resolved from `origin/HEAD`. Default "main". */
  readonly defaultBranch?: string;
  /** When HEAD is detached, whether it sits at the tip of `origin/<defaultBranch>`. Default `false`. */
  readonly detachedAtDefaultTip?: boolean;
  /**
   * Exact remote-branch names (no `origin/` prefix) that exist on `origin` — the
   * double answers `show-ref --verify --quiet refs/remotes/origin/<name>` with
   * exit 0 for each. Any other ref — including a revision expression like
   * `<name>~1` — falls through to a non-zero exit, modeling a branch the
   * handoff's explicit-ref verification cannot find on `origin`. Default empty.
   */
  readonly originWorkBranches?: readonly string[];
}

// Toplevel + common-dir pairs for a non-bare repository: `dirname(commonDir) ===
// toplevel` holds only for the main working tree (`/repo`), so it is the main
// checkout and the linked worktree is not.
const MAIN_CHECKOUT_TOPLEVEL = "/repo";
const NON_MAIN_TOPLEVEL = "/repo/.worktrees/wt";
const SHARED_COMMON_DIR = "/repo/.git";
/** `core.bare` for the non-bare repository the double simulates. */
const NON_BARE_CORE_BARE = "false";
/** The `origin` URL the double returns; a non-bare repository's designation ignores it. */
const SIMULATED_ORIGIN_URL = "https://github.com/example/repo.git";

export const SESSION_GIT_DEPS_PATHS = {
  MAIN_CHECKOUT_TOPLEVEL,
  NON_MAIN_TOPLEVEL,
  SHARED_COMMON_DIR,
} as const;

/** Distinct 40-hex SHAs so "HEAD is at the default tip" is decided by equality, not coincidence. */
export const HEAD_SHA = "1111111111111111111111111111111111111111";
export const ORIGIN_DEFAULT_SHA = "2222222222222222222222222222222222222222";

export const DEFAULT_GIT_DEPS_BRANCH = "main";
const DEFAULT_GIT_DEPS_DEFAULT_BRANCH = "main";
const DIRTY_PORCELAIN_LINE = " M file.txt";
const DETACHED_HEAD_REF = "HEAD";

/**
 * Builds a `GitDependencies` double that returns canned `git` output for the
 * command set the handoff-base resolution consults:
 *
 * - `rev-parse --show-toplevel` / `rev-parse --git-common-dir` — worktree kind
 * - `rev-parse --abbrev-ref HEAD` — branch name, or `HEAD` when detached
 * - `rev-parse HEAD` — the HEAD commit SHA
 * - `symbolic-ref --short refs/remotes/origin/HEAD` — `origin/<default>`
 * - `rev-parse origin/<default>` — the default branch's tip SHA
 * - `status --porcelain` — empty when the working tree is clean
 *
 * This is the canonical Stage-5 Exception-1 (external-system) substitute used
 * by the session handoff tests under `tests/`. Any other `git` invocation
 * returns a non-zero exit code so unexpected git calls surface as test failures
 * rather than silent success.
 */
export function createSessionGitDeps(overrides: SessionGitDepsOverrides = {}): GitDependencies {
  const worktreeKind = overrides.worktreeKind ?? WORKTREE_KIND.MAIN_CHECKOUT;
  let branch: string | null = DEFAULT_GIT_DEPS_BRANCH;
  if (overrides.branch !== undefined) {
    branch = overrides.branch;
  }
  const clean = overrides.clean ?? true;
  const defaultBranch = overrides.defaultBranch ?? DEFAULT_GIT_DEPS_DEFAULT_BRANCH;
  const detachedAtDefaultTip = overrides.detachedAtDefaultTip ?? false;
  const originWorkRefs = (overrides.originWorkBranches ?? []).map((name) => `${REMOTE_ORIGIN_REF_PREFIX}${name}`);

  const toplevel = worktreeKind === WORKTREE_KIND.MAIN_CHECKOUT ? MAIN_CHECKOUT_TOPLEVEL : NON_MAIN_TOPLEVEL;
  const headSha = branch === null && detachedAtDefaultTip ? ORIGIN_DEFAULT_SHA : HEAD_SHA;
  const originDefaultRef = `origin/${defaultBranch}`;

  // Each answer is keyed by the exact arg vector production runs, from `@/lib/git/root`, so the double
  // tracks the pinned command set; any other vector, such as a remote-branch probe for a branch not on
  // `origin` or for a revision expression like `<branch>~1`, has no answer and exits non-zero.
  const answers = new Map<string, string>(
    ([
      [GIT_SHOW_TOPLEVEL_ARGS, toplevel],
      [GIT_COMMON_DIR_ARGS, SHARED_COMMON_DIR],
      [GIT_CURRENT_BRANCH_ARGS, branch ?? DETACHED_HEAD_REF],
      [GIT_ORIGIN_HEAD_REF_ARGS, originDefaultRef],
      [GIT_STATUS_PORCELAIN_ARGS, clean ? "" : DIRTY_PORCELAIN_LINE],
      [[GIT_ROOT_COMMAND.REV_PARSE, originDefaultRef], ORIGIN_DEFAULT_SHA],
      ...originWorkRefs.map((ref): readonly [readonly string[], string] => [
        [GIT_ROOT_COMMAND.SHOW_REF, GIT_ROOT_COMMAND.VERIFY, GIT_ROOT_COMMAND.QUIET, ref],
        "",
      ]),
      [GIT_HEAD_SHA_ARGS, headSha],
      [GIT_REMOTE_GET_URL_ORIGIN_ARGS, SIMULATED_ORIGIN_URL],
      [GIT_CORE_BARE_ARGS, NON_BARE_CORE_BARE],
    ] satisfies readonly (readonly [readonly string[], string])[]).map((
      [args, stdout],
    ) => [JSON.stringify(args), stdout]),
  );

  return {
    execa: async (_command, args) => {
      const stdout = answers.get(JSON.stringify(args));
      return stdout === undefined
        ? { exitCode: 1, stdout: "", stderr: "" }
        : { exitCode: 0, stdout, stderr: "" };
    },
  };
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
