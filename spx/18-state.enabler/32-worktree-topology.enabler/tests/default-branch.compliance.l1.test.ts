import { describe, expect, it } from "vitest";

import { GIT_ORIGIN_HEAD_REF_ARGS, ORIGIN_REF_PREFIX, resolveDefaultBranch } from "@/lib/git/root";
import { arbitraryBranchName } from "@testing/generators/git-name/git-name";
import { sampleMainCheckoutTestValue } from "@testing/generators/main-checkout/main-checkout";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

describe("resolveDefaultBranch — origin/HEAD's target", () => {
  it("returns no branch when origin/HEAD is unset, and returns the branch named by origin/HEAD for generated branch names", async () => {
    const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const unsetGit = createRecordingGitRunner({
      commands: [{ args: [...GIT_ORIGIN_HEAD_REF_ARGS], exitCode: 1, stdout: "", stderr: "" }],
    });
    expect(await resolveDefaultBranch(productDir, unsetGit)).toBeNull();

    const branch = sampleMainCheckoutTestValue(arbitraryBranchName());
    const firstGit = createRecordingGitRunner({
      commands: [{
        args: [...GIT_ORIGIN_HEAD_REF_ARGS],
        exitCode: 0,
        stdout: `${ORIGIN_REF_PREFIX}${branch}\n`,
        stderr: "",
      }],
    });
    expect(await resolveDefaultBranch(productDir, firstGit)).toBe(branch);

    const otherBranch = sampleMainCheckoutTestValue(
      arbitraryBranchName().filter((candidate) => candidate !== branch),
    );
    const secondGit = createRecordingGitRunner({
      commands: [{
        args: [...GIT_ORIGIN_HEAD_REF_ARGS],
        exitCode: 0,
        stdout: `${ORIGIN_REF_PREFIX}${otherBranch}\n`,
        stderr: "",
      }],
    });
    expect(await resolveDefaultBranch(productDir, secondGit)).toBe(otherBranch);
  });
});
