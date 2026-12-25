/**
 * Level-2 harness for the recording git runner's real boundary: it reads the committed history
 * fixture, clones the committed bundle of that history once, and runs read commands through real git.
 *
 * `repository.bundle` holds the repository whose branch carries the commits `history.json` lists,
 * so the scripted state derived from the history and the clone of the bundle describe one repository.
 *
 * @module harnesses/test-environment/git-boundary
 */

import { dirname, join, resolve } from "node:path";

import { nodeFileTree } from "@/lib/file-system/file-tree";
import { defaultGitDependencies, type ExecResult, GIT_ROOT_COMMAND } from "@/lib/git/root";
import type { RepositoryHistory } from "@testing/generators/test-environment/recording-git-runner";
import { PRODUCT_ROOT } from "@testing/harnesses/constants";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";

const FIXTURE_DIRECTORY = resolve(PRODUCT_ROOT, "testing/fixtures/test-environment/recording-git-runner");
const BUNDLE_FILE = "repository.bundle";
const HISTORY_FILE = "history.json";
const TEMP_DIR_PREFIX = "spx-recording-git-runner-";
const CLONE_DIRECTORY = "clone";

/** The clone of the committed bundle the real-boundary scenario reads, under one temp root. */
export type GitBoundary = {
  readonly root: string;
  readonly clone: string;
};

/** The history the committed bundle holds. */
export async function readRepositoryHistoryFixture(): Promise<RepositoryHistory> {
  return JSON.parse(await nodeFileTree.readText(join(FIXTURE_DIRECTORY, HISTORY_FILE))) as RepositoryHistory;
}

/** Clones the committed bundle once under a fresh temp root. */
export async function prepareGitBoundary(): Promise<GitBoundary> {
  const root = await createTempDir(TEMP_DIR_PREFIX);
  const clone = join(root, CLONE_DIRECTORY);
  const result = await defaultGitDependencies.execa(
    GIT_ROOT_COMMAND.EXECUTABLE,
    ["clone", "--quiet", join(FIXTURE_DIRECTORY, BUNDLE_FILE), clone],
    { cwd: dirname(clone), reject: false },
  );
  if (result.exitCode !== 0) throw new Error(`git clone of the committed bundle failed: ${result.stderr}`);
  return { root, clone };
}

/** Removes the boundary's temp root. */
export function removeGitBoundary(boundary: GitBoundary): Promise<void> {
  return removeTempDir(boundary.root);
}

/** Runs one git command in `cwd` through real git and returns its result, whatever its exit code. */
export function runRealGit(cwd: string, args: readonly string[]): Promise<ExecResult> {
  return defaultGitDependencies.execa(GIT_ROOT_COMMAND.EXECUTABLE, [...args], { cwd, reject: false });
}
