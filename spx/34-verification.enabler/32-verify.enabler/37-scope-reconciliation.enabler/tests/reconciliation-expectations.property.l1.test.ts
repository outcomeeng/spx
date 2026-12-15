import { describe, expect, it } from "vitest";

import * as fc from "fast-check";

import { reconcileScope } from "@/domains/verify/reconciliation";
import {
  VERIFY_CHANGE_KIND,
  VERIFY_EXPECTATIONS_FIELD,
  VERIFY_EXPECTATIONS_SCHEMA_VERSION,
} from "@/domains/verify/verify";
import { arbitraryDomainLiteral, arbitrarySourceFilePath } from "@testing/generators/literal/literal";
import { RECONCILIATION_TEST_GENERATOR } from "@testing/generators/verify/reconciliation";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";

describe("verify scope reconciliation expectations", () => {
  it("expects every non-excluded recorded inventory entry whatever the bound expectations declare", () => {
    assertProperty(
      RECONCILIATION_TEST_GENERATOR.expectationsScenario(),
      (scenario) => {
        const result = reconcileScope({
          recordedInventory: scenario.recordedInventory,
          expectations: scenario.expectations,
          judgedPaths: [],
          judgedDeletions: [],
          resolvedInventory: scenario.recordedInventory,
        });
        const expected = scenario.recordedInventory
          .filter((entry) => entry.changeKind !== VERIFY_CHANGE_KIND.COPY_SOURCE)
          .map((entry) => entry.path);

        expect(result.unaccounted).toEqual(expect.arrayContaining(expected));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("never lets expectations remove an unaccounted path the bare inventory leaves", () => {
    assertProperty(
      RECONCILIATION_TEST_GENERATOR.expectationsScenario(),
      (scenario) => {
        const judged = { judgedPaths: scenario.judgedPaths, judgedDeletions: scenario.judgedDeletions };
        const bound = reconcileScope({
          recordedInventory: scenario.recordedInventory,
          expectations: scenario.expectations,
          ...judged,
          resolvedInventory: scenario.recordedInventory,
        });
        const bare = reconcileScope({
          recordedInventory: scenario.recordedInventory,
          expectations: undefined,
          ...judged,
          resolvedInventory: scenario.recordedInventory,
        });

        expect(bound.unaccounted).toEqual(expect.arrayContaining([...bare.unaccounted]));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("excludes unchanged copy-source-only entries from expected and drifted unless listed in additionalPaths or paired with a mutating kind", () => {
    assertProperty(
      fc.uniqueArray(arbitrarySourceFilePath(), { minLength: 3, maxLength: 3 }),
      ([copyOnlyPath, mutatingAndCopyPath, additionalCopyPath]) => {
        const result = reconcileScope({
          recordedInventory: [
            { path: copyOnlyPath, changeKind: VERIFY_CHANGE_KIND.COPY_SOURCE },
            { path: mutatingAndCopyPath, changeKind: VERIFY_CHANGE_KIND.COPY_SOURCE },
            { path: mutatingAndCopyPath, changeKind: VERIFY_CHANGE_KIND.MODIFIED },
            { path: additionalCopyPath, changeKind: VERIFY_CHANGE_KIND.COPY_SOURCE },
          ],
          expectations: {
            [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION,
            [VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS]: [additionalCopyPath],
          },
          judgedPaths: [],
          judgedDeletions: [],
          resolvedInventory: [],
        });

        expect(result.unaccounted).not.toContain(copyOnlyPath);
        expect(result.unaccounted).toContain(mutatingAndCopyPath);
        expect(result.unaccounted).toContain(additionalCopyPath);
        expect(result.drifted.map((entry) => entry.path)).not.toContain(copyOnlyPath);
        expect(result.drifted.map((entry) => entry.path)).toContain(mutatingAndCopyPath);
        expect(result.drifted.map((entry) => entry.path)).toContain(additionalCopyPath);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("excludes paths matching verification.exclude by segment boundary unless listed in additionalPaths", () => {
    assertProperty(
      fc.tuple(
        fc.uniqueArray(arbitraryDomainLiteral(), { minLength: 3, maxLength: 3 }),
        fc.uniqueArray(arbitrarySourceFilePath(), { minLength: 2, maxLength: 2 }),
      ),
      ([[dir, sub, file], [includedPath, overriddenPath]]) => {
        const excludedPath = `${dir}/${sub}/${file}.ts`;
        const sharedLeadingTextPath = `${dir}${sub}/${file}.ts`;
        const result = reconcileScope({
          recordedInventory: [
            { path: excludedPath, changeKind: VERIFY_CHANGE_KIND.MODIFIED },
            { path: sharedLeadingTextPath, changeKind: VERIFY_CHANGE_KIND.MODIFIED },
            { path: includedPath, changeKind: VERIFY_CHANGE_KIND.MODIFIED },
            { path: overriddenPath, changeKind: VERIFY_CHANGE_KIND.MODIFIED },
          ],
          expectations: {
            [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION,
            [VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS]: [overriddenPath],
          },
          judgedPaths: [],
          judgedDeletions: [],
          resolvedInventory: [],
          excludedPrefixes: [dir, overriddenPath],
        });

        expect(result.unaccounted).not.toContain(excludedPath);
        expect(result.drifted.map((entry) => entry.path)).not.toContain(excludedPath);
        expect(result.unaccounted).toContain(sharedLeadingTextPath);
        expect(result.unaccounted).toContain(includedPath);
        expect(result.unaccounted).toContain(overriddenPath);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
