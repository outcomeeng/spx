import { describe, expect, it } from "vitest";

import { GIT_ROOT_COMMAND } from "@/lib/git/root";
import { arbitraryUnscriptedGitCommand } from "@testing/generators/test-environment/recording-git-runner";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";
import {
  createRecordingGitRunner,
  unscriptedGitMessage,
} from "@testing/harnesses/test-environment/recording-git-runner";

describe("recording git runner, unscripted commands", () => {
  it("fails every git command its repository state does not script, naming the command and its arguments", async () => {
    await assertProperty(
      arbitraryUnscriptedGitCommand(),
      async ({ state, args }) => {
        const runner = createRecordingGitRunner(state);
        await expect(runner.execa(GIT_ROOT_COMMAND.EXECUTABLE, [...args])).rejects.toThrow(
          unscriptedGitMessage(GIT_ROOT_COMMAND.EXECUTABLE, args),
        );
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });

  it("fails every synchronous git command its repository state does not script, naming the command and its arguments", () => {
    assertProperty(
      arbitraryUnscriptedGitCommand(),
      ({ state, args }) => {
        const runner = createRecordingGitRunner(state);
        expect(() => runner.execaSync(GIT_ROOT_COMMAND.EXECUTABLE, [...args])).toThrow(
          unscriptedGitMessage(GIT_ROOT_COMMAND.EXECUTABLE, args),
        );
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });
});
