/**
 * The uses of a `scripts/` folder at the root of this repository, read from git and the real files.
 *
 * @module testing/harnesses/root-scripts-folder
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { defaultGitDependencies } from "@/lib/git/root";
import { listTrackedPaths } from "@/lib/git/tracked-paths";
import { PRODUCT_ROOT } from "@testing/harnesses/constants";

const FILE_ENCODING = "utf8";
const ROOT_SCRIPTS_FOLDER = "scripts/";
const GITHUB_FOLDER = ".github/";
const ROOT_CONFIGURATION_FILES = [
  "justfile",
  "package.json",
  "tsconfig.json",
  "eslint.config.ts",
  "vitest.config.ts",
] as const;

/** What stands before a path that starts at the root: `./`, `${root}/`, `${{ github.workspace }}/` or `$PWD/`. */
const ROOT_PREFIX = String.raw`(?:\./|\$\{\{[^}]*\}\}/|\$\{[^}]*\}/|\$\w+/)`;

/**
 * A path under the folder, or the folder itself after a root prefix. The bare word is no path: it is
 * also the key `scripts` of `package.json` and the end of the flag `--ignore-scripts`.
 */
const ROOT_SCRIPTS_PATH = new RegExp(
  String.raw`(?<![\w@.*/}-])scripts/|(?<![\w@.*/}-])${ROOT_PREFIX}scripts(?![\w-])`,
  "u",
);

export interface RootScriptsFolderUses {
  /** The tracked files under the folder. */
  readonly trackedFiles: readonly string[];
  /** The configuration files at the root and the files under `.github/` that name a path under the folder. */
  readonly readers: readonly string[];
}

export async function findRootScriptsFolderUses(): Promise<RootScriptsFolderUses> {
  const tracked = await listTrackedPaths(PRODUCT_ROOT, defaultGitDependencies);
  if (tracked === undefined) throw new Error(`${PRODUCT_ROOT} is not a git repository`);
  const paths = [...tracked];
  const githubFiles = paths.filter((path) => path.startsWith(GITHUB_FOLDER));
  if (githubFiles.length === 0) throw new Error(`git tracks no file under ${GITHUB_FOLDER}`);

  const readers: string[] = [];
  for (const path of [...ROOT_CONFIGURATION_FILES, ...githubFiles]) {
    if (ROOT_SCRIPTS_PATH.test(await readFile(join(PRODUCT_ROOT, path), FILE_ENCODING))) readers.push(path);
  }
  return { trackedFiles: paths.filter((path) => path.startsWith(ROOT_SCRIPTS_FOLDER)), readers };
}
