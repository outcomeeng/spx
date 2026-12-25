import { describe, expect, it } from "vitest";

import { GIT_ROOT_COMMAND } from "@/lib/git/root";
import { arbitraryScriptedGitCalls } from "@testing/generators/test-environment/recording-git-runner";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

describe("recording git runner", () => {
  it("returns each scripted answer and records every command in order", async () => {
    await assertProperty(
      arbitraryScriptedGitCalls(),
      async ({ state, calls }) => {
        const runner = createRecordingGitRunner(state);
        for (const { command, cwd } of calls) {
          const result = await runner.execa(GIT_ROOT_COMMAND.EXECUTABLE, [...command.args], { cwd });
          expect(result).toEqual({ exitCode: command.exitCode, stdout: command.stdout, stderr: command.stderr });
        }
        expect(runner.received).toEqual(
          calls.map(({ command, cwd }) => ({ command: GIT_ROOT_COMMAND.EXECUTABLE, args: command.args, cwd })),
        );
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });

  it("returns each scripted answer synchronously and records every command in order", () => {
    assertProperty(
      arbitraryScriptedGitCalls(),
      ({ state, calls }) => {
        const runner = createRecordingGitRunner(state);
        for (const { command, cwd } of calls) {
          const result = runner.execaSync(GIT_ROOT_COMMAND.EXECUTABLE, [...command.args], { cwd });
          expect(result).toEqual({ exitCode: command.exitCode, stdout: command.stdout, stderr: command.stderr });
        }
        expect(runner.received).toEqual(
          calls.map(({ command, cwd }) => ({ command: GIT_ROOT_COMMAND.EXECUTABLE, args: command.args, cwd })),
        );
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });
});
