import { join } from "node:path";

import { GIT_CEILING_DIRECTORIES_KEY, GIT_ENVIRONMENT_PREFIX } from "@/lib/git/environment";
import {
  GIT_TEST_CONFIG,
  GIT_TEST_FLAGS,
  GIT_TEST_REF,
  GIT_TEST_SUBCOMMANDS,
  readGit,
  runGit,
} from "@testing/harnesses/git-test-constants";
import { createTempDir, removeTempDir, withTempDir } from "@testing/harnesses/with-temp-dir";

const CONTAINER_PREFIX = "spx-worktree-layout-";
const SOURCE_PREFIX = "spx-worktree-layout-source-";
const BARE_REPO_SUFFIX = ".git";
const DEFAULT_BARE_NAME = "repo";
/** Commit message for the harness's seed commit — a fixture value, not a git CLI token. */
const INITIAL_COMMIT_MESSAGE = "init";
import { SEED_BRANCH, type WorktreeLayoutSpec } from "@testing/harnesses/worktree-layout/types";

export { SEED_BRANCH, type WorktreeLayoutSpec, type WorktreeSpec } from "@testing/harnesses/worktree-layout/types";

/** The provisioned layout: the container and each worktree's absolute path by name. */
export type WorktreeLayoutEnv = {
  /** The pool/repository container directory. */
  readonly container: string;
  /** Worktree name → absolute path. */
  readonly worktrees: Readonly<Record<string, string>>;
  /** The absolute path of the named worktree; throws when no such worktree was provisioned. */
  worktree(name: string): string;
};

type CapturedGitEnv = ReadonlyMap<string, string>;

export type DisposableWorktreeLayoutEnv = WorktreeLayoutEnv & {
  readonly cleanup: () => Promise<void>;
};

/**
 * Provisions a real git worktree layout in temp directories and returns the environment with an
 * explicit `cleanup()` hook so a Level 2 test file can build the fixture once in `beforeAll` and
 * dispose it in `afterAll`.
 */
export async function createWorktreeLayoutEnv(spec: WorktreeLayoutSpec): Promise<DisposableWorktreeLayoutEnv> {
  const captured = captureAndStripProcessGitEnv();
  const container = await createTempDir(CONTAINER_PREFIX);
  let source: string | undefined;
  try {
    source = await createTempDir(SOURCE_PREFIX);
    const headSha = await initSourceRepo(source);
    const worktrees = spec.bare
      ? await provisionBarePool(container, source, spec, headSha)
      : await provisionNonBareRepo(container, source, spec, headSha);
    return {
      container,
      worktrees,
      worktree(name) {
        if (!Object.hasOwn(worktrees, name)) {
          throw new Error(`No worktree named '${name}' in the provisioned layout`);
        }
        return worktrees[name];
      },
      async cleanup() {
        try {
          if (source !== undefined) await removeTempDir(source);
          await removeTempDir(container);
        } finally {
          restoreProcessGitEnv(captured);
        }
      },
    };
  } catch (error) {
    try {
      if (source !== undefined) await removeTempDir(source);
      await removeTempDir(container);
    } finally {
      restoreProcessGitEnv(captured);
    }
    throw error;
  }
}

/**
 * Provisions a real git worktree layout in temp directories, invokes the callback
 * with the container and each worktree's path, and removes the temp directories on
 * both the return and throw paths (composing on `withTempDir`). `GIT_*` process env
 * is stripped for the duration so a developer's git context cannot leak in, except
 * `GIT_CEILING_DIRECTORIES`, which keeps the caller's value so repository discovery stays bounded.
 */
export async function withWorktreeLayoutEnv(
  spec: WorktreeLayoutSpec,
  callback: (env: WorktreeLayoutEnv) => Promise<void>,
): Promise<void> {
  const captured = captureAndStripProcessGitEnv();
  try {
    await withTempDir(CONTAINER_PREFIX, (container) =>
      withTempDir(SOURCE_PREFIX, async (source) => {
        const headSha = await initSourceRepo(source);
        const worktrees = spec.bare
          ? await provisionBarePool(container, source, spec, headSha)
          : await provisionNonBareRepo(container, source, spec, headSha);
        await callback({
          container,
          worktrees,
          worktree(name) {
            if (!Object.hasOwn(worktrees, name)) {
              throw new Error(`No worktree named '${name}' in the provisioned layout`);
            }
            return worktrees[name];
          },
        });
      }));
  } finally {
    restoreProcessGitEnv(captured);
  }
}

/** Creates a non-bare source repository with one commit and returns its HEAD SHA. */
async function initSourceRepo(source: string): Promise<string> {
  await runGit(source, [GIT_TEST_SUBCOMMANDS.INIT, GIT_TEST_FLAGS.NEW_BRANCH, SEED_BRANCH]);
  await runGit(source, [GIT_TEST_SUBCOMMANDS.CONFIG, GIT_TEST_CONFIG.EMAIL_KEY, GIT_TEST_CONFIG.EMAIL]);
  await runGit(source, [GIT_TEST_SUBCOMMANDS.CONFIG, GIT_TEST_CONFIG.USER_NAME_KEY, GIT_TEST_CONFIG.USER_NAME]);
  await runGit(source, [
    GIT_TEST_SUBCOMMANDS.COMMIT,
    GIT_TEST_FLAGS.ALLOW_EMPTY,
    GIT_TEST_FLAGS.COMMIT_MESSAGE,
    INITIAL_COMMIT_MESSAGE,
  ]);
  return readGit(source, [GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_REF.HEAD_NAME]);
}

async function provisionBarePool(
  container: string,
  source: string,
  spec: WorktreeLayoutSpec,
  headSha: string,
): Promise<Record<string, string>> {
  const bareDir = join(container, `${spec.bareName ?? DEFAULT_BARE_NAME}${BARE_REPO_SUFFIX}`);
  await runGit(container, [GIT_TEST_SUBCOMMANDS.CLONE, GIT_TEST_FLAGS.BARE, source, bareDir]);
  await setOrigin(bareDir, spec.origin);
  const worktrees: Record<string, string> = {};
  for (const wt of spec.worktrees) {
    const path = join(container, wt.name);
    await addWorktree(bareDir, path, wt.branch, headSha);
    worktrees[wt.name] = path;
  }
  return worktrees;
}

async function provisionNonBareRepo(
  container: string,
  source: string,
  spec: WorktreeLayoutSpec,
  headSha: string,
): Promise<Record<string, string>> {
  const main = spec.worktrees.at(0);
  const linked = spec.worktrees.slice(1);
  if (main === undefined) {
    throw new Error("A non-bare worktree layout needs at least the main working tree");
  }
  const mainDir = join(container, main.name);
  await runGit(container, [GIT_TEST_SUBCOMMANDS.CLONE, source, mainDir]);
  await setOrigin(mainDir, spec.origin);
  if (main.branch !== undefined) {
    await runGit(mainDir, [GIT_TEST_SUBCOMMANDS.CHECKOUT, GIT_TEST_FLAGS.NEW_BRANCH, main.branch]);
  }
  const worktrees: Record<string, string> = { [main.name]: mainDir };
  for (const wt of linked) {
    const path = join(container, wt.name);
    await addWorktree(mainDir, path, wt.branch, headSha);
    worktrees[wt.name] = path;
  }
  return worktrees;
}

async function setOrigin(repoDir: string, origin: string | undefined): Promise<void> {
  if (origin === undefined) {
    // `git clone` creates the whole `remote "origin"` section (url + fetch); unsetting
    // only the url leaves the remote so `git remote get-url origin` returns "origin".
    // Remove the section so an omitted origin genuinely resolves no origin (and no
    // repository name). Tolerate the section being absent.
    try {
      await runGit(repoDir, [
        GIT_TEST_SUBCOMMANDS.CONFIG,
        GIT_TEST_FLAGS.REMOVE_SECTION,
        GIT_TEST_CONFIG.ORIGIN_SECTION,
      ]);
    } catch {
      // No origin section on this repository — nothing to remove.
    }
    return;
  }
  await runGit(repoDir, [GIT_TEST_SUBCOMMANDS.CONFIG, GIT_TEST_CONFIG.ORIGIN_URL_KEY, origin]);
}

/** Adds a worktree on a new branch, or detached at `headSha` when no branch is given. */
async function addWorktree(
  repoDir: string,
  path: string,
  branch: string | undefined,
  headSha: string,
): Promise<void> {
  const args = branch === undefined
    ? [GIT_TEST_SUBCOMMANDS.WORKTREE, GIT_TEST_SUBCOMMANDS.ADD, path, headSha]
    : [GIT_TEST_SUBCOMMANDS.WORKTREE, GIT_TEST_SUBCOMMANDS.ADD, GIT_TEST_FLAGS.NEW_BRANCH, branch, path, headSha];
  await runGit(repoDir, args);
}

function captureAndStripProcessGitEnv(): CapturedGitEnv {
  const captured = new Map<string, string>();
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key.startsWith(GIT_ENVIRONMENT_PREFIX) && key !== GIT_CEILING_DIRECTORIES_KEY) {
      captured.set(key, value);
      delete process.env[key];
    }
  }
  return captured;
}

function restoreProcessGitEnv(captured: CapturedGitEnv): void {
  for (const [key, value] of captured) {
    process.env[key] = value;
  }
}
