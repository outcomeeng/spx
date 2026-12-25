import { describe, expect, it } from "vitest";

import { ReleaseNotesError } from "@/domains/release/release-notes";
import { arbitraryMarkdownBody } from "@testing/generators/methodology/plugin";
import { sampleReleaseNotesCompositionFixture } from "@testing/generators/release/release-notes";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  observeRealReleaseNotes,
  observeRealSymlinkedChangelog,
} from "@testing/harnesses/release/release-notes-boundary";
import { composeReleaseNotesCase } from "@testing/harnesses/release/release-notes-conformance";

describe("release notes over a real product directory", () => {
  it("agrees-with-real-file-system: holds the changelog an in-memory product holds", async () => {
    const fixture = sampleReleaseNotesCompositionFixture();
    const inMemory = await composeReleaseNotesCase({ releaseData: fixture.releaseData, content: fixture.conformant });
    const real = await observeRealReleaseNotes(fixture);

    expect(real).toBe(fixture.conformant);
    expect(real).toBe(inMemory.content);
  });

  it("real-symlink-unpromoted: fails on a changelog that links outside the product and changes no linked file", async () => {
    const observed = await observeRealSymlinkedChangelog(
      sampleReleaseNotesCompositionFixture(),
      sampleGeneratedValue(arbitraryMarkdownBody()),
    );

    expect(observed.error).toBeInstanceOf(ReleaseNotesError);
    expect(observed.linkedAfter).toBe(observed.linkedBefore);
  });
});
