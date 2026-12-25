/**
 * Verification contexts created in a real repository in a temporary directory, for level-2 tests.
 *
 * @module harnesses/verification-context/real-repository
 */

import { realpath } from "node:fs/promises";

import { defaultStateStoreFileSystem } from "@/lib/state-store";
import {
  sampleVerificationContextTestValue,
  VERIFICATION_CONTEXT_TEST_GENERATOR,
  type VerificationContextCliScenario,
} from "@testing/generators/verification-context";
import { withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";
import {
  createVerificationContextTwice,
  type RepeatedVerificationContext,
} from "@testing/harnesses/verification-context/harness";

const COMMIT_MESSAGE = "Hold one file";

/**
 * Create the verification context of `scenario` twice in a temporary git repository of one commit, and
 * hand what that observed to the callback.
 */
export async function withRealVerificationContextTwice(
  scenario: VerificationContextCliScenario,
  callback: (observed: RepeatedVerificationContext) => void,
): Promise<void> {
  await withGitWorktreeEnv(async (env) => {
    const path = sampleVerificationContextTestValue(VERIFICATION_CONTEXT_TEST_GENERATOR.filePath());
    await env.writeTracked(path, path);
    await env.commit(COMMIT_MESSAGE);
    callback(
      await createVerificationContextTwice(scenario, {
        cwd: await realpath(env.productDir),
        fs: defaultStateStoreFileSystem,
        now: () => scenario.createdAt,
        processEnv: {},
      }),
    );
  });
}
