/**
 * The tracked files under a `scripts/` folder at the root of a repository, listed by real git.
 *
 * @module testing/harnesses/root-scripts-folder
 */

import { defaultGitDependencies } from "@/lib/git/root";
import { listTrackedPaths } from "@/lib/git/tracked-paths";
import type { RootScriptsFolderScenario } from "@testing/generators/root-scripts-folder";
import { type GitWorktreeEnv, withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";

const ROOT_SCRIPTS_FOLDER = "scripts/";
const EMPTY_FILE = "";

export async function listTrackedRootScripts(productDir: string): Promise<readonly string[]> {
  const tracked = await listTrackedPaths(productDir, defaultGitDependencies);
  if (tracked === undefined) throw new Error(`${productDir} is not a git repository`);
  return [...tracked].filter((path) => path.startsWith(ROOT_SCRIPTS_FOLDER));
}

/** The files listed in a temporary git repository that holds the files of the scenario. */
export async function listTrackedRootScriptsOf(scenario: RootScriptsFolderScenario): Promise<readonly string[]> {
  const listed: string[] = [];
  await withGitWorktreeEnv(async (env: GitWorktreeEnv) => {
    for (const path of [...scenario.trackedUnderFolder, ...scenario.trackedElsewhere]) {
      await env.writeTracked(path, EMPTY_FILE);
    }
    for (const path of scenario.untrackedUnderFolder) await env.writeUntracked(path, EMPTY_FILE);
    listed.push(...await listTrackedRootScripts(env.productDir));
  });
  return listed;
}
