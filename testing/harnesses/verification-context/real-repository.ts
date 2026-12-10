/**
 * Verification contexts created in a real repository in a temporary directory, for level-2 tests.
 *
 * @module harnesses/verification-context/real-repository
 */

import { realpath } from "node:fs/promises";

import { defaultStateStoreFileSystem } from "@/lib/state-store";
import type { VerificationContextCliScenario } from "@testing/generators/verification-context";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import {
  createVerificationContextTwice,
  type RepeatedVerificationContext,
} from "@testing/harnesses/verification-context/harness";
import { initializeVerifyRepository, realVerifyGitDependencies } from "@testing/harnesses/verify/repository";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const VERIFICATION_CONTEXT_REPOSITORY_TEMP_PREFIX = "verification-context-";

/** Create the verification context of `scenario` twice in a temporary git repository. */
export function createRealVerificationContextTwice(
  scenario: VerificationContextCliScenario,
): Promise<RepeatedVerificationContext> {
  return withTempDir(VERIFICATION_CONTEXT_REPOSITORY_TEMP_PREFIX, async (tempDir) => {
    const productDir = await realpath(tempDir);
    const { filePath } = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.headCommitRepository());
    await initializeVerifyRepository(productDir, filePath);
    return createVerificationContextTwice(scenario, {
      cwd: productDir,
      git: realVerifyGitDependencies(),
      fs: defaultStateStoreFileSystem,
      now: () => scenario.createdAt,
      processEnv: {},
    });
  });
}
