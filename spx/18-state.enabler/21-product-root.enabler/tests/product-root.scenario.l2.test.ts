import { mkdir, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  detectGitCommonDirProductRoot,
  detectWorktreeProductRoot,
  GIT_COMMON_DIR_ARGS,
  GIT_DIR_BASENAME,
  GIT_SHOW_TOPLEVEL_ARGS,
} from "@/lib/git/root";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import {
  arbitraryBarePoolLayoutCase,
  sampleMainCheckoutTestValue,
} from "@testing/generators/main-checkout/main-checkout";
import { withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";
import {
  detectProductRootsInChildProcess,
  POLLUTED_GIT_ENVIRONMENT,
} from "@testing/harnesses/state/product-root-probe";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";
import { withWorktreeLayoutEnv } from "@testing/harnesses/worktree-layout/worktree-layout";

describe("Scenario L2: worktree and shared product roots against real git", () => {
  it("names the corresponding local and shared product roots from a subdirectory in a bare pool and a single repository", async () => {
    const layout = sampleMainCheckoutTestValue(arbitraryBarePoolLayoutCase());
    const subdirSegment = sampleMainCheckoutTestValue(arbitraryPathSegment());

    await withWorktreeLayoutEnv(layout.spec, async (env) => {
      const mainCheckout = await realpath(env.worktree(layout.mainCheckoutName));
      const poolSubdir = join(mainCheckout, subdirSegment);
      await mkdir(poolSubdir, { recursive: true });
      const bareDir = join(dirname(mainCheckout), `${layout.spec.bareName}${GIT_DIR_BASENAME}`);

      const scriptedPool = createRecordingGitRunner({
        commands: [
          { args: [...GIT_SHOW_TOPLEVEL_ARGS], exitCode: 0, stdout: mainCheckout, stderr: "" },
          { args: [...GIT_COMMON_DIR_ARGS], exitCode: 0, stdout: bareDir, stderr: "" },
        ],
      });

      const realLocal = await detectWorktreeProductRoot(poolSubdir);
      const scriptedLocal = await detectWorktreeProductRoot(poolSubdir, scriptedPool);
      const realShared = await detectGitCommonDirProductRoot(poolSubdir);
      const scriptedShared = await detectGitCommonDirProductRoot(poolSubdir, scriptedPool);

      expect(realLocal.productDir).toBe(scriptedLocal.productDir);
      expect(realShared.worktreeRoot).toBe(scriptedShared.worktreeRoot);
      expect(realShared.productDir).toBe(scriptedShared.productDir);
    });

    await withGitWorktreeEnv(async (env) => {
      const root = await realpath(env.productDir);
      const subdir = join(root, subdirSegment);
      await mkdir(subdir, { recursive: true });

      const scriptedSingle = createRecordingGitRunner({
        commands: [
          { args: [...GIT_SHOW_TOPLEVEL_ARGS], exitCode: 0, stdout: root, stderr: "" },
          { args: [...GIT_COMMON_DIR_ARGS], exitCode: 0, stdout: join(root, GIT_DIR_BASENAME), stderr: "" },
        ],
      });

      const realLocal = await detectWorktreeProductRoot(subdir);
      const scriptedLocal = await detectWorktreeProductRoot(subdir, scriptedSingle);
      const realShared = await detectGitCommonDirProductRoot(subdir);
      const scriptedShared = await detectGitCommonDirProductRoot(subdir, scriptedSingle);

      expect(realLocal.productDir).toBe(scriptedLocal.productDir);
      expect(realShared.worktreeRoot).toBe(scriptedShared.worktreeRoot);
      expect(realShared.productDir).toBe(scriptedShared.productDir);

      const isolatedRoots = await detectProductRootsInChildProcess(root, POLLUTED_GIT_ENVIRONMENT);
      expect(isolatedRoots.worktreeProductRoot).toBe(root);
      expect(isolatedRoots.gitCommonDirProductRoot).toBe(root);
    });
  });
});
