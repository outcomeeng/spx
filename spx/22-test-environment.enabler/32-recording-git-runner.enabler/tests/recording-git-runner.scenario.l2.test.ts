import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { GIT_ROOT_COMMAND } from "@/lib/git/root";
import { repositoryStateOfHistory } from "@testing/generators/test-environment/recording-git-runner";
import {
  type GitBoundary,
  prepareGitBoundary,
  readRepositoryHistoryFixture,
  removeGitBoundary,
  runRealGit,
} from "@testing/harnesses/test-environment/git-boundary";
import {
  createRecordingGitRunner,
  type GitRepositoryState,
} from "@testing/harnesses/test-environment/recording-git-runner";

describe("recording git runner, real boundary", () => {
  let boundary: GitBoundary;
  let state: GitRepositoryState;

  beforeAll(async () => {
    state = repositoryStateOfHistory(await readRepositoryHistoryFixture());
    boundary = await prepareGitBoundary();
  });

  afterAll(async () => {
    await removeGitBoundary(boundary);
  });

  it("answers each read command with the exit code and output real git gives on the committed bundle's clone", async () => {
    const runner = createRecordingGitRunner(state);
    for (const { args } of state.commands) {
      const scripted = await runner.execa(GIT_ROOT_COMMAND.EXECUTABLE, [...args]);
      const real = await runRealGit(boundary.clone, args);
      expect({ exitCode: scripted.exitCode, stdout: scripted.stdout }).toEqual({
        exitCode: real.exitCode,
        stdout: real.stdout,
      });
    }
  });
});
