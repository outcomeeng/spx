import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { GIT_ROOT_COMMAND } from "@/lib/git/root";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitraryRepositoryHistory,
  repositoryStateOfHistory,
} from "@testing/generators/test-environment/recording-git-runner";
import {
  type GitBoundary,
  prepareGitBoundary,
  removeGitBoundary,
  runRealGit,
} from "@testing/harnesses/test-environment/git-boundary";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

describe("recording git runner, real boundary", () => {
  const history = sampleGeneratedValue(arbitraryRepositoryHistory());
  const state = repositoryStateOfHistory(history);
  let boundary: GitBoundary;

  beforeAll(async () => {
    boundary = await prepareGitBoundary(history);
  });

  afterAll(async () => {
    await removeGitBoundary(boundary);
  });

  it("answers each read command with the exit code and output real git gives on the committed bundle's clone", async () => {
    const runner = createRecordingGitRunner(state);
    for (const { args } of state.commands) {
      const scripted = await runner.execa(GIT_ROOT_COMMAND.EXECUTABLE, [...args]);
      const committed = await runRealGit(boundary.committedClone, args);
      const built = await runRealGit(boundary.builtClone, args);
      expect({ exitCode: scripted.exitCode, stdout: scripted.stdout }).toEqual({
        exitCode: committed.exitCode,
        stdout: committed.stdout,
      });
      expect({ exitCode: built.exitCode, stdout: built.stdout }).toEqual({
        exitCode: committed.exitCode,
        stdout: committed.stdout,
      });
    }
  });
});
