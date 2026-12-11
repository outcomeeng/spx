import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  changedPathsForCommittedRange,
  changedPathsForDirtyWorktree,
  changedPathsForStagedComparison,
  changedPathsForWorktreeComparison,
  untrackedProductPaths,
} from "@/lib/git/changed-paths";
import { defaultGitDependencies } from "@/lib/git/root";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { GIT_TEST_FLAGS, GIT_TEST_REF, GIT_TEST_SUBCOMMANDS, readGit } from "@testing/harnesses/git-test-constants";
import { withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";
import { GIT_CHANGED_PATHS_ARGS } from "@testing/harnesses/git/changed-paths";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

describe("Scenario L2: git utility changed paths against real git", () => {
  it("returns the same product paths from scripted git answers and a temporary git repository across all five queries", async () => {
    const dir = sampleGeneratedValue(arbitraryPathSegment());
    const stem = sampleGeneratedValue(arbitraryPathSegment());
    const originalPath = `${dir}/${stem}.ts`;
    const renamedPath = `${dir}/${stem}-moved.ts`;
    const stagedPath = `${dir}/${stem}-staged.ts`;
    const unstagedPath = `${dir}/${stem}-unstaged.ts`;
    const spacedUntrackedPath = `${dir}/${stem} with space.ts`;

    await withGitWorktreeEnv(async (env) => {
      await env.writeTracked(originalPath, "v1\n");
      await env.writeTracked(unstagedPath, "u1\n");
      await env.commit("baseline");
      const base = await readGit(env.productDir, [GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_REF.HEAD_NAME]);

      await rename(join(env.productDir, originalPath), join(env.productDir, renamedPath));
      await env.runGit([GIT_TEST_SUBCOMMANDS.ADD, "."]);
      await env.commit("move-file");
      const head = await readGit(env.productDir, [GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_REF.HEAD_NAME]);

      // Staged change
      const stagedAbs = join(env.productDir, stagedPath);
      await mkdir(dirname(stagedAbs), { recursive: true });
      await writeFile(stagedAbs, "staged\n");
      await env.runGit([GIT_TEST_SUBCOMMANDS.ADD, stagedPath]);

      // Unstaged change
      await writeFile(join(env.productDir, unstagedPath), "u2\n");

      // Untracked path with space
      const untrackedAbs = join(env.productDir, spacedUntrackedPath);
      await mkdir(dirname(untrackedAbs), { recursive: true });
      await writeFile(untrackedAbs, "untracked\n");

      const rangeArgs = [
        GIT_CHANGED_PATHS_ARGS.DIFF,
        GIT_CHANGED_PATHS_ARGS.NAME_STATUS,
        GIT_CHANGED_PATHS_ARGS.NULL_DELIMITED,
        `${base}..${head}`,
      ];
      const stagedArgs = [
        GIT_CHANGED_PATHS_ARGS.DIFF,
        GIT_TEST_FLAGS.CACHED,
        GIT_CHANGED_PATHS_ARGS.NAME_STATUS,
        GIT_CHANGED_PATHS_ARGS.NULL_DELIMITED,
        base,
      ];
      const worktreeArgs = [
        GIT_CHANGED_PATHS_ARGS.DIFF,
        GIT_CHANGED_PATHS_ARGS.NAME_STATUS,
        GIT_CHANGED_PATHS_ARGS.NULL_DELIMITED,
        base,
      ];
      const dirtyArgs = [
        GIT_CHANGED_PATHS_ARGS.DIFF,
        GIT_CHANGED_PATHS_ARGS.NAME_STATUS,
        GIT_CHANGED_PATHS_ARGS.NULL_DELIMITED,
      ];
      const untrackedArgs = [
        GIT_TEST_SUBCOMMANDS.LS_FILES,
        GIT_TEST_FLAGS.OTHERS,
        GIT_TEST_FLAGS.EXCLUDE_STANDARD,
        GIT_CHANGED_PATHS_ARGS.NULL_DELIMITED,
      ];

      const rangeOut = (await defaultGitDependencies.execa("git", rangeArgs, { cwd: env.productDir })).stdout;
      const stagedOut = (await defaultGitDependencies.execa("git", stagedArgs, { cwd: env.productDir })).stdout;
      const worktreeOut = (await defaultGitDependencies.execa("git", worktreeArgs, { cwd: env.productDir })).stdout;
      const dirtyOut = (await defaultGitDependencies.execa("git", dirtyArgs, { cwd: env.productDir })).stdout;
      const untrackedOut = (await defaultGitDependencies.execa("git", untrackedArgs, { cwd: env.productDir })).stdout;

      const scripted = createRecordingGitRunner({
        commands: [
          { args: rangeArgs, exitCode: 0, stdout: rangeOut, stderr: "" },
          { args: stagedArgs, exitCode: 0, stdout: stagedOut, stderr: "" },
          { args: worktreeArgs, exitCode: 0, stdout: worktreeOut, stderr: "" },
          { args: dirtyArgs, exitCode: 0, stdout: dirtyOut, stderr: "" },
          { args: untrackedArgs, exitCode: 0, stdout: untrackedOut, stderr: "" },
        ],
      });

      expect(
        await changedPathsForCommittedRange({ productDir: env.productDir, base, head, git: defaultGitDependencies }),
      )
        .toEqual(await changedPathsForCommittedRange({ productDir: env.productDir, base, head, git: scripted }));
      expect(await changedPathsForStagedComparison({ productDir: env.productDir, base, git: defaultGitDependencies }))
        .toEqual(await changedPathsForStagedComparison({ productDir: env.productDir, base, git: scripted }));
      expect(await changedPathsForWorktreeComparison({ productDir: env.productDir, base, git: defaultGitDependencies }))
        .toEqual(await changedPathsForWorktreeComparison({ productDir: env.productDir, base, git: scripted }));
      expect(await changedPathsForDirtyWorktree({ productDir: env.productDir, git: defaultGitDependencies }))
        .toEqual(await changedPathsForDirtyWorktree({ productDir: env.productDir, git: scripted }));
      expect(await untrackedProductPaths({ productDir: env.productDir, git: defaultGitDependencies }))
        .toEqual(await untrackedProductPaths({ productDir: env.productDir, git: scripted }));
    });
  });
});
