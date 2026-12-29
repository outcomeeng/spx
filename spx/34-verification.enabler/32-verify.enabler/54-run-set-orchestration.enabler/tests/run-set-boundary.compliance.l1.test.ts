import { describe, expect, it } from "vitest";

import { readRunSetContext } from "@/commands/verify/run-set";
import { foldRunSetRunEvidence, MERGE_PERIOD_BACKEND } from "@/domains/verify/run-set";
import {
  jsonScopeUnitKey,
  reviewPayloadProbeIdentity,
  RUN_SET_TEST_GENERATOR,
  sampleRunSetAuditBoundaryScenario,
  sampleRunSetBoundaryScenario,
  sampleRunSetInvalidPayloadBoundaryScenario,
} from "@testing/generators/verify/run-set";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";

describe("run-set prior-context boundary compliance", () => {
  it("restores the same typed prior-run evidence when rendered comment and terminal-output events are interleaved", () => {
    const scenario = sampleRunSetBoundaryScenario();
    const restored = foldRunSetRunEvidence({
      verificationType: scenario.verificationType,
      selector: scenario.runSelector,
      events: scenario.noisyPriorRun.events,
    });
    expect(restored).toEqual(
      foldRunSetRunEvidence({
        verificationType: scenario.verificationType,
        selector: scenario.runSelector,
        events: scenario.priorRun.events,
      }),
    );
    expect(restored.scopeUnits).toEqual(scenario.expectedScopePayloads);
    expect(restored.findings).toEqual(scenario.expectedFindingPayloads);
    expect(JSON.stringify(restored)).not.toContain(scenario.renderedNoiseMarker);
  });

  it("restores an audit run's root scope, child scope, and finding exactly as recorded", () => {
    const scenario = sampleRunSetAuditBoundaryScenario();
    const restored = foldRunSetRunEvidence({
      verificationType: scenario.verificationType,
      selector: scenario.runSelector,
      events: scenario.events,
    });
    expect(restored.scopeUnits).toEqual(scenario.expectedScopePayloads);
    expect(restored.findings).toEqual(scenario.expectedFindingPayloads);
  });

  it("excludes malformed scope and finding payloads while restoring validated verify evidence", () => {
    const scenario = sampleRunSetInvalidPayloadBoundaryScenario();
    const restored = foldRunSetRunEvidence({
      verificationType: scenario.verificationType,
      selector: scenario.runSelector,
      events: scenario.events,
    });
    expect(restored.scopeUnits).toEqual(scenario.expectedScopePayloads);
    expect(restored.findings).toEqual(scenario.expectedFindingPayloads);
  });

  it("restores the same typed prior-run evidence when raw journal-event envelope fields differ", () => {
    const scenario = sampleRunSetBoundaryScenario();
    expect(
      foldRunSetRunEvidence({
        verificationType: scenario.verificationType,
        selector: scenario.runSelector,
        events: scenario.envelopeVariantPriorRun.events,
      }),
    ).toEqual(
      foldRunSetRunEvidence({
        verificationType: scenario.verificationType,
        selector: scenario.runSelector,
        events: scenario.priorRun.events,
      }),
    );
  });

  it("restores producer prior-run context through injected run evidence without rendered inputs", async () => {
    const scenario = sampleRunSetBoundaryScenario();
    const contextFor = (prior: typeof scenario.priorRun) =>
      readRunSetContext({
        readRuns: () => Promise.resolve([prior, scenario.currentRun]),
        selector: {
          mergePeriod: { backend: MERGE_PERIOD_BACKEND.LOCAL, branch: scenario.priorRun.metadata.branchSlug },
          verificationType: scenario.verificationType,
          scopeType: scenario.runSelector.scopeType,
          runSetScopeKey: scenario.priorRun.metadata.branchSlug,
        },
        runAddress: (run) => ({
          mergePeriod: { backend: MERGE_PERIOD_BACKEND.LOCAL, branch: run.metadata.branchSlug },
          verificationType: run.metadata.type,
          scopeType: scenario.runSelector.scopeType,
          runSetScopeKey: run.metadata.branchSlug,
          scopeIdentity: scenario.scopeIdentityByToken[run.runToken] ?? run.runToken,
        }),
        findingIdentity: reviewPayloadProbeIdentity,
        scopeUnitKey: jsonScopeUnitKey,
      });
    const fromTypedEvidence = await contextFor(scenario.priorRun);
    await expect(contextFor(scenario.noisyPriorRun)).resolves.toEqual(fromTypedEvidence);
    expect(fromTypedEvidence.resolvedFindings).toEqual(scenario.expectedFindingPayloads);
    expect(fromTypedEvidence.coverageGaps).toEqual(scenario.expectedScopePayloads);
    expect(JSON.stringify(fromTypedEvidence)).not.toContain(scenario.renderedNoiseMarker);
  });

  it("excludes a run whose run-set address does not resolve from restored prior context", async () => {
    const scenario = sampleRunSetBoundaryScenario();
    const projection = await readRunSetContext({
      readRuns: () => Promise.resolve([scenario.priorRun, scenario.currentRun]),
      selector: {
        mergePeriod: { backend: MERGE_PERIOD_BACKEND.LOCAL, branch: scenario.priorRun.metadata.branchSlug },
        verificationType: scenario.verificationType,
        scopeType: scenario.runSelector.scopeType,
        runSetScopeKey: scenario.priorRun.metadata.branchSlug,
      },
      runAddress: (run) =>
        run.runToken === scenario.priorRun.runToken ? undefined : {
          mergePeriod: { backend: MERGE_PERIOD_BACKEND.LOCAL, branch: run.metadata.branchSlug },
          verificationType: run.metadata.type,
          scopeType: scenario.runSelector.scopeType,
          runSetScopeKey: run.metadata.branchSlug,
          scopeIdentity: scenario.scopeIdentityByToken[run.runToken] ?? run.runToken,
        },
      findingIdentity: reviewPayloadProbeIdentity,
      scopeUnitKey: jsonScopeUnitKey,
    });
    expect(projection.priorRuns).toEqual([]);
    expect(projection.activeFindings).toEqual([]);
    expect(projection.resolvedFindings).toEqual([]);
    expect(projection.reopenedFindings).toEqual([]);
    expect(projection.coverageGaps).toEqual([]);
    for (const excluded of [...scenario.expectedFindingPayloads, ...scenario.expectedScopePayloads]) {
      expect(JSON.stringify(projection)).not.toContain(JSON.stringify(excluded));
    }
  });

  it("refuses invalid selector or resolved run addresses through readRunSetContext", async () => {
    const boundary = sampleRunSetBoundaryScenario();
    await assertProperty(
      RUN_SET_TEST_GENERATOR.invalidScopeKeyScenario(),
      async (addressScenario) => {
        await expect(
          readRunSetContext({
            readRuns: () => Promise.resolve([boundary.priorRun]),
            selector: addressScenario.invalidSelector,
            runAddress: () => ({
              mergePeriod: addressScenario.validSelector.mergePeriod,
              verificationType: boundary.verificationType,
              scopeType: addressScenario.validSelector.scopeType,
              runSetScopeKey: addressScenario.validSelector.runSetScopeKey,
              scopeIdentity: boundary.scopeIdentityByToken[boundary.priorRun.runToken] ?? boundary.priorRun.runToken,
            }),
            findingIdentity: reviewPayloadProbeIdentity,
            scopeUnitKey: jsonScopeUnitKey,
          }),
        ).rejects.toThrow();

        await expect(
          readRunSetContext({
            readRuns: () => Promise.resolve([boundary.priorRun]),
            selector: addressScenario.validSelector,
            runAddress: () => ({
              mergePeriod: addressScenario.invalidSelector.mergePeriod,
              verificationType: boundary.verificationType,
              scopeType: addressScenario.invalidSelector.scopeType,
              runSetScopeKey: addressScenario.invalidSelector.runSetScopeKey,
              scopeIdentity: boundary.scopeIdentityByToken[boundary.priorRun.runToken] ?? boundary.priorRun.runToken,
            }),
            findingIdentity: reviewPayloadProbeIdentity,
            scopeUnitKey: jsonScopeUnitKey,
          }),
        ).rejects.toThrow();
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });
});
