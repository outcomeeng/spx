/**
 * The worktree a verification-input test arranges and inspects, whether it is held in memory or stands
 * on the real file system.
 *
 * @module harnesses/verification-input/environment
 */

import type { VerificationInputInspection } from "@/lib/verification-input";
import type { InspectionBoundaryScenario } from "@testing/generators/verification-input";

/** What a snapshot records for an entry that is not a regular file. */
export const WORKTREE_ENTRY = {
  DIRECTORY: "directory",
  OTHER: "other",
} as const;

export interface VerificationInputEnv {
  /** Absolute path of the worktree root. */
  readonly root: string;
  /** Absolute path of a directory outside the worktree. */
  readonly outsideDir: string;
  writeFile(relativePath: string, bytes: Uint8Array | string): Promise<string>;
  makeDirectory(relativePath: string): Promise<string>;
  symlink(target: string, relativeLinkPath: string): Promise<string>;
  makeUnreadable(relativePath: string): Promise<void>;
  /** Writes a file directly under `outsideDir` and returns its absolute path. */
  writeOutside(name: string, bytes: Uint8Array | string): Promise<string>;
  /** Ignores the path, so git stops listing the file. */
  ignore(relativePath: string): Promise<void>;
  /** Adds the file to the Git index, so git lists it as tracked rather than as untracked. */
  track(relativePath: string): Promise<void>;
  /** The path from the worktree root to an absolute path, with parent segments where it lies outside. */
  relativeFromRoot(absolutePath: string): string;
  /** Path to digest of every file and symlink-free directory entry under the worktree, excluding `.git`. */
  snapshot(): Promise<ReadonlyMap<string, string>>;
  /** Inspects the operand as given from `invocationDir`, the worktree root when absent. */
  inspect(operand: string, invocationDir?: string): Promise<VerificationInputInspection>;
}

/** What inspecting the files and links of one boundary scenario observed, without any verdict. */
export interface InspectionBoundaryObservation {
  /** The file, named by its product-relative path. */
  readonly file: VerificationInputInspection;
  /** The symbolic link to the file. */
  readonly link: VerificationInputInspection;
  /** The symbolic link to a file outside the product. */
  readonly escapingLink: VerificationInputInspection;
  /** The untracked file, the tracked file, and the ignored file, each named by its file name alone. */
  readonly untrackedByName: VerificationInputInspection;
  readonly trackedByName: VerificationInputInspection;
  readonly ignoredByName: VerificationInputInspection;
  readonly treeBefore: ReadonlyMap<string, string>;
  readonly treeAfter: ReadonlyMap<string, string>;
}

/** Arrange `scenario` in `env` and inspect each of its files and links. */
export async function observeInspectionBoundary(
  env: VerificationInputEnv,
  scenario: InspectionBoundaryScenario,
): Promise<InspectionBoundaryObservation> {
  const file = await env.writeFile(scenario.path, scenario.text);
  await env.symlink(file, scenario.linkPath);
  await env.symlink(await env.writeOutside(scenario.outsideName, scenario.text), scenario.escapingLinkPath);
  await env.writeFile(`${scenario.directory}/${scenario.trackedName}`, scenario.trackedName);
  await env.track(`${scenario.directory}/${scenario.trackedName}`);
  await env.writeFile(`${scenario.directory}/${scenario.ignoredName}`, scenario.ignoredName);
  await env.ignore(`${scenario.directory}/${scenario.ignoredName}`);
  await env.writeFile(`${scenario.directory}/${scenario.untrackedName}`, scenario.untrackedName);

  const treeBefore = await env.snapshot();
  return {
    file: await env.inspect(scenario.path),
    link: await env.inspect(scenario.linkPath),
    escapingLink: await env.inspect(scenario.escapingLinkPath),
    untrackedByName: await env.inspect(scenario.untrackedName),
    trackedByName: await env.inspect(scenario.trackedName),
    ignoredByName: await env.inspect(scenario.ignoredName),
    treeBefore,
    treeAfter: await env.snapshot(),
  };
}
