import { describe, expect, it } from "vitest";

import { DOCUMENTATION_SYNC_AUDIT_APPROVED } from "@/domains/release/documentation-sync";
import {
  arbitraryMultiDocumentSyncScenario,
  documentationContentEntries,
} from "@testing/generators/release/documentation";
import { sampleReleaseTestValue } from "@testing/generators/release/release";
import { observeConfiguredDocumentationSync } from "@testing/harnesses/release/documentation-sync";
import {
  observeRealDocumentationSync,
  observeRealSymlinkedDocument,
} from "@testing/harnesses/release/documentation-sync-boundary";

describe("documentation sync over a real product directory", () => {
  it("agrees-with-real-file-system: holds the updated documents an in-memory product holds", async () => {
    const scenario = sampleReleaseTestValue(arbitraryMultiDocumentSyncScenario());
    const inMemory = await observeConfiguredDocumentationSync(
      scenario,
      async () => DOCUMENTATION_SYNC_AUDIT_APPROVED,
    );
    const real = await observeRealDocumentationSync(scenario);

    expect(real.error).toBeUndefined();
    expect(real.documents).toEqual(documentationContentEntries(scenario, scenario.updated));
    expect(real.documents).toEqual(inMemory.actual);
  });

  it("real-symlink-unpromoted: fails on a document that links outside the product and changes no document", async () => {
    const scenario = sampleReleaseTestValue(arbitraryMultiDocumentSyncScenario());
    const observed = await observeRealSymlinkedDocument(scenario);

    expect(observed.error).toBeInstanceOf(Error);
    expect(observed.documents).toEqual(documentationContentEntries(scenario, scenario.original));
  });
});
