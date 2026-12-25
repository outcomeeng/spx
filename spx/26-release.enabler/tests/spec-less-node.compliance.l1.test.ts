import { arbitraryReleaseDecisionCitationScenario } from "@testing/generators/release/product-context";
import {
  arbitraryRenamedProductSpecificationScenario,
  arbitrarySpecLessNodeScenario,
  SPEC_LESS_NODE_POSITION,
} from "@testing/generators/release/spec-less-node";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { observeReleaseOwnershipContext, readReleaseRangeContext } from "@testing/harnesses/release/product-context";
import { describe, expect, it } from "vitest";

describe("release product-context spec-less node compliance", () => {
  it("reads the context of an endpoint carrying a node directory without a committed specification and takes no document from that directory", async () => {
    const scenario = sampleGeneratedValue(arbitraryReleaseDecisionCitationScenario());

    const context = await readReleaseRangeContext(scenario);

    expect(context.length).toBeGreaterThan(0);
    expect(context.filter((document) => document.path.startsWith(`${scenario.specLessNodeDirectory}/`))).toEqual([]);
  });

  it.each(Object.values(SPEC_LESS_NODE_POSITION))(
    "reads the context of a changed path when the directory without a committed specification is %s",
    async (position) => {
      await assertProperty(
        arbitrarySpecLessNodeScenario(position),
        async (scenario) => {
          const context = await readReleaseRangeContext(scenario);

          expect(context.map((document) => document.path)).toEqual(scenario.documentPaths);
        },
        { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
      );
    },
  );

  it("fails on a nested product whose specification is committed under another name than the product form", async () => {
    await assertProperty(
      arbitraryRenamedProductSpecificationScenario(),
      async (scenario) => {
        const { context, error } = await observeReleaseOwnershipContext(scenario);

        expect(context).toBeUndefined();
        expect(error).toEqual(expect.objectContaining({ message: expect.stringContaining(scenario.absentPath) }));
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});
