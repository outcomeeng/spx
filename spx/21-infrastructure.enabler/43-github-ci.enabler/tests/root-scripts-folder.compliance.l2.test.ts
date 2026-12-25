import { describe, expect, it } from "vitest";

import { repositoryWithRootScriptsFolder } from "@testing/generators/root-scripts-folder";
import { PRODUCT_ROOT } from "@testing/harnesses/constants";
import { listTrackedRootScripts, listTrackedRootScriptsOf } from "@testing/harnesses/root-scripts-folder";

describe("Compliance L2: repository root", () => {
  it("tracks no file under a scripts folder at the root", async () => {
    expect(await listTrackedRootScripts(PRODUCT_ROOT)).toEqual([]);
  });

  it("finds each tracked file under the folder and no other file", async () => {
    const scenario = repositoryWithRootScriptsFolder();

    expect(new Set(await listTrackedRootScriptsOf(scenario))).toEqual(new Set(scenario.trackedUnderFolder));
  });
});
