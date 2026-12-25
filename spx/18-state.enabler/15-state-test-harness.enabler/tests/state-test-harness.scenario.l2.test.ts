import { realpath } from "node:fs/promises";
import { dirname } from "node:path";

import { describe, expect, it } from "vitest";

import { GIT_DIR_BASENAME } from "@/lib/git/root";
import {
  arbitraryBarePoolLayoutCase,
  sampleMainCheckoutTestValue,
} from "@testing/generators/main-checkout/main-checkout";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryLayoutWithConfigAtInvocationAndRoot } from "@testing/generators/state/nested-product-layout";
import { withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";
import {
  materializeNestedProductLayout,
  withAncestorRepositoryChild,
} from "@testing/harnesses/state/nested-product-layout";
import { detectProductRootsInChildProcess } from "@testing/harnesses/state/product-root-probe";
import { withWorktreeLayoutEnv } from "@testing/harnesses/worktree-layout/worktree-layout";

describe("Scenario L2: state test harness real git fixtures", () => {
  it("places spx.config.* and a product spec only at the declared levels, each carrying that level's title and configuration value", async () => {
    const layout = sampleGeneratedValue(arbitraryLayoutWithConfigAtInvocationAndRoot());

    await materializeNestedProductLayout(layout, async (observation) => {
      expect(observation.gitDir).toBe(GIT_DIR_BASENAME);
      expect(observation.levels.map((level) => level.relativePath)).toEqual(
        layout.levels.map((level) => level.relativePath),
      );
      for (const [index, declared] of layout.levels.entries()) {
        const observed = observation.levels[index];
        if (declared.placed === null) {
          expect(observed.configFile).toBeNull();
          expect(observed.specFile).toBeNull();
          continue;
        }
        expect(observed.configFile?.value).toBe(declared.placed.configValue);
        expect(observed.specFile?.title).toBe(declared.placed.title);
      }
      expect(layout.levels.filter((level) => level.placed !== null).length).toBeGreaterThanOrEqual(2);
    });
  });

  it("reports no git directory until a repository is initialized at the root, then reports the local one", async () => {
    await withAncestorRepositoryChild(async (child) => {
      expect(await child.observeGitDir()).toBeNull();

      await child.initializeRepository();

      expect(await child.observeGitDir()).toBe(GIT_DIR_BASENAME);
    });
  });

  it("runs the resolvers in a child process and returns both product roots resolved there", async () => {
    await withGitWorktreeEnv(async (env) => {
      const root = await realpath(env.productDir);

      const roots = await detectProductRootsInChildProcess(root, {});

      expect(roots.worktreeProductRoot).toBe(root);
      expect(roots.gitCommonDirProductRoot).toBe(root);
    });
  });

  it("returns the worktree and Git-common-dir roots as distinct values in a bare-pool worktree", async () => {
    const layout = sampleMainCheckoutTestValue(arbitraryBarePoolLayoutCase());
    await withWorktreeLayoutEnv(layout.spec, async (env) => {
      const mainCheckout = await realpath(env.worktree(layout.mainCheckoutName));

      const roots = await detectProductRootsInChildProcess(mainCheckout, {});

      expect(roots.worktreeProductRoot).toBe(mainCheckout);
      expect(roots.gitCommonDirProductRoot).toBe(dirname(mainCheckout));
    });
  });
});
