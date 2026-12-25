import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  detectGitCommonDirProductRoot,
  detectWorktreeProductRoot,
  GIT_COMMON_DIR_ARGS,
  GIT_DIR_BASENAME,
  GIT_SHOW_TOPLEVEL_ARGS,
} from "@/lib/git/root";
import { arbitraryPoolFactsSample, sampleMainCheckoutTestValue } from "@testing/generators/main-checkout/main-checkout";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

describe("detectGitCommonDirProductRoot — shared root resolves to the common-dir parent", () => {
  it("resolves a bare-pool worktree to the parent of the git-common-dir and a single clone to its own worktree root", async () => {
    const pool = sampleMainCheckoutTestValue(arbitraryPoolFactsSample()).mainCheckout;
    const poolGit = createRecordingGitRunner({
      commands: [
        { args: [...GIT_SHOW_TOPLEVEL_ARGS], exitCode: 0, stdout: pool.worktreeRoot, stderr: "" },
        { args: [...GIT_COMMON_DIR_ARGS], exitCode: 0, stdout: pool.commonDir, stderr: "" },
      ],
    });
    const poolResult = await detectGitCommonDirProductRoot(pool.worktreeRoot, poolGit);
    expect(poolResult.isGitRepo).toBe(true);
    expect(poolResult.worktreeRoot).toBe(pool.worktreeRoot);
    expect(poolResult.productDir).toBe(dirname(pool.worktreeRoot));

    const singleRoot = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const singleGit = createRecordingGitRunner({
      commands: [
        { args: [...GIT_SHOW_TOPLEVEL_ARGS], exitCode: 0, stdout: singleRoot, stderr: "" },
        { args: [...GIT_COMMON_DIR_ARGS], exitCode: 0, stdout: join(singleRoot, GIT_DIR_BASENAME), stderr: "" },
      ],
    });
    const singleResult = await detectGitCommonDirProductRoot(singleRoot, singleGit);
    expect(singleResult.isGitRepo).toBe(true);
    expect(singleResult.worktreeRoot).toBe(singleRoot);
    expect(singleResult.productDir).toBe(singleRoot);
  });
});

describe("detectWorktreeProductRoot — local root resolves to the worktree toplevel", () => {
  it("resolves a checkout to its worktree root and falls back to the working directory with a warning outside a git repository", async () => {
    const repoRoot = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const repoGit = createRecordingGitRunner({
      commands: [
        { args: [...GIT_SHOW_TOPLEVEL_ARGS], exitCode: 0, stdout: repoRoot, stderr: "" },
      ],
    });
    const repoResult = await detectWorktreeProductRoot(repoRoot, repoGit);
    expect(repoResult.isGitRepo).toBe(true);
    expect(repoResult.productDir).toBe(repoRoot);
    expect(repoResult.warning).toBeUndefined();

    const nonRepoDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const nonRepoGit = createRecordingGitRunner({
      commands: [
        { args: [...GIT_SHOW_TOPLEVEL_ARGS], exitCode: 128, stdout: "", stderr: "" },
      ],
    });
    const nonRepoResult = await detectWorktreeProductRoot(nonRepoDir, nonRepoGit);
    expect(nonRepoResult.isGitRepo).toBe(false);
    expect(nonRepoResult.productDir).toBe(nonRepoDir);
    expect(nonRepoResult.warning).toBeDefined();
  });
});
