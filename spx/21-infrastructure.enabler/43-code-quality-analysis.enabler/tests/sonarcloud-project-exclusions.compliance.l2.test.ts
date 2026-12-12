import { describe, expect, it } from "vitest";

import { inspectCommitBoundaryHooks, readProductLefthookConfig } from "@testing/harnesses/precommit/hook-install";
import { assertSonarCloudPropertiesDeclareNoProjectExclusions } from "@testing/harnesses/validation/sonarcloud-project-exclusions";

describe("Compliance L2: SonarCloud project exclusions", () => {
  it("keeps SonarCloud project-side exclusions out of the repository properties file", async () => {
    await expect(assertSonarCloudPropertiesDeclareNoProjectExclusions()).resolves.toBeUndefined();
  });

  it("keeps SonarCloud fixture-exclusion synchronization and analysis out of commit-boundary hooks", async () => {
    const config = await readProductLefthookConfig();
    const inspection = inspectCommitBoundaryHooks(config);

    expect(inspection.sonarCloudCommitBoundaryFragmentsFound).toEqual([]);
  });
});
