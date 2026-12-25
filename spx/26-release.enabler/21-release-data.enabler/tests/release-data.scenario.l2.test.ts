import { describe, expect, it } from "vitest";

import { observeReleaseDataBoundary } from "@testing/harnesses/release/release-data-boundary";

describe("computeReleaseData over a real repository", () => {
  it("returns the release data scripted git answers give for the later of two tags around a merge", async () => {
    const observed = await observeReleaseDataBoundary();

    expect(observed.real.previousTag).toBe(observed.previousTag);
    expect(observed.real.changedPaths).toContain(observed.mergeOnlyPath);
    expect(observed.real).toEqual(observed.inMemory);
  });
});
