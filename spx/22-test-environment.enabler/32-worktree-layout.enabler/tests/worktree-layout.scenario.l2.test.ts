import { isAbsolute } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import {
  observeWorktreeLayout,
  type WorktreeLayoutObservations,
} from "@testing/harnesses/worktree-layout/worktree-layout-observations";

describe("worktree layout over real repositories", () => {
  let observed: WorktreeLayoutObservations;

  beforeAll(async () => {
    observed = await observeWorktreeLayout();
  });

  it("resolves a provisioned worktree by name to git's worktree root, and throws for a name not provisioned", () => {
    expect(isAbsolute(observed.worktreePath)).toBe(true);
    expect(observed.isGitRepo).toBe(true);
    expect(observed.canonicalRoot).toBe(observed.canonicalPath);
    expect(observed.missingNameThrew).toBe(true);
  });

  it("throws when a non-bare layout declares no worktrees", () => {
    expect(observed.emptyLayoutThrew).toBe(true);
  });

  it("strips a GIT_* variable for the callback and restores it after a return and a throw", () => {
    expect(observed.thrown.received).toBe(observed.thrown.error);
    for (const run of [observed.returned, observed.thrown]) {
      expect(run.dirInside).toBeUndefined();
      expect(run.dirAfter).toBe(run.callerDir);
    }
  });

  it("keeps GIT_CEILING_DIRECTORIES at the caller's value during and after a return and a throw", () => {
    for (const run of [observed.returned, observed.thrown]) {
      expect(run.ceilingInside).toBe(run.callerCeiling);
      expect(run.ceilingAfter).toBe(run.callerCeiling);
    }
  });
});
