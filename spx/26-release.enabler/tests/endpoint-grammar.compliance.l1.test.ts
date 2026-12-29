import { describe, expect, it } from "vitest";

import { RELEASE_CONTEXT_KIND } from "@/domains/release/product-context";
import { arbitraryReleaseEndpointDeclarationScenario } from "@testing/generators/release/endpoint-declaration";
import {
  arbitraryPartlyOwnedScenario,
  arbitrarySharedScanScenario,
  arbitrarySharedTestScenario,
  arbitraryTestLinkFormScenario,
  TEST_LINK_FORM_CASES,
} from "@testing/generators/release/ownership-forms";
import { arbitraryReleaseEndpointGrammarScenario } from "@testing/generators/release/product-context";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { observeReleaseCommandOverEndpoints } from "@testing/harnesses/release/endpoint-declaration";
import {
  observeReleaseOwnershipContext,
  observeReleaseRelatedTestRequests,
  readReleaseRangeContext,
} from "@testing/harnesses/release/product-context";

describe("release product-context endpoint grammar compliance", () => {
  it("reads each endpoint's tree by the grammar its own committed declaration selects", async () => {
    await assertProperty(
      arbitraryReleaseEndpointGrammarScenario(),
      async (scenario) => {
        const context = await readReleaseRangeContext(scenario);

        const documentPaths = context.map((document) => document.path);
        expect(documentPaths).toEqual(expect.arrayContaining([...scenario.ownGrammarSpecificationPaths]));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("reads no name only the other endpoint's grammar accepts as a valid node", async () => {
    await assertProperty(
      arbitraryReleaseEndpointGrammarScenario(),
      async (scenario) => {
        const context = await readReleaseRangeContext(scenario);

        const documentPaths = context.map((document) => document.path);
        expect(documentPaths).not.toContain(scenario.threeXNameAtFourZeroPath);
        expect(documentPaths).not.toContain(scenario.fourZeroNameAtThreeXPath);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("fails with a diagnostic naming the endpoint that commits an spx tree and no methodology version, before any agent invocation", async () => {
    await assertProperty(
      arbitraryReleaseEndpointDeclarationScenario(),
      async (scenario) => {
        const observation = await observeReleaseCommandOverEndpoints(scenario.undeclared);

        expect(observation.error).toEqual(
          expect.objectContaining({ message: expect.stringContaining(scenario.undeclared.undeclaredRef) }),
        );
        expect(observation.producerInvocations).toBe(0);
        expect(observation.auditorInvocations).toBe(0);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("fails no release whose endpoints each commit a methodology version", async () => {
    await assertProperty(
      arbitraryReleaseEndpointDeclarationScenario(),
      async (scenario) => {
        await expect(readReleaseRangeContext(scenario.conforming)).resolves.toBeDefined();
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});

describe("ownership of a changed file through a linked test", () => {
  it.each(TEST_LINK_FORM_CASES.map((formCase) => [formCase.label, formCase] as const))(
    "gives the changed file the linking node exactly when the endpoint's grammar admits the link: %s",
    async (_label, formCase) => {
      await assertProperty(
        arbitraryTestLinkFormScenario(formCase),
        async (scenario) => {
          const { context, error } = await observeReleaseOwnershipContext(scenario);

          expect(
            context?.filter(({ kind }) => kind === RELEASE_CONTEXT_KIND.SPECIFICATION).map(({ path }) => path),
          ).toEqual(scenario.expectedSpecificationPaths);
          expect(error).toEqual(
            formCase.admitted
              ? undefined
              : expect.objectContaining({ message: expect.stringContaining(scenario.changedSourcePath) }),
          );
        },
        { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
      );
    },
  );
});

describe("a changed file reached by a test linked from two node specifications", () => {
  it("has both linking nodes as owners", async () => {
    await assertProperty(
      arbitrarySharedTestScenario(),
      async (scenario) => {
        const { context, error } = await observeReleaseOwnershipContext(scenario);

        expect(error).toBeUndefined();
        expect(
          new Set(context?.filter(({ kind }) => kind === RELEASE_CONTEXT_KIND.SPECIFICATION).map(({ path }) => path)),
        ).toEqual(new Set(scenario.ownerSpecificationPaths));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});

describe("reachability requests of one release context", () => {
  it("counts each test only for the changed files it reaches", async () => {
    await assertProperty(
      arbitraryPartlyOwnedScenario(),
      async (scenario) => {
        const { context, error } = await observeReleaseOwnershipContext(scenario);

        expect(context).toBeUndefined();
        expect(error).toEqual(
          expect.objectContaining({ message: expect.stringContaining(scenario.unownedSourcePath) }),
        );
        expect(error).toEqual(
          expect.objectContaining({ message: expect.not.stringContaining(scenario.ownedSourcePath) }),
        );
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("asks each language once per endpoint, for all changed files together", async () => {
    await assertProperty(
      arbitrarySharedScanScenario(),
      async (scenario) => {
        const requestsByLanguage = await observeReleaseRelatedTestRequests(scenario);

        expect(requestsByLanguage.length).toBeGreaterThan(1);
        for (const requests of requestsByLanguage) {
          expect(requests.map(({ baseRef }) => baseRef)).toHaveLength(scenario.refs.length);
          expect(new Set(requests.map(({ baseRef }) => baseRef))).toEqual(new Set(scenario.refs));
          for (const { sourcePaths } of requests) expect(sourcePaths).toEqual(scenario.releaseData.changedPaths);
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
