/**
 * Level-2 harness for the recording git runner's real boundary: it builds a real repository from a
 * generated history, writes and clones its bundle, and runs read commands through real git.
 *
 * The committed bundle at `RECORDING_GIT_RUNNER_BUNDLE` holds the repository of the history the
 * scenario samples; `buildRepository` and `bundleRepository` write it again from that history.
 *
 * @module harnesses/test-environment/git-boundary
 */

import { dirname, join, resolve } from "node:path";

import { nodeFileTree } from "@/lib/file-system/file-tree";
import { defaultGitDependencies, type ExecResult, GIT_ROOT_COMMAND } from "@/lib/git/root";
import type { RepositoryHistory } from "@testing/generators/test-environment/recording-git-runner";
import { PRODUCT_ROOT } from "@testing/harnesses/constants";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";

/** The committed bundle of the repository the real-boundary scenario clones. */
export const RECORDING_GIT_RUNNER_BUNDLE = resolve(
  PRODUCT_ROOT,
  "testing/fixtures/test-environment/recording-git-runner/repository.bundle",
);

const COMMIT_IDENTITY = ["-c", "user.name=spx", "-c", "user.email=spx@localhost", "-c", "commit.gpgsign=false"];
const FIXED_AUTHOR_DATE = "--date=2000-01-01T00:00:00Z";
const HEAD = "HEAD";
const TEMP_DIR_PREFIX = "spx-recording-git-runner-";
const COMMITTED_CLONE = "committed";
const BUILT_REPOSITORY = "built";
const BUILT_BUNDLE = "built.bundle";
const BUILT_CLONE = "built-clone";

/** The two clones the real-boundary scenario reads: of the committed bundle, and of a bundle built from the history now. */
export type GitBoundary = {
  readonly root: string;
  readonly committedClone: string;
  readonly builtClone: string;
};

async function git(cwd: string, args: readonly string[]): Promise<ExecResult> {
  const result = await defaultGitDependencies.execa(GIT_ROOT_COMMAND.EXECUTABLE, [...args], { cwd, reject: false });
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${result.stderr}`);
  }
  return result;
}

/** Builds a repository in `dir` whose branch holds the history's commits, oldest first. */
export async function buildRepository(history: RepositoryHistory, dir: string): Promise<void> {
  await git(dirname(dir), ["init", "--quiet", "--initial-branch", history.branch, dir]);
  for (const commit of history.commits) {
    for (const [path, text] of Object.entries(commit.files)) await nodeFileTree.writeText(join(dir, path), text);
    await git(dir, ["add", "--all"]);
    await git(dir, [...COMMIT_IDENTITY, "commit", "--quiet", FIXED_AUTHOR_DATE, "--message", commit.subject]);
  }
}

/** Writes the bundle of the repository in `dir`, holding `HEAD` and the history's branch, to `bundlePath`. */
export async function bundleRepository(history: RepositoryHistory, dir: string, bundlePath: string): Promise<void> {
  await git(dir, ["bundle", "create", "--quiet", bundlePath, HEAD, history.branch]);
}

/** Clones the bundle into `dir`. */
export async function cloneBundle(bundlePath: string, dir: string): Promise<void> {
  await git(dirname(dir), ["clone", "--quiet", bundlePath, dir]);
}

/** Runs one git command in `cwd` through real git and returns its result, whatever its exit code. */
export function runRealGit(cwd: string, args: readonly string[]): Promise<ExecResult> {
  return defaultGitDependencies.execa(GIT_ROOT_COMMAND.EXECUTABLE, [...args], { cwd, reject: false });
}

/** Clones the committed bundle, and builds, bundles and clones the history's repository, once, under one temp root. */
export async function prepareGitBoundary(history: RepositoryHistory): Promise<GitBoundary> {
  const root = await createTempDir(TEMP_DIR_PREFIX);
  const boundary = { root, committedClone: join(root, COMMITTED_CLONE), builtClone: join(root, BUILT_CLONE) };
  await cloneBundle(RECORDING_GIT_RUNNER_BUNDLE, boundary.committedClone);
  await buildRepository(history, join(root, BUILT_REPOSITORY));
  await bundleRepository(history, join(root, BUILT_REPOSITORY), join(root, BUILT_BUNDLE));
  await cloneBundle(join(root, BUILT_BUNDLE), boundary.builtClone);
  return boundary;
}

/** Removes the boundary's temp root. */
export function removeGitBoundary(boundary: GitBoundary): Promise<void> {
  return removeTempDir(boundary.root);
}
