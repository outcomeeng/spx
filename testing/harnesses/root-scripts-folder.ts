/**
 * The uses of a `scripts/` folder at the root of a repository, read from git and the real files.
 *
 * @module testing/harnesses/root-scripts-folder
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { defaultGitDependencies } from "@/lib/git/root";
import { listTrackedPaths } from "@/lib/git/tracked-paths";
import { GITHUB_FOLDER, ROOT_CONFIGURATION_FILES, ROOT_SCRIPTS_FOLDER } from "@testing/generators/root-scripts-folder";
import { type GitWorktreeEnv, withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";

const FILE_ENCODING = "utf8";

/** One leading segment that stays at the root: `./`, `../`, `@root/`, a variable or a command, quoted or not. */
const ROOT_SEGMENT = String.raw`(?:\.{1,2}|@root|"?(?:\$\{\{[^}]*\}\}|\$\{[^}]*\}|\$\w+|\$\([^)]*\))"?)/`;

/**
 * The ways a text names the folder: a path that starts with it, a path that reaches it from the
 * root, a working directory, and a quoted argument or list entry. The bare word is no path: it is
 * also the key `scripts` of `package.json` and the end of the flag `--ignore-scripts`.
 */
const ROOT_SCRIPTS_PATTERNS = [
  String.raw`(?<![\w@.*/}-])scripts/`,
  String.raw`(?<![\w@.*/}-])(?:${ROOT_SEGMENT})+scripts(?![\w.-])`,
  String.raw`(?:\bworking-directory:|\bcd|\s-C|\s--dir)\s+["']?scripts(?![\w.-])`,
  String.raw`["']scripts["'](?=\s*[,)\]])`,
].map((source) => new RegExp(source, "u"));

export interface RootScriptsFolderUses {
  /** The tracked files under the folder. */
  readonly trackedFiles: readonly string[];
  /** The configuration files at the root and the files under `.github/` that name the folder or a path under it. */
  readonly readers: readonly string[];
}

export async function findRootScriptsFolderUses(productDir: string): Promise<RootScriptsFolderUses> {
  const tracked = await listTrackedPaths(productDir, defaultGitDependencies);
  if (tracked === undefined) throw new Error(`${productDir} is not a git repository`);
  const paths = [...tracked];
  const readers: string[] = [];
  for (const path of [...ROOT_CONFIGURATION_FILES, ...paths.filter((file) => file.startsWith(GITHUB_FOLDER))]) {
    const text = await readFile(join(productDir, path), FILE_ENCODING);
    if (ROOT_SCRIPTS_PATTERNS.some((pattern) => pattern.test(text))) readers.push(path);
  }
  return { trackedFiles: paths.filter((path) => path.startsWith(ROOT_SCRIPTS_FOLDER)), readers };
}

/** The uses found in a temporary git repository that tracks the given files. */
export async function findUsesInTemporaryRepository(
  files: ReadonlyMap<string, string>,
): Promise<RootScriptsFolderUses> {
  const found: RootScriptsFolderUses[] = [];
  await withGitWorktreeEnv(async (env: GitWorktreeEnv) => {
    for (const [path, text] of files) await env.writeTracked(path, text);
    found.push(await findRootScriptsFolderUses(env.productDir));
  });
  return found[0];
}
