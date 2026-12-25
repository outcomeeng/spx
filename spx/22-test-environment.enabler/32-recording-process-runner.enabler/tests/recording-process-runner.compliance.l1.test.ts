import { describe, expect, it } from "vitest";

import { arbitraryUnscriptedProcess } from "@testing/generators/test-environment/recording-process-runner";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";
import {
  createRecordingProcessRunner,
  unscriptedProcessMessage,
} from "@testing/harnesses/test-environment/recording-process-runner";

describe("recording process runner, unscripted commands", () => {
  it("fails every command its script does not hold, naming the command and its arguments", () => {
    assertProperty(
      arbitraryUnscriptedProcess(),
      ({ script, command, args }) => {
        const runner = createRecordingProcessRunner(script);
        expect(() => runner.spawn(command, args)).toThrow(unscriptedProcessMessage(command, args));
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });
});
