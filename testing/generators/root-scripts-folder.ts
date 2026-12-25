/**
 * The files of a repository that holds a `scripts/` folder at its root beside files that only resemble it.
 *
 * @module testing/generators/root-scripts-folder
 */

export interface RootScriptsFolderScenario {
  /** Tracked files under the folder at the root, directly and below a further folder. */
  readonly trackedUnderFolder: readonly string[];
  /** Tracked files outside it: under a `scripts/` folder below another folder, and at the root with a like name. */
  readonly trackedElsewhere: readonly string[];
  /** Files under the folder at the root that git does not track. */
  readonly untrackedUnderFolder: readonly string[];
}

export function repositoryWithRootScriptsFolder(): RootScriptsFolderScenario {
  return {
    trackedUnderFolder: ["scripts/check.sh", "scripts/release/notes.ts"],
    trackedElsewhere: [
      "src/scripts/check.sh",
      ".github/scripts/check.sh",
      "scripts.config.ts",
      "scripts-local/check.sh",
    ],
    untrackedUnderFolder: ["scripts/untracked.sh"],
  };
}
