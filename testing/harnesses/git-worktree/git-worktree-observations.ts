/**
 * Level-2 harness that runs the git-worktree environment once with a returning callback and once
 * with a throwing one, under a caller whose `GIT_*` variables name another repository, and records
 * what a test of the environment reads.
 *
 * @module testing/harnesses/git-worktree/git-worktree-observations
 */

import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { execa } from "execa";

import { GIT_CEILING_DIRECTORIES_KEY, GIT_ENVIRONMENT_PREFIX } from "@/lib/git/environment";
import { GIT_DIR_BASENAME, GIT_ROOT_COMMAND, GIT_SHOW_TOPLEVEL_ARGS } from "@/lib/git/root";
import { GIT_WORKTREE_TEST_GENERATOR, sampleGitWorktreeTestValue } from "@testing/generators/git-worktree/git-worktree";
import {
  GIT_TEST_CONFIG,
  GIT_TEST_ENVIRONMENT_KEYS,
  GIT_TEST_FLAGS,
  GIT_TEST_SUBCOMMANDS,
  runGit,
} from "@testing/harnesses/git-test-constants";
import { type GitWorktreeEnv, withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";
import { withStrippedProcessGitEnv } from "@testing/harnesses/git-worktree/process-git-env";
import { withProcessEnv } from "@testing/harnesses/process-env/process-env";
import { withOutsideDirectory } from "@testing/harnesses/test-environment/outside-directory";
import { removeTempDir, withTempDir } from "@testing/harnesses/with-temp-dir";

const OTHER_REPOSITORY_PREFIX = "spx-git-worktree-other-";
const COMMIT_MESSAGE = "seed";
const GIT_INDEX_FILE_KEY = "GIT_INDEX_FILE";
const GIT_INDEX_FILE_NAME = "index";
/** The `GIT_*` variable the caller holds and the one it lacks, whose values each run observes afterwards. */
const HELD_KEY = GIT_TEST_ENVIRONMENT_KEYS.DIR;
const LACKED_KEY = GIT_TEST_ENVIRONMENT_KEYS.AUTHOR_NAME;
const LIST_ALL_ARGS = [
  GIT_TEST_SUBCOMMANDS.LS_FILES,
  GIT_TEST_FLAGS.CACHED,
  GIT_TEST_FLAGS.OTHERS,
  GIT_TEST_FLAGS.EXCLUDE_STANDARD,
  GIT_TEST_FLAGS.FULL_NAME,
] as const;

/** What the caller's environment holds after one run of the harness. */
export interface AfterRunObservation {
  /** Whether the environment's directory is still there. */
  readonly productDirExists: boolean;
  /** The value of the variable the caller held, and what it held before the run. */
  readonly heldBefore: string;
  readonly heldAfter: string | undefined;
  /** Whether the variable the caller lacked, and the callback set, has an entry. */
  readonly lackedHasEntry: boolean;
}

/** What the returning callback saw. */
export interface InsideObservation {
  readonly underTempRoot: boolean;
  readonly productDirExisted: boolean;
  /** The `GIT_*` variables of `process.env` other than the ceiling. */
  readonly gitVariables: readonly string[];
  readonly email: string;
  readonly userName: string;
  readonly insideWorkTree: string;
  /** The repository git resolves through the harness, and through code that inherits `process.env`. */
  readonly harnessRepository: string;
  readonly inheritedRepository: string;
  readonly repository: string;
  readonly trackedPath: string;
  readonly committedPaths: readonly string[];
  readonly untrackedPath: string;
  readonly untrackedPaths: readonly string[];
  readonly ignoredPaths: readonly string[];
  readonly listedBeforeIgnore: readonly string[];
  readonly listedAfterIgnore: readonly string[];
  readonly submodulePath: string;
  readonly pathsWithSubmodule: readonly string[];
}

export interface GitWorktreeObservations {
  readonly inside: InsideObservation;
  readonly returned: AfterRunObservation;
  readonly thrown: AfterRunObservation & { readonly error: Error; readonly received: unknown };
}

function lines(output: string): readonly string[] {
  return output.split("\n").filter((line) => line !== "");
}

async function observeInside(env: GitWorktreeEnv): Promise<InsideObservation> {
  const gitVariables = Object.keys(process.env).filter((key) =>
    key.startsWith(GIT_ENVIRONMENT_PREFIX) && key !== GIT_CEILING_DIRECTORIES_KEY
  );
  const inherited = await execa(GIT_ROOT_COMMAND.EXECUTABLE, [...GIT_SHOW_TOPLEVEL_ARGS], { cwd: env.productDir });

  const content = sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.fileContent());
  const trackedPath = sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.trackedFilePath());
  await env.writeTracked(trackedPath, content);
  await env.commit(COMMIT_MESSAGE);
  const committedPaths = lines(await env.runGit([GIT_TEST_SUBCOMMANDS.LS_FILES, GIT_TEST_FLAGS.CACHED]));

  const untrackedPath = sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.untrackedFilePath());
  await env.writeUntracked(untrackedPath, content);
  const untrackedPaths = lines(
    await env.runGit([
      GIT_TEST_SUBCOMMANDS.LS_FILES,
      GIT_TEST_FLAGS.OTHERS,
      GIT_TEST_FLAGS.EXCLUDE_STANDARD,
      GIT_TEST_FLAGS.FULL_NAME,
    ]),
  );

  const [topLevel, nested, infoExclude, globalExcludes] = sampleGitWorktreeTestValue(
    GIT_WORKTREE_TEST_GENERATOR.distinctIgnorePatterns(),
  );
  const nestedDirectory = sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.nestedDirectory());
  const ignoredPaths = [topLevel, `${nestedDirectory}/${nested}`, infoExclude, globalExcludes];
  for (const path of ignoredPaths) await env.writeUntracked(path, content);
  const listedBeforeIgnore = lines(await env.runGit(LIST_ALL_ARGS));
  await env.writeGitignore(".", `${topLevel}\n`);
  await env.writeGitignore(nestedDirectory, `${nested}\n`);
  await env.writeInfoExclude(`${infoExclude}\n`);
  await env.configureGlobalExcludes(`${globalExcludes}\n`);
  const listedAfterIgnore = lines(await env.runGit(LIST_ALL_ARGS));

  const submodulePath = sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.submodulePath());
  await env.addSubmodule(submodulePath);
  const pathsWithSubmodule = lines(
    await env.runGit([GIT_TEST_SUBCOMMANDS.LS_FILES, GIT_TEST_FLAGS.CACHED, GIT_TEST_FLAGS.FULL_NAME]),
  );

  return {
    underTempRoot: env.productDir.startsWith(tmpdir()),
    productDirExisted: existsSync(env.productDir),
    gitVariables,
    email: await env.runGit([GIT_TEST_SUBCOMMANDS.CONFIG, GIT_TEST_CONFIG.EMAIL_KEY]),
    userName: await env.runGit([GIT_TEST_SUBCOMMANDS.CONFIG, GIT_TEST_CONFIG.USER_NAME_KEY]),
    insideWorkTree: await env.runGit([GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_FLAGS.IS_INSIDE_WORK_TREE]),
    harnessRepository: await realpath(await env.runGit(GIT_SHOW_TOPLEVEL_ARGS)),
    inheritedRepository: await realpath(inherited.stdout),
    repository: await realpath(env.productDir),
    trackedPath,
    committedPaths,
    untrackedPath,
    untrackedPaths,
    ignoredPaths,
    listedBeforeIgnore,
    listedAfterIgnore,
    submodulePath,
    pathsWithSubmodule,
  };
}

function observeAfter(productDir: string, heldBefore: string): AfterRunObservation {
  return {
    productDirExists: existsSync(productDir),
    heldBefore,
    heldAfter: process.env[HELD_KEY],
    lackedHasEntry: LACKED_KEY in process.env,
  };
}

function setLackedVariable(): void {
  process.env[LACKED_KEY] = sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.bogusGitDir());
}

async function observeBothRuns(heldBefore: string): Promise<GitWorktreeObservations> {
  const insideRuns: InsideObservation[] = [];
  let productDir = "";
  await withGitWorktreeEnv(async (env) => {
    productDir = env.productDir;
    insideRuns.push(await observeInside(env));
    setLackedVariable();
  });
  const inside = insideRuns.at(0);
  if (inside === undefined) throw new Error("the git-worktree environment ran no callback");
  const returned = observeAfter(productDir, heldBefore);

  const error = new Error(sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.fileContent()));
  const received: unknown = await withGitWorktreeEnv(async (env) => {
    productDir = env.productDir;
    setLackedVariable();
    throw error;
  }).catch((caught: unknown) => caught);
  return { inside, returned, thrown: { ...observeAfter(productDir, heldBefore), error, received } };
}

/** Runs the environment both ways under a caller whose `GIT_*` variables name another repository. */
export async function observeGitWorktree(): Promise<GitWorktreeObservations> {
  const observations: GitWorktreeObservations[] = [];
  await withTempDir(OTHER_REPOSITORY_PREFIX, async (other) => {
    await runGit(other, [GIT_TEST_SUBCOMMANDS.INIT, GIT_TEST_FLAGS.QUIET]);
    const otherGitDir = join(other, GIT_DIR_BASENAME);
    const callerValues = {
      [HELD_KEY]: otherGitDir,
      [GIT_TEST_ENVIRONMENT_KEYS.WORK_TREE]: other,
      [GIT_INDEX_FILE_KEY]: join(otherGitDir, GIT_INDEX_FILE_NAME),
    };
    await withStrippedProcessGitEnv(() =>
      withProcessEnv(callerValues, async () => {
        observations.push(await observeBothRuns(otherGitDir));
      })
    );
  });
  const observation = observations.at(0);
  if (observation === undefined) throw new Error("the git-worktree environment was not observed");
  return observation;
}

/** What asking the harness's removal to delete a directory outside the temp root did. */
export interface OutsideRemovalObservation {
  readonly refused: boolean;
  readonly intact: boolean;
}

/** Asks the harness's removal to delete a directory outside the temp root. */
export function observeOutsideRemoval(): Promise<OutsideRemovalObservation> {
  return withOutsideDirectory(async (directory) => {
    const refused = await removeTempDir(directory.path).then(() => false, () => true);
    return { refused, intact: directory.isIntact() };
  });
}
