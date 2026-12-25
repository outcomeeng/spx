import { describe, expect, it } from "vitest";

import {
  repositoryWithoutRootScriptsFolder,
  repositoryWithRootScriptsFolder,
} from "@testing/generators/root-scripts-folder";
import { PRODUCT_ROOT } from "@testing/harnesses/constants";
import { findRootScriptsFolderUses, findUsesInTemporaryRepository } from "@testing/harnesses/root-scripts-folder";

describe("Compliance L2: repository root", () => {
  it("tracks no file under a scripts folder at the root and names no path under it", async () => {
    const uses = await findRootScriptsFolderUses(PRODUCT_ROOT);

    expect(uses.trackedFiles).toEqual([]);
    expect(uses.readers).toEqual([]);
  });

  it("finds a tracked file under the folder and each listed file that names it, in every form", async () => {
    const { files, trackedFiles, readers } = repositoryWithRootScriptsFolder();
    const uses = await findUsesInTemporaryRepository(files);

    expect(uses.trackedFiles).toEqual(trackedFiles);
    expect([...uses.readers].sort()).toEqual([...readers].sort());
  });

  it("leaves a scripts folder below another folder and the bare word alone", async () => {
    const { files, trackedFiles, readers } = repositoryWithoutRootScriptsFolder();
    const uses = await findUsesInTemporaryRepository(files);

    expect(uses.trackedFiles).toEqual(trackedFiles);
    expect(uses.readers).toEqual(readers);
  });
});
