import { beforeAll, describe, expect, it } from "vitest";

import {
  observeReleaseContextBoundary,
  type ReleaseContextBoundaryObservation,
} from "@testing/harnesses/release/release-context-boundary";

describe("release product context over a real repository", () => {
  let observed: ReleaseContextBoundaryObservation;

  beforeAll(async () => {
    observed = await observeReleaseContextBoundary();
  });

  it("selects the documents scripted git answers select across a 3.2 and a 4.0 endpoint", () => {
    expect(observed.grammarRange.real.length).toBeGreaterThan(0);
    expect(observed.grammarRange.real).toEqual(observed.grammarRange.inMemory);
  });

  it("selects the decisions the committed endpoint cites, whatever the working tree holds uncommitted", () => {
    expect(observed.citingEndpoint.real.length).toBeGreaterThan(0);
    expect(observed.citingEndpoint.real).toEqual(observed.citingEndpoint.inMemory);
  });
});
