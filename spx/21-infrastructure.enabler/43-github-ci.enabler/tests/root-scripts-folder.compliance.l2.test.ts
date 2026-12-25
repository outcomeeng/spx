import { describe, expect, it } from "vitest";

import { findRootScriptsFolderUses } from "@testing/harnesses/root-scripts-folder";

describe("Compliance L2: repository root", () => {
  it("tracks no file under a scripts folder at the root and names no path under it", async () => {
    const uses = await findRootScriptsFolderUses();

    expect(uses.trackedFiles).toEqual([]);
    expect(uses.readers).toEqual([]);
  });
});
