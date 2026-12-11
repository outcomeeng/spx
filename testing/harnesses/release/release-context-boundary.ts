/**
 * Level-2 harness that reads release product contexts from scripted git answers and from a real
 * temporary repository that commits the same endpoints.
 *
 * @module testing/harnesses/release/release-context-boundary
 */

import { readReleaseProductContext } from "@/commands/release/product-context";
import type { ReleaseProductContext } from "@/domains/release/product-context";
import { GIT_RELEASE_FLAG } from "@/lib/git/release";
import { GIT_ROOT_COMMAND } from "@/lib/git/root";
import {
  arbitraryReleaseDecisionCitationScenario,
  arbitraryReleaseEndpointGrammarScenario,
  type ReleaseEndpointSource,
} from "@testing/generators/release/product-context";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { GIT_TEST_FLAGS, GIT_TEST_SUBCOMMANDS } from "@testing/harnesses/git-test-vocabulary";
import { type GitWorktreeEnv, withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";
import { readReleaseRangeContext } from "@testing/harnesses/release/product-context";

const ENDPOINT_COMMIT_MESSAGE = "release endpoint";
const WHOLE_TREE = ".";

/** One release range's context, read in memory and from the repository. */
export interface ReleaseContextAgreement {
  readonly inMemory: ReleaseProductContext;
  readonly real: ReleaseProductContext;
}

export interface ReleaseContextBoundaryObservation {
  /** The range whose earlier endpoint declares methodology 3.2 and whose later one declares 4.0. */
  readonly grammarRange: ReleaseContextAgreement;
  /** The endpoint whose documents cite decisions, below a working tree whose uncommitted content cites others. */
  readonly citingEndpoint: ReleaseContextAgreement;
}

/** Commits the endpoint's files as the whole tree, and returns the commit. */
async function commitEndpoint(
  env: GitWorktreeEnv,
  endpoints: readonly ReleaseEndpointSource[],
  ref: string | null,
): Promise<string> {
  const endpoint = endpoints.find((candidate) => candidate.ref === ref);
  if (endpoint === undefined) throw new Error(`Release endpoint source is absent for ${String(ref)}`);
  await env.runGit([
    GIT_TEST_SUBCOMMANDS.RM,
    GIT_RELEASE_FLAG.RECURSIVE,
    GIT_TEST_FLAGS.QUIET,
    GIT_TEST_FLAGS.IGNORE_UNMATCH,
    GIT_TEST_FLAGS.PATHSPEC_SEPARATOR,
    WHOLE_TREE,
  ]);
  for (const file of endpoint.files) await env.writeTracked(file.path, file.content);
  await env.commit(ENDPOINT_COMMIT_MESSAGE);
  return env.runGit([GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_ROOT_COMMAND.HEAD]);
}

/** Commits both ranges' endpoints to one temporary repository, and reads each range's context both ways. */
export async function observeReleaseContextBoundary(): Promise<ReleaseContextBoundaryObservation> {
  const grammar = sampleGeneratedValue(arbitraryReleaseEndpointGrammarScenario());
  const citing = sampleGeneratedValue(arbitraryReleaseDecisionCitationScenario());
  const { previousTag, releaseRef } = grammar.releaseData;
  if (previousTag === null) throw new Error("A release range has two endpoints");
  const observations: ReleaseContextBoundaryObservation[] = [];
  await withGitWorktreeEnv(async (env) => {
    await commitEndpoint(env, grammar.endpoints, previousTag);
    await env.runGit([GIT_TEST_SUBCOMMANDS.TAG, previousTag]);
    const grammarRef = await commitEndpoint(env, grammar.endpoints, releaseRef);
    const citingRef = await commitEndpoint(env, citing.endpoints, citing.releaseData.releaseRef);
    for (const file of citing.workingTreeFiles) await env.writeUntracked(file.path, file.content);

    observations.push({
      grammarRange: {
        inMemory: await readReleaseRangeContext(grammar),
        real: await readReleaseProductContext(env.productDir, { ...grammar.releaseData, releaseRef: grammarRef }),
      },
      citingEndpoint: {
        inMemory: await readReleaseRangeContext(citing),
        real: await readReleaseProductContext(env.productDir, { ...citing.releaseData, releaseRef: citingRef }),
      },
    });
  });
  const observation = observations.at(0);
  if (observation === undefined) throw new Error("The temporary repository read no release context");
  return observation;
}
