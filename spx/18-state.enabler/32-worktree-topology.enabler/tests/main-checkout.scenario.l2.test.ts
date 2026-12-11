import { realpath } from "node:fs/promises";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { detectMainCheckout, gatherGitFacts } from "@/lib/git/root";
import { compareAsciiStrings } from "@/lib/state-store";
import {
  arbitraryBarePoolLayoutCase,
  arbitrarySingleTreeLayoutCase,
  sampleMainCheckoutTestValue,
} from "@testing/generators/main-checkout/main-checkout";
import {
  createWorktreeLayoutEnv,
  type DisposableWorktreeLayoutEnv,
} from "@testing/harnesses/worktree-layout/worktree-layout";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

function sortedPaths(paths: Iterable<string>): string[] {
  return [...paths].sort(compareAsciiStrings);
}

async function realpaths(paths: Iterable<string>): Promise<string[]> {
  return Promise.all([...paths].map((path) => realpath(path)));
}

describe("Scenario L2: detectMainCheckout against real git layouts", () => {
  const singleTreeLayout = sampleMainCheckoutTestValue(arbitrarySingleTreeLayoutCase());
  const barePoolLayout = sampleMainCheckoutTestValue(arbitraryBarePoolLayoutCase());
  let singleTreeEnv: DisposableWorktreeLayoutEnv;
  let barePoolEnv: DisposableWorktreeLayoutEnv;

  beforeAll(async () => {
    singleTreeEnv = await createWorktreeLayoutEnv(singleTreeLayout.spec);
    barePoolEnv = await createWorktreeLayoutEnv(barePoolLayout.spec);
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    await barePoolEnv?.cleanup();
    await singleTreeEnv?.cleanup();
  });

  it("treats the lone working tree as the main checkout in a real non-bare single-tree repository", async () => {
    expect(await detectMainCheckout(singleTreeEnv.worktree(singleTreeLayout.mainCheckoutName))).toBe(true);
  });

  it("treats the origin-repository-named worktree as the main checkout and feature worktrees as not in a real bare-repository pool", async () => {
    expect(await detectMainCheckout(barePoolEnv.worktree(barePoolLayout.mainCheckoutName))).toBe(true);
    for (const name of barePoolLayout.otherNames) {
      expect(await detectMainCheckout(barePoolEnv.worktree(name))).toBe(false);
    }

    const facts = await gatherGitFacts(barePoolEnv.worktree(barePoolLayout.mainCheckoutName));
    expect(facts).not.toBeNull();
    expect(sortedPaths(await realpaths(facts?.worktreeRoots ?? []))).toEqual(
      sortedPaths(await realpaths(Object.values(barePoolEnv.worktrees))),
    );
  });
});
