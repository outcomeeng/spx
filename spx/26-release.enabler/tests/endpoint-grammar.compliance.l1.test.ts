import { describe, expect, it } from "vitest";

import { RELEASE_CONTEXT_KIND } from "@/domains/release/product-context";
import { arbitraryReleaseEndpointDeclarationScenario } from "@testing/generators/release/endpoint-declaration";
import {
  arbitraryDistinctBranchOwnersScenario,
  arbitraryNonLocalTestLinkScenario,
  arbitraryPartlyOwnedScenario,
  arbitrarySharedScanScenario,
  arbitrarySharedTestTreeScenario,
  arbitraryTestLinkFormScenario,
  ENDPOINT_GRAMMARS,
  NON_LOCAL_TEST_LINK_CASES,
  SHARED_TEST_TREE_CASE,
  TEST_LINK_FORM_CASES,
} from "@testing/generators/release/ownership-forms";
import { arbitraryReleaseEndpointGrammarScenario } from "@testing/generators/release/product-context";
import { assertProperty, PROPERTY_CLASSIFICATION, PROPERTY_LEVEL } from "@testing/harnesses/property/property";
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
        { ...PROPERTY_CLASSIFICATION.SMALL_L1 },
      );
    },
  );

  it.each(NON_LOCAL_TEST_LINK_CASES.map((testCase) => [testCase.label, testCase] as const))(
    "claims no owner for a forbidden non-local test link: %s",
    async (_label, testCase) => {
      await assertProperty(
        arbitraryNonLocalTestLinkScenario(testCase),
        async (scenario) => {
          const { context, error } = await observeReleaseOwnershipContext(scenario);

          expect(context).toBeUndefined();
          expect(error).toEqual(
            expect.objectContaining({ message: expect.stringContaining(scenario.changedSourcePath) }),
          );
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );
    },
  );

  it.each(Object.values(SHARED_TEST_TREE_CASE))(
    "does not lose the inner owner when outer and inner nodes both link one shared test through a plain directory: %s",
    async (treeCase) => {
      await assertProperty(
        arbitrarySharedTestTreeScenario(treeCase),
        async (scenario) => {
          const { context, error } = await observeReleaseOwnershipContext(scenario);

          expect(error).toBeUndefined();
          expect(
            context?.filter(({ kind }) => kind === RELEASE_CONTEXT_KIND.SPECIFICATION).map(({ path }) => path),
          ).toEqual(scenario.expectedSpecificationPaths);
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );
    },
  );

  it.each(ENDPOINT_GRAMMARS.map((grammar) => [grammar.label, grammar] as const))(
    "retains both owners when two tests in distinct branches reach the same changed file, including the deeper owner: %s",
    async (_label, grammar) => {
      await assertProperty(
        arbitraryDistinctBranchOwnersScenario(grammar),
        async (scenario) => {
          const { context, error } = await observeReleaseOwnershipContext(scenario);

          expect(error).toBeUndefined();
          expect(
            context?.filter(({ kind }) => kind === RELEASE_CONTEXT_KIND.SPECIFICATION).map(({ path }) => path),
          ).toEqual(scenario.expectedSpecificationPaths);
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );
    },
  );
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
