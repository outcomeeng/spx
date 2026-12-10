import { describe, expect, it } from "vitest";

import { GIT_CEILING_DIRECTORIES_KEY } from "@/lib/git/environment";
import { GIT_WORKTREE_TEST_GENERATOR, sampleGitWorktreeTestValue } from "@testing/generators/git-worktree/git-worktree";
import { withStrippedProcessGitEnv } from "@testing/harnesses/git-worktree/process-git-env";
import { withProcessEnv } from "@testing/harnesses/process-env/process-env";

describe("withGitWorktreeEnv — GIT_CEILING_DIRECTORIES", () => {
  it("holds the caller's value during the callback and after it returns", async () => {
    const callerCeiling = sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.ceilingDirectory());
    let observedInside: string | undefined;
    let observedAfter: string | undefined;

    await withProcessEnv({ [GIT_CEILING_DIRECTORIES_KEY]: callerCeiling }, async () => {
      await withStrippedProcessGitEnv(async () => {
        observedInside = process.env[GIT_CEILING_DIRECTORIES_KEY];
      });
      observedAfter = process.env[GIT_CEILING_DIRECTORIES_KEY];
    });

    expect(observedInside).toBe(callerCeiling);
    expect(observedAfter).toBe(callerCeiling);
  });

  it("holds the caller's value during the callback and after it throws", async () => {
    const callerCeiling = sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.ceilingDirectory());
    const thrownError = new Error("intentional ceiling failure");
    let observedInside: string | undefined;
    let observedAfter: string | undefined;

    await withProcessEnv({ [GIT_CEILING_DIRECTORIES_KEY]: callerCeiling }, async () => {
      await expect(
        withStrippedProcessGitEnv(async () => {
          observedInside = process.env[GIT_CEILING_DIRECTORIES_KEY];
          throw thrownError;
        }),
      ).rejects.toBe(thrownError);
      observedAfter = process.env[GIT_CEILING_DIRECTORIES_KEY];
    });

    expect(observedInside).toBe(callerCeiling);
    expect(observedAfter).toBe(callerCeiling);
  });
});
