import { describe, expect, it } from "vitest";

import {
  sampleVerificationInputValue,
  VERIFICATION_INPUT_TEST_GENERATOR,
} from "@testing/generators/verification-input";
import { createInMemoryVerificationInputEnv } from "@testing/harnesses/verification-input/in-memory";

describe("verification input inspection effects", () => {
  it("leaves the worktree tree byte for byte unchanged and writes no state", async () => {
    const scenario = sampleVerificationInputValue(VERIFICATION_INPUT_TEST_GENERATOR.fileScenario());

    const env = createInMemoryVerificationInputEnv();
    await env.writeFile(scenario.path, scenario.bytes);
    const before = await env.snapshot();

    await env.inspect(scenario.path);
    await env.inspect(scenario.otherPath);

    expect(await env.snapshot()).toEqual(before);
  });
});
