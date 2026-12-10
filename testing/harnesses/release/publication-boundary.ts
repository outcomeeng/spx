/**
 * Level-2 harness for publish dispatch: the production dependencies over a real product
 * repository, and the production runner over real subprocesses. The results are observations; the
 * linked test decides what they mean.
 *
 * @module testing/harnesses/release/publication-boundary
 */

import { readFile, symlink } from "node:fs/promises";
import { join } from "node:path";

import { PACKAGE_MANIFEST } from "@/commands/release/package-manifest";
import { DEFAULT_PUBLISH_RELEASE_COMMAND_DEPENDENCIES } from "@/commands/release/publish";
import { DEFAULT_CHANGELOG_PATH } from "@/domains/release/release-notes";
import { GIT_ROOT_COMMAND } from "@/lib/git/root";
import { SIGTERM_NAME } from "@/lib/process-lifecycle";
import { type ReleasePublicationRunResult, runReleasePublicationCommand } from "@/lib/release-publication/runner";
import type {
  PublicationCheckoutDriftScenario,
  PublicationCommittedReadScenario,
} from "@testing/generators/release/publication";
import { GIT_TEST_SUBCOMMANDS } from "@testing/harnesses/git-test-vocabulary";
import { type GitWorktreeEnv, withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";
import { type CommittedReleaseReads, readCommittedRelease } from "@testing/harnesses/release/publication";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const SYMLINKED_CHECKOUT_PREFIX = "spx-publish-symlinked-checkout-";
const SYMLINKED_CHECKOUT_NAME = "checkout";
const CHECKOUT_ADVANCE_COMMIT_MESSAGE = "advance the checkout past the release tag";
const CHANGELOG_TEXT_ENCODING = "utf8";
const RUNNER_TEMP_PREFIX = "spx-publication-runner-";
const ABSENT_EXECUTABLE = "absent-publication-executable";
const NODE_EVAL_FLAG = "-e";
const SELF_SIGNAL_SCRIPT = "process.kill(process.pid, process.argv[1]);";
const EXIT_WITH_CODE_SCRIPT = "process.exit(Number(process.argv[1]));";

/** The releases one product repository commits: one its checkout moves past, and one at a nested changelog path. */
export interface PublishedRepositoryScenario {
  readonly drift: PublicationCheckoutDriftScenario;
  readonly reads: PublicationCommittedReadScenario;
}

/** What the production dependencies read back from the product repository. */
export interface PublishedRepositoryObservation {
  readonly packageIdentity: { readonly name: string; readonly version: string };
  /** The commit the harness tagged. */
  readonly tagCommit: string;
  /** The commit the production dependencies resolved for the tag. */
  readonly taggedCommit: string;
  /** The checkout's head after it moved past the tag. */
  readonly headCommit: string;
  /** The commit the production dependencies resolved for the checkout's head. */
  readonly checkoutCommit: string;
  /** The changelog the production dependencies read for the tag. */
  readonly changelog: string;
  /** The changelog read with the product directory addressed through a symbolic link to the checkout. */
  readonly changelogThroughSymlinkedCheckout: string;
  /** The changelog the checkout's working tree holds after moving past the tag. */
  readonly checkoutChangelog: string;
  readonly committedReads: CommittedReleaseReads;
}

function headOf(env: GitWorktreeEnv): Promise<string> {
  return env.runGit([GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_ROOT_COMMAND.HEAD]);
}

/** Tags one commit that holds both changelogs, moves the checkout past it, and reads the release inputs back. */
export async function observePublishedRepository(
  { drift, reads }: PublishedRepositoryScenario,
): Promise<PublishedRepositoryObservation> {
  const dependencies = DEFAULT_PUBLISH_RELEASE_COMMAND_DEPENDENCIES;
  const observations: PublishedRepositoryObservation[] = [];
  await withGitWorktreeEnv(async (env) => {
    const { productDir } = env;
    const { name, version } = drift.packagePublication;
    await env.writeTracked(PACKAGE_MANIFEST, JSON.stringify({ name, version }));
    await env.writeTracked(DEFAULT_CHANGELOG_PATH, drift.changelog);
    await env.writeTracked(reads.changelogPath, reads.changelog);
    await env.commit(drift.tag);
    await env.runGit([GIT_TEST_SUBCOMMANDS.TAG, drift.tag]);
    const tagCommit = await headOf(env);
    await env.writeTracked(DEFAULT_CHANGELOG_PATH, drift.checkoutChangelog);
    await env.commit(CHECKOUT_ADVANCE_COMMIT_MESSAGE);

    const changelogThroughSymlinkedCheckout = await withTempDir(SYMLINKED_CHECKOUT_PREFIX, async (linkRoot) => {
      const symlinkedProductDir = join(linkRoot, SYMLINKED_CHECKOUT_NAME);
      await symlink(productDir, symlinkedProductDir);
      return dependencies.readReleaseNotes(symlinkedProductDir, drift.tag, DEFAULT_CHANGELOG_PATH);
    });
    observations.push({
      packageIdentity: await dependencies.readPackageIdentity(productDir),
      tagCommit,
      taggedCommit: await dependencies.resolveCommit(productDir, drift.tag),
      headCommit: await headOf(env),
      checkoutCommit: await dependencies.resolveCommit(productDir, GIT_ROOT_COMMAND.HEAD),
      changelog: await dependencies.readReleaseNotes(productDir, drift.tag, DEFAULT_CHANGELOG_PATH),
      changelogThroughSymlinkedCheckout,
      checkoutChangelog: await readFile(join(productDir, DEFAULT_CHANGELOG_PATH), CHANGELOG_TEXT_ENCODING),
      committedReads: await readCommittedRelease(dependencies, productDir, { ...reads, tag: drift.tag }),
    });
  });
  const observation = observations.at(0);
  if (observation === undefined) throw new Error("The product repository produced no observation");
  return observation;
}

/**
 * Runs the production publication runner against an executable path that does not exist,
 * so the subprocess cannot be spawned. The returned promise is the observation.
 */
export function runAbsentPublicationExecutable(): Promise<ReleasePublicationRunResult> {
  return withTempDir(
    RUNNER_TEMP_PREFIX,
    (dir) => runReleasePublicationCommand(join(dir, ABSENT_EXECUTABLE), [], { cwd: dir }),
  );
}

/**
 * Runs the production publication runner on a child that terminates itself with SIGTERM,
 * so the subprocess ends without an exit code. The returned promise is the observation.
 */
export function runSignalTerminatedPublicationCommand(): Promise<ReleasePublicationRunResult> {
  return withTempDir(RUNNER_TEMP_PREFIX, (dir) =>
    runReleasePublicationCommand(
      process.execPath,
      [NODE_EVAL_FLAG, SELF_SIGNAL_SCRIPT, SIGTERM_NAME],
      { cwd: dir },
    ));
}

/** Runs the production publication runner on a child that exits with the given code. */
export function runExitingPublicationCommand(
  exitCode: number,
): Promise<ReleasePublicationRunResult> {
  return withTempDir(RUNNER_TEMP_PREFIX, (dir) =>
    runReleasePublicationCommand(
      process.execPath,
      [NODE_EVAL_FLAG, EXIT_WITH_CODE_SCRIPT, String(exitCode)],
      { cwd: dir },
    ));
}
