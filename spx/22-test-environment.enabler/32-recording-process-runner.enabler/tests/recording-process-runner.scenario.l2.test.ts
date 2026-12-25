import { describe, expect, it } from "vitest";

import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryRealProcessCommand } from "@testing/generators/test-environment/recording-process-runner";
import { runRealProcess, withProcessBoundaryDir } from "@testing/harnesses/test-environment/process-boundary";
import {
  collectProcessOutcome,
  createRecordingProcessRunner,
} from "@testing/harnesses/test-environment/recording-process-runner";

describe("recording process runner, real boundary", () => {
  it("returns the exit code and output of a real run of the scripted command", async () => {
    const { command, args } = sampleGeneratedValue(arbitraryRealProcessCommand());
    await withProcessBoundaryDir(async (cwd) => {
      const recorded = await runRealProcess(command, args, cwd);
      const runner = createRecordingProcessRunner([{ command, args, ...recorded }]);

      const scripted = await collectProcessOutcome(runner.spawn(command, args, { cwd }));
      const real = await runRealProcess(command, args, cwd);

      expect(scripted).toEqual(real);
    });
  });
});
