import { realpath } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { GIT_COMMON_DIR_ARGS, GIT_DIR_BASENAME, GIT_SHOW_TOPLEVEL_ARGS } from "@/lib/git/root";
import {
  resolveBranchScopeDir,
  resolveChangesScopeDir,
  resolveDraftsScopeDir,
  resolveSessionsScopeDir,
  resolveWorktreeScopeDir,
  resolveWorktreesScopeDir,
  slugBranchIdentity,
} from "@/lib/state-store";
import {
  arbitraryNonBareLinkedLayoutCase,
  sampleMainCheckoutTestValue,
} from "@testing/generators/main-checkout/main-checkout";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";
import { withWorktreeLayoutEnv } from "@testing/harnesses/worktree-layout/worktree-layout";

describe("Scenario L2: scope addressing against real git", () => {
  it("resolves branch, worktree, sessions, changes, drafts and worktrees scopes identically with scripted and real git from main and linked worktrees", async () => {
    const layout = sampleMainCheckoutTestValue(arbitraryNonBareLinkedLayoutCase());
    const branchSlug = slugBranchIdentity(sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.branchIdentity()));

    await withWorktreeLayoutEnv(layout.spec, async (env) => {
      const mainRoot = await realpath(env.worktree(layout.mainCheckoutName));
      const linkedRoot = await realpath(env.worktree(layout.otherNames[0]));
      const commonDir = join(mainRoot, GIT_DIR_BASENAME);

      for (const worktreeRoot of [mainRoot, linkedRoot]) {
        const scripted = createRecordingGitRunner({
          commands: [
            { args: [...GIT_SHOW_TOPLEVEL_ARGS], exitCode: 0, stdout: worktreeRoot, stderr: "" },
            { args: [...GIT_COMMON_DIR_ARGS], exitCode: 0, stdout: commonDir, stderr: "" },
          ],
        });

        expect(await resolveBranchScopeDir(branchSlug, { cwd: worktreeRoot })).toEqual(
          await resolveBranchScopeDir(branchSlug, { cwd: worktreeRoot, deps: scripted }),
        );
        expect(await resolveWorktreeScopeDir({ cwd: worktreeRoot })).toBe(
          await resolveWorktreeScopeDir({ cwd: worktreeRoot, deps: scripted }),
        );
        expect(await resolveSessionsScopeDir({ cwd: worktreeRoot })).toEqual(
          await resolveSessionsScopeDir({ cwd: worktreeRoot, deps: scripted }),
        );
        expect(await resolveChangesScopeDir({ cwd: worktreeRoot })).toEqual(
          await resolveChangesScopeDir({ cwd: worktreeRoot, deps: scripted }),
        );
        expect(await resolveDraftsScopeDir({ cwd: worktreeRoot })).toEqual(
          await resolveDraftsScopeDir({ cwd: worktreeRoot, deps: scripted }),
        );
        expect(await resolveWorktreesScopeDir({ cwd: worktreeRoot })).toEqual(
          await resolveWorktreesScopeDir({ cwd: worktreeRoot, deps: scripted }),
        );
      }
    });
  });
});
