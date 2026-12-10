import { describe, expect, it } from "vitest";

import { NODE_STATUS_TEST_GENERATOR } from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { currentMethodologyConfig } from "@testing/harnesses/node-status/node-status";
import { withRealStatusProduct } from "@testing/harnesses/node-status/node-status-boundary";
import { withInMemoryStatusProduct } from "@testing/harnesses/node-status/status-product";
import { observeDriftedStatusUpdate } from "@testing/harnesses/node-status/status-update";

describe("spx spec status --update over a real repository", () => {
  it("agrees-with-real-repository: writes the claim an in-memory product gets, and none for an untracked directory", async () => {
    const node = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
    const scenario = {
      config: currentMethodologyConfig(),
      node,
      untrackedStatusPath: sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.untrackedNodeStatusPath([node.dirName])),
    };
    const inMemory = await observeDriftedStatusUpdate(scenario, withInMemoryStatusProduct);
    const real = await observeDriftedStatusUpdate(scenario, withRealStatusProduct);

    expect(real.statusFiles).toEqual(inMemory.statusFiles);
    expect(Object.keys(real.statusFiles)).toEqual([real.trackedStatusPath]);
    expect(real.statusFiles[real.trackedStatusPath]).not.toBe(real.committedClaim);
  });
});
