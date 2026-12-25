import { describe, expect, it } from "vitest";

import { RELEASE_CONTEXT_KIND } from "@/domains/release/product-context";
import {
  arbitraryAuditRuleFormScenario,
  arbitraryPartlyOwnedScenario,
  arbitrarySharedRuleScenario,
  arbitrarySharedScanScenario,
  arbitraryTestLinkFormScenario,
  AUDIT_RULE_FORM_CASES,
  NON_CLAIMING_RULE_CASES,
  TEST_LINK_FORM_CASES,
} from "@testing/generators/release/ownership-forms";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import {
  observeReleaseOwnershipContext,
  observeReleaseRelatedTestRequests,
} from "@testing/harnesses/release/product-context";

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

describe("ownership of a changed file through an audit rule", () => {
  it.each(AUDIT_RULE_FORM_CASES.map((formCase) => [formCase.label, formCase] as const))(
    "gives the changed file the governed node, or the product alone, exactly when the endpoint's grammar admits the rule: %s",
    async (_label, formCase) => {
      await assertProperty(
        arbitraryAuditRuleFormScenario(formCase),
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

describe("audit rules that claim no changed file", () => {
  it.each(NON_CLAIMING_RULE_CASES.map((formCase) => [formCase.label, formCase] as const))(
    "leaves the changed file without an owner: %s",
    async (_label, formCase) => {
      await assertProperty(
        arbitraryAuditRuleFormScenario(formCase),
        async (scenario) => {
          const { context, error } = await observeReleaseOwnershipContext(scenario);

          expect(context).toBeUndefined();
          expect(error).toEqual(
            expect.objectContaining({ message: expect.stringContaining(scenario.changedSourcePath) }),
          );
        },
        { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
      );
    },
  );
});

describe("a changed file named by the audit rules of two nodes", () => {
  it("has both nodes as owners", async () => {
    await assertProperty(
      arbitrarySharedRuleScenario(),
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
