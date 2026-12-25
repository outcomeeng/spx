import { describe, expect, it } from "vitest";

import { observeResumeRealBoundary } from "@testing/harnesses/agent/locator-boundary";

describe("agent resume real boundary", () => {
  it("agrees-with-real-file-system: in-memory and real agent homes list the same three sessions recorded inside the worktree", async () => {
    const observation = await observeResumeRealBoundary();

    for (const sessionId of observation.insideSessionIds) {
      expect(observation.inMemoryOutput).toContain(sessionId);
      expect(observation.realOutput).toContain(sessionId);
    }
    for (const sessionId of observation.outsideSessionIds) {
      expect(observation.inMemoryOutput).not.toContain(sessionId);
      expect(observation.realOutput).not.toContain(sessionId);
    }
  });
});
