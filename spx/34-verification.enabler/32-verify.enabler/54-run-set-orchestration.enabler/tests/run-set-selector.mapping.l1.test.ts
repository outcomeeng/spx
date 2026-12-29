import { describe, expect, it } from "vitest";

import { mergePeriodKey, projectRunSet, selectRunSet } from "@/domains/verify/run-set";
import {
  probeFindingIdentity,
  probeScopeUnitKey,
  RUN_SET_TEST_GENERATOR,
  runSetSelectorMappingCases,
} from "@testing/generators/verify/run-set";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";

describe("run-set selector mapping", () => {
  it.each(runSetSelectorMappingCases())(
    "maps the $backend merge period, verification type, scope type, and run-set scope key to prior runs and current scope",
    (mapping) => {
      const selection = selectRunSet(mapping.runs, mapping.selector);
      expect(selection.priorRuns.map((run) => run.runToken)).toEqual(mapping.expectedPriorTokens);
      expect(selection.currentRun?.runToken).toBe(mapping.expectedCurrentToken);
      expect(selection.currentScope.map((unit) => unit.unitKey)).toEqual(mapping.expectedCurrentScopeKeys);
    },
  );

  it.each(runSetSelectorMappingCases())(
    "preserves each $backend member run's own scope identity as run evidence",
    (mapping) => {
      const selection = selectRunSet(mapping.runs, mapping.selector);
      const selected = [...selection.priorRuns, ...(selection.currentRun === undefined ? [] : [selection.currentRun])];
      expect(selected.length).toBeGreaterThan(1);
      for (const run of selected) {
        expect(run.scopeIdentity).toBe(mapping.expectedScopeIdentityByToken[run.runToken]);
      }
      expect(new Set(selected.map((run) => run.scopeIdentity)).size).toBe(selected.length);
    },
  );
});

describe("run-set address validation", () => {
  it("refuses an empty branch on a local merge period in the selector or any run", () => {
    assertProperty(
      RUN_SET_TEST_GENERATOR.invalidBranchScenario(),
      (scenario) => {
        expect(() => mergePeriodKey(scenario.invalidSelector.mergePeriod)).toThrow();
        expect(() => selectRunSet(scenario.validRuns, scenario.invalidSelector)).toThrow();
        expect(() => selectRunSet(scenario.runsWithInvalidRun, scenario.validSelector)).toThrow();
        expect(() =>
          projectRunSet({
            runs: scenario.runsWithInvalidRun,
            selector: scenario.validSelector,
            findingIdentity: probeFindingIdentity,
            scopeUnitKey: probeScopeUnitKey,
          })
        ).toThrow();
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });

  it("refuses an empty provider on a pull-request merge period in the selector or any run", () => {
    assertProperty(
      RUN_SET_TEST_GENERATOR.invalidProviderScenario(),
      (scenario) => {
        expect(() => mergePeriodKey(scenario.invalidSelector.mergePeriod)).toThrow();
        expect(() => selectRunSet(scenario.validRuns, scenario.invalidSelector)).toThrow();
        expect(() => selectRunSet(scenario.runsWithInvalidRun, scenario.validSelector)).toThrow();
        expect(() =>
          projectRunSet({
            runs: scenario.runsWithInvalidRun,
            selector: scenario.validSelector,
            findingIdentity: probeFindingIdentity,
            scopeUnitKey: probeScopeUnitKey,
          })
        ).toThrow();
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });

  it("refuses an empty repository on a pull-request merge period in the selector or any run", () => {
    assertProperty(
      RUN_SET_TEST_GENERATOR.invalidRepositoryScenario(),
      (scenario) => {
        expect(() => mergePeriodKey(scenario.invalidSelector.mergePeriod)).toThrow();
        expect(() => selectRunSet(scenario.validRuns, scenario.invalidSelector)).toThrow();
        expect(() => selectRunSet(scenario.runsWithInvalidRun, scenario.validSelector)).toThrow();
        expect(() =>
          projectRunSet({
            runs: scenario.runsWithInvalidRun,
            selector: scenario.validSelector,
            findingIdentity: probeFindingIdentity,
            scopeUnitKey: probeScopeUnitKey,
          })
        ).toThrow();
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });

  it("refuses a pull-request number that is not a positive whole number in the selector or any run", () => {
    assertProperty(
      RUN_SET_TEST_GENERATOR.invalidPullRequestNumberScenario(),
      (scenario) => {
        expect(() => mergePeriodKey(scenario.invalidSelector.mergePeriod)).toThrow();
        expect(() => selectRunSet(scenario.validRuns, scenario.invalidSelector)).toThrow();
        expect(() => selectRunSet(scenario.runsWithInvalidRun, scenario.validSelector)).toThrow();
        expect(() =>
          projectRunSet({
            runs: scenario.runsWithInvalidRun,
            selector: scenario.validSelector,
            findingIdentity: probeFindingIdentity,
            scopeUnitKey: probeScopeUnitKey,
          })
        ).toThrow();
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });

  it("refuses an empty run-set scope key in the selector or any run", () => {
    assertProperty(
      RUN_SET_TEST_GENERATOR.invalidScopeKeyScenario(),
      (scenario) => {
        expect(() => selectRunSet(scenario.validRuns, scenario.invalidSelector)).toThrow();
        expect(() => selectRunSet(scenario.runsWithInvalidRun, scenario.validSelector)).toThrow();
        expect(() =>
          projectRunSet({
            runs: scenario.runsWithInvalidRun,
            selector: scenario.validSelector,
            findingIdentity: probeFindingIdentity,
            scopeUnitKey: probeScopeUnitKey,
          })
        ).toThrow();
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });

  it("accepts every address whose required text fields are non-empty and whose pull-request number is a positive whole number", () => {
    assertProperty(
      RUN_SET_TEST_GENERATOR.validAddressScenario(),
      (scenario) => {
        const selection = selectRunSet(scenario.runs, scenario.selector);
        expect(selection.currentRun?.runToken).toBe(scenario.runs[0]?.runToken);
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });
});
