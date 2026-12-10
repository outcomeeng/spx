/**
 * Level-2 harness that computes the release data of one history from scripted git answers and from
 * a real temporary repository that holds the same commits and tags.
 *
 * @module testing/harnesses/release/release-data-boundary
 */

import { computeReleaseData, type ReleaseData } from "@/domains/release/release-data";
import { GIT_ROOT_COMMAND } from "@/lib/git/root";
import { RELEASE_TEST_GENERATOR, sampleReleaseTestValue } from "@testing/generators/release/release";
import { GIT_TEST_FLAGS, GIT_TEST_SUBCOMMANDS } from "@testing/harnesses/git-test-vocabulary";
import { type GitWorktreeEnv, withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";
import { createReleaseHistory } from "@testing/harnesses/release/release-history";

/** The base, side-branch, merge and later commits the history holds. */
const HISTORY_COMMITS = 4;

export interface ReleaseDataBoundaryObservation {
  /** The earlier release tag, and the path only the merge commit introduces. */
  readonly previousTag: string;
  readonly mergeOnlyPath: string;
  readonly inMemory: ReleaseData;
  readonly real: ReleaseData;
}

/** Computes the release data for the later of two tags, with a merge commit between them, in memory and for real. */
export async function observeReleaseDataBoundary(): Promise<ReleaseDataBoundaryObservation> {
  const [base, branch, merge, later] = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.commitSequence(HISTORY_COMMITS));
  const { earlier: previousTag, later: releaseTag } = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.releaseTagPair());
  const branchName = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.branchName());
  const packageVersion = sampleReleaseTestValue(RELEASE_TEST_GENERATOR.semver());
  const observations: ReleaseDataBoundaryObservation[] = [];
  await withGitWorktreeEnv(async (env) => {
    const commit = async (written: typeof base): Promise<string> => {
      await env.writeTracked(written.path, written.content);
      await env.commit(written.subject);
      return headOf(env);
    };
    const baseSha = await commit(base);
    await env.runGit([GIT_TEST_SUBCOMMANDS.TAG, previousTag]);
    const baseBranch = await env.runGit([GIT_TEST_SUBCOMMANDS.BRANCH, GIT_TEST_FLAGS.SHOW_CURRENT]);
    await env.runGit([GIT_TEST_SUBCOMMANDS.CHECKOUT, GIT_TEST_FLAGS.NEW_BRANCH, branchName]);
    const branchSha = await commit(branch);
    await env.runGit([GIT_TEST_SUBCOMMANDS.CHECKOUT, baseBranch]);
    await env.runGit([
      GIT_TEST_SUBCOMMANDS.MERGE,
      GIT_TEST_FLAGS.NO_FAST_FORWARD,
      GIT_TEST_FLAGS.NO_COMMIT,
      branchName,
    ]);
    const mergeSha = await commit(merge);
    await env.runGit([GIT_TEST_SUBCOMMANDS.TAG, releaseTag]);
    const laterSha = await commit(later);

    const history = createReleaseHistory();
    history.commit({ subject: base.subject, paths: [base.path], sha: baseSha });
    history.tag(previousTag);
    history.commit({ subject: branch.subject, paths: [branch.path], sha: branchSha });
    history.commit({ subject: merge.subject, paths: [branch.path, merge.path], sha: mergeSha });
    history.tag(releaseTag);
    history.commit({ subject: later.subject, paths: [later.path], sha: laterSha });

    observations.push({
      previousTag,
      mergeOnlyPath: merge.path,
      inMemory: await computeReleaseData({
        productDir: history.productDir,
        packageVersion,
        releaseRef: releaseTag,
        deps: history.git(),
      }),
      real: await computeReleaseData({ productDir: env.productDir, packageVersion, releaseRef: releaseTag }),
    });
  });
  const observation = observations.at(0);
  if (observation === undefined) throw new Error("The temporary repository computed no release data");
  return observation;
}

function headOf(env: GitWorktreeEnv): Promise<string> {
  return env.runGit([GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_ROOT_COMMAND.HEAD]);
}
