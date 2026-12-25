/**
 * Repositories that name a `scripts/` folder at their root, and repositories that only seem to.
 *
 * @module testing/generators/root-scripts-folder
 */

export const ROOT_SCRIPTS_FOLDER = "scripts/";
export const GITHUB_FOLDER = ".github/";
export const ROOT_CONFIGURATION_FILES = [
  "justfile",
  "package.json",
  "tsconfig.json",
  "eslint.config.ts",
  "vitest.config.ts",
] as const;

/** Texts that name the folder at the root, by the form they take. */
const NAMING_TEXTS = {
  bare: "run: scripts/check.sh all",
  dot: "run: ./scripts/check.sh all",
  parent: "source ../scripts/common.sh",
  glob: "\"scripts/**/*.ts\",",
  "root-alias": "import { check } from '@root/scripts/check';",
  template: "\"@scripts\": `${root}/scripts`,",
  variable: "run: $GITHUB_WORKSPACE/scripts/check.sh",
  "quoted-variable": "run: \"$GITHUB_WORKSPACE\"/scripts/check.sh",
  command: "run: $(pwd)/scripts/check.sh",
  expression: "run: ${{ github.workspace }}/scripts/check.sh",
  "working-directory": "working-directory: scripts",
  "change-directory": "run: cd scripts && ./check.sh",
  argument: "const folder = join(root, \"scripts\");",
  "list-entry": "\"files\": [\"dist\", \"scripts\"]",
} as const;

/** Texts that hold the word and name no folder at the root, by the form they take. */
const OTHER_TEXTS = {
  "nested-folder": "run: src/scripts/check.sh",
  "nested-under-root": "const folder = `${root}/src/scripts`;",
  "nested-under-variable": "run: $GITHUB_WORKSPACE/tools/scripts/check.sh",
  "github-folder": "run: .github/scripts/check.sh",
  "other-alias": "import { check } from '@testing/scripts/check';",
  flag: "run: pnpm install --ignore-scripts",
  "package-key": "{ \"name\": \"sample\", \"scripts\": { \"build\": \"tsup\" } }",
  "longer-word": "run: postscripts/check.sh my-scripts/check.sh",
  prose: "# The scripts of the package run in this job.",
} as const;

export interface RootScriptsFolderScenario {
  /** The text of each tracked file, by its path. */
  readonly files: ReadonlyMap<string, string>;
  /** The tracked files under the folder. */
  readonly trackedFiles: readonly string[];
  /** The files that name the folder. */
  readonly readers: readonly string[];
}

function githubFiles(texts: Readonly<Record<string, string>>): readonly (readonly [string, string])[] {
  return Object.entries(texts).map(([form, text]) => [`${GITHUB_FOLDER}${form}.txt`, text] as const);
}

/** A repository that tracks a file under the folder and names it in every file the rule lists, in every form. */
export function repositoryWithRootScriptsFolder(): RootScriptsFolderScenario {
  const trackedFiles = [`${ROOT_SCRIPTS_FOLDER}check.sh`];
  const naming = [
    ...ROOT_CONFIGURATION_FILES.map((path) => [path, NAMING_TEXTS.bare] as const),
    ...githubFiles(NAMING_TEXTS),
  ];
  return {
    files: new Map([...trackedFiles.map((path) => [path, OTHER_TEXTS.prose] as const), ...naming]),
    trackedFiles,
    readers: naming.map(([path]) => path),
  };
}

/** A repository without the folder whose files hold the word in every other form. */
export function repositoryWithoutRootScriptsFolder(): RootScriptsFolderScenario {
  return {
    files: new Map([
      ...ROOT_CONFIGURATION_FILES.map((path) => [path, OTHER_TEXTS["package-key"]] as const),
      ...githubFiles(OTHER_TEXTS),
      [`src/${ROOT_SCRIPTS_FOLDER}check.sh`, OTHER_TEXTS.prose],
    ]),
    trackedFiles: [],
    readers: [],
  };
}
