import { describe, expect, it } from "vitest";

import { arbitraryLocatorStoreCase } from "@testing/generators/agent/locator";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { observeSearchRealBoundary, withRipgrepLocatorStore } from "@testing/harnesses/agent/locator-boundary";

describe("agent search — ripgrep transcript locator", () => {
  it("names exactly the transcript whose text carries the needle in a two-file temporary store", async () => {
    await withRipgrepLocatorStore(sampleGeneratedValue(arbitraryLocatorStoreCase()), (observation) => {
      expect(observation.named).toEqual([observation.hitPath]);
      expect(observation.named).not.toContain(observation.missPath);
    });
  });

  it("agrees-with-real-file-system: in-memory locator and real ripgrep return the same session recorded inside the product", async () => {
    const observation = await observeSearchRealBoundary();

    expect(observation.inMemoryResults.map((result) => result.sessionId)).toEqual([observation.insideSessionId]);
    expect(observation.realResults.map((result) => result.sessionId)).toEqual([observation.insideSessionId]);
    expect(observation.realResults.map((result) => result.sessionId)).not.toContain(observation.outsideSessionId);
  });
});
