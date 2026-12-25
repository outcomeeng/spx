import { beforeAll, describe, expect, it } from "vitest";

import { GIT_TEST_CONFIG, GIT_TEST_OUTPUT } from "@testing/harnesses/git-test-vocabulary";
import {
  type GitWorktreeObservations,
  observeGitWorktree,
  observeOutsideRemoval,
  type OutsideRemovalObservation,
} from "@testing/harnesses/git-worktree/git-worktree-observations";

describe("withGitWorktreeEnv over a real repository", () => {
  let observed: GitWorktreeObservations;
  let outside: OutsideRemovalObservation;

  beforeAll(async () => {
    [observed, outside] = await Promise.all([
      observeGitWorktree(),
      observeOutsideRemoval(),
    ]);
  });

  it("delivers a configured repository under os.tmpdir() with no GIT_* variable but the ceiling", () => {
    expect(observed.inside.underTempRoot).toBe(true);
    expect(observed.inside.productDirExisted).toBe(true);
    expect(observed.inside.email).toBe(GIT_TEST_CONFIG.EMAIL);
    expect(observed.inside.userName).toBe(GIT_TEST_CONFIG.USER_NAME);
    expect(observed.inside.gitVariables).toEqual([]);
  });

  it("removes productDir after the callback returns", () => {
    expect(observed.returned.productDirExists).toBe(false);
  });

  it("removes productDir and rethrows the callback's error unchanged", () => {
    expect(observed.thrown.productDirExists).toBe(false);
    expect(observed.thrown.received).toBe(observed.thrown.error);
  });

  it("lists a tracked path after a commit", () => {
    expect(observed.inside.committedPaths).toContain(observed.inside.trackedPath);
  });

  it("lists an untracked path", () => {
    expect(observed.inside.untrackedPaths).toContain(observed.inside.untrackedPath);
  });

  it("lists a submodule as a single entry and none of its files", () => {
    const { pathsWithSubmodule, submodulePath } = observed.inside;

    expect(pathsWithSubmodule.filter((path) => path === submodulePath)).toHaveLength(1);
    expect(pathsWithSubmodule.filter((path) => path.startsWith(`${submodulePath}/`))).toEqual([]);
  });

  it("returns a git command's standard output with no surrounding whitespace", () => {
    expect(observed.inside.insideWorkTree).toBe(GIT_TEST_OUTPUT.IS_INSIDE_WORK_TREE_TRUE);
  });

  it("omits the path each ignore source matches once that source is configured", () => {
    for (const path of observed.inside.ignoredPaths) {
      expect(observed.inside.listedBeforeIgnore).toContain(path);
      expect(observed.inside.listedAfterIgnore).not.toContain(path);
    }
  });

  it("removes the environment under os.tmpdir() and refuses a directory outside it", () => {
    expect(observed.inside.underTempRoot).toBe(true);
    expect(observed.returned.productDirExists).toBe(false);
    expect(outside.refused).toBe(true);
    expect(outside.intact).toBe(true);
  });

  it("resolves productDir for git run through the harness and through code that inherits process.env", () => {
    expect(observed.inside.gitVariables).toEqual([]);
    expect(observed.inside.harnessRepository).toBe(observed.inside.repository);
    expect(observed.inside.inheritedRepository).toBe(observed.inside.repository);
  });

  it("restores the variable the caller held and removes the one it lacked, after a return and a throw", () => {
    for (const run of [observed.returned, observed.thrown]) {
      expect(run.heldAfter).toBe(run.heldBefore);
      expect(run.lackedHasEntry).toBe(false);
    }
  });
});
