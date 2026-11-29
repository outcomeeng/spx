import { describe, expect, it } from "vitest";

import { arbitraryProcessCalls } from "@testing/generators/test-environment/recording-process-runner";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";
import {
  collectProcessOutcome,
  createRecordingProcessRunner,
} from "@testing/harnesses/test-environment/recording-process-runner";

describe("recording process runner", () => {
  it("returns each scripted outcome and records every call in order", async () => {
    await assertProperty(
      arbitraryProcessCalls(),
      async (calls) => {
        const runner = createRecordingProcessRunner(calls.map(({ scripted }) => scripted));
        for (const { scripted, cwd, env } of calls) {
          const outcome = await collectProcessOutcome(runner.spawn(scripted.command, scripted.args, { cwd, env }));
          expect(outcome).toEqual({
            exitCode: scripted.exitCode,
            signal: scripted.signal,
            stdout: scripted.stdout,
            stderr: scripted.stderr,
          });
        }
        expect(runner.received).toEqual(
          calls.map(({ scripted, cwd, env }) => ({ command: scripted.command, args: scripted.args, cwd, env })),
        );
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });
});
