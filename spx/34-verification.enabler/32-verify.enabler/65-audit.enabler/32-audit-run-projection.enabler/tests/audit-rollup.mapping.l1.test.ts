import { describe, expect, it } from "vitest";

import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  AUDIT_PROBE_STATUS,
  TERMINAL_METADATA_VALIDATION_ERROR,
  TERMINAL_REQUIREMENT,
  validateAuditTerminal,
  VERIFY_SCOPE_TYPE,
} from "@/domains/verify/verify";
import {
  arbitraryAuditChangesetProjectionScenario,
  arbitraryChangesetCoherenceScenario,
  AUDIT_FILE_SCOPE_GENERATORS,
} from "@testing/generators/verify/audit";
import { PROBE_TEST_GENERATOR } from "@testing/generators/verify/probe";
import { sampleVerifyTestValue } from "@testing/generators/verify/verify";

describe.each(Object.entries(AUDIT_FILE_SCOPE_GENERATORS))("audit terminal rollup: %s", (_kind, scenarioArbitrary) => {
  it("maps clean changeset coverage to approved", () => {
    expect(validateAuditTerminal({
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      events: [
        sampleVerifyTestValue(arbitraryAuditChangesetProjectionScenario()).rootEvent,
        sampleVerifyTestValue(arbitraryAuditChangesetProjectionScenario()).specEvent,
        sampleVerifyTestValue(arbitraryAuditChangesetProjectionScenario()).implementationEvent,
      ],
      selector: {
        scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
        scopeIdentity: sampleVerifyTestValue(arbitraryAuditChangesetProjectionScenario()).scopeIdentity,
      },
    })).toStrictEqual({ ok: true, value: undefined });
  });

  it("maps fully audited rooted coverage to approved", () => {
    expect(validateAuditTerminal({
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      events: [
        sampleVerifyTestValue(scenarioArbitrary()).rootEvent,
        sampleVerifyTestValue(scenarioArbitrary()).childEvent,
      ],
      selector: {
        scopeType: VERIFY_SCOPE_TYPE.FILE,
        scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
      },
    })).toStrictEqual({ ok: true, value: undefined });
  });

  it("maps required not-applicable coverage to approved", () => {
    expect(validateAuditTerminal({
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      events: [
        sampleVerifyTestValue(scenarioArbitrary()).rootEvent,
        sampleVerifyTestValue(scenarioArbitrary()).requiredNotApplicableEvent,
      ],
      selector: {
        scopeType: VERIFY_SCOPE_TYPE.FILE,
        scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
      },
    })).toStrictEqual({ ok: true, value: undefined });
  });

  it("maps optional uncovered coverage to approved", () => {
    expect(validateAuditTerminal({
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      events: [
        sampleVerifyTestValue(scenarioArbitrary()).rootEvent,
        sampleVerifyTestValue(scenarioArbitrary()).optionalUncoveredEvent,
      ],
      selector: {
        scopeType: VERIFY_SCOPE_TYPE.FILE,
        scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
      },
    })).toStrictEqual({ ok: true, value: undefined });
  });

  it("maps zero valid scope units to rejected", () => {
    expect(validateAuditTerminal({
      terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
      events: [],
      selector: {
        scopeType: VERIFY_SCOPE_TYPE.FILE,
        scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
      },
    })).toStrictEqual({ ok: true, value: undefined });
  });

  it("maps optional and parented sole roots to rejected", () => {
    expect(validateAuditTerminal({
      terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
      events: [sampleVerifyTestValue(scenarioArbitrary()).optionalRootEvent],
      selector: {
        scopeType: VERIFY_SCOPE_TYPE.FILE,
        scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
      },
    })).toStrictEqual({ ok: true, value: undefined });
    expect(validateAuditTerminal({
      terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
      events: [sampleVerifyTestValue(scenarioArbitrary()).parentedRootEvent],
      selector: {
        scopeType: VERIFY_SCOPE_TYPE.FILE,
        scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
      },
    })).toStrictEqual({ ok: true, value: undefined });
  });

  it("maps every required uncovered status to rejected", () => {
    expect(
      sampleVerifyTestValue(scenarioArbitrary()).requiredUncoveredEvents.map((event) =>
        validateAuditTerminal({
          terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
          events: [sampleVerifyTestValue(scenarioArbitrary()).rootEvent, event],
          selector: {
            scopeType: VERIFY_SCOPE_TYPE.FILE,
            scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
          },
        })
      ),
    ).toStrictEqual(
      sampleVerifyTestValue(scenarioArbitrary()).requiredUncoveredEvents.map(() => ({
        ok: true,
        value: undefined,
      })),
    );
  });

  it("maps a required coverage gap to rejected", () => {
    expect(validateAuditTerminal({
      terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
      events: [
        sampleVerifyTestValue(scenarioArbitrary()).rootEvent,
        sampleVerifyTestValue(scenarioArbitrary()).requiredCoverageGapEvent,
      ],
      selector: {
        scopeType: VERIFY_SCOPE_TYPE.FILE,
        scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
      },
    })).toStrictEqual({ ok: true, value: undefined });
  });

  it("maps every defect finding severity to rejected", () => {
    expect(
      sampleVerifyTestValue(scenarioArbitrary()).defectFindingEvents.map((event) =>
        validateAuditTerminal({
          terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
          events: [sampleVerifyTestValue(scenarioArbitrary()).rootEvent, event],
          selector: {
            scopeType: VERIFY_SCOPE_TYPE.FILE,
            scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
          },
        })
      ),
    ).toStrictEqual(
      sampleVerifyTestValue(scenarioArbitrary()).defectFindingEvents.map(() => ({
        ok: true,
        value: undefined,
      })),
    );
  });

  it("maps every filed or stale finding severity to no terminal status, so clean coverage still approves", () => {
    expect(
      sampleVerifyTestValue(scenarioArbitrary()).filedOrStaleFindingEvents.map((event) =>
        validateAuditTerminal({
          terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
          events: [sampleVerifyTestValue(scenarioArbitrary()).rootEvent, event],
          selector: {
            scopeType: VERIFY_SCOPE_TYPE.FILE,
            scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
          },
        })
      ),
    ).toStrictEqual(
      sampleVerifyTestValue(scenarioArbitrary()).filedOrStaleFindingEvents.map(() => ({
        ok: true,
        value: undefined,
      })),
    );
    expect(
      sampleVerifyTestValue(scenarioArbitrary()).filedOrStaleFindingEvents.map((event) =>
        validateAuditTerminal({
          terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
          events: [sampleVerifyTestValue(scenarioArbitrary()).rootEvent, event],
          selector: {
            scopeType: VERIFY_SCOPE_TYPE.FILE,
            scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
          },
        })
      ),
    ).toStrictEqual(
      sampleVerifyTestValue(scenarioArbitrary()).filedOrStaleFindingEvents.map(() => ({
        ok: false,
        error: TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
        reason: expect.stringContaining(TERMINAL_REQUIREMENT.STATUS_MATCHES_EVIDENCE),
      })),
    );
  });

  it("maps a filed or stale finding beside a required coverage gap to rejected by the coverage alone", () => {
    expect(
      sampleVerifyTestValue(scenarioArbitrary()).filedOrStaleFindingEvents.map((event) =>
        validateAuditTerminal({
          terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
          events: [
            sampleVerifyTestValue(scenarioArbitrary()).rootEvent,
            sampleVerifyTestValue(scenarioArbitrary()).requiredCoverageGapEvent,
            { ...event, seq: event.seq + 1 },
          ],
          selector: {
            scopeType: VERIFY_SCOPE_TYPE.FILE,
            scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
          },
        })
      ),
    ).toStrictEqual(
      sampleVerifyTestValue(scenarioArbitrary()).filedOrStaleFindingEvents.map(() => ({
        ok: true,
        value: undefined,
      })),
    );
  });

  it("maps more than one recorded review unit to rejected", () => {
    expect(validateAuditTerminal({
      terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
      events: [
        sampleVerifyTestValue(arbitraryChangesetCoherenceScenario()).rootEvent,
        ...sampleVerifyTestValue(arbitraryChangesetCoherenceScenario()).reviewUnitEvents,
      ],
      selector: {
        scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
        scopeIdentity: sampleVerifyTestValue(arbitraryChangesetCoherenceScenario()).scopeIdentity,
      },
    })).toStrictEqual({ ok: true, value: undefined });
  });

  it("maps a mismatched file root to rejected", () => {
    expect(validateAuditTerminal({
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      events: [sampleVerifyTestValue(scenarioArbitrary()).mismatchedRootEvent],
      selector: {
        scopeType: VERIFY_SCOPE_TYPE.FILE,
        scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
      },
    })).toStrictEqual({
      ok: false,
      error: TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
      reason: expect.stringContaining(TERMINAL_REQUIREMENT.STATUS_MATCHES_EVIDENCE),
    });
    expect(validateAuditTerminal({
      terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
      events: [sampleVerifyTestValue(scenarioArbitrary()).mismatchedRootEvent],
      selector: {
        scopeType: VERIFY_SCOPE_TYPE.FILE,
        scopeIdentity: sampleVerifyTestValue(scenarioArbitrary()).scopeIdentity,
      },
    })).toStrictEqual({ ok: true, value: undefined });
  });

  it("maps missing-required-probe on a close-audit run to rejected and approves when required probes are verified", () => {
    const scenario = sampleVerifyTestValue(scenarioArbitrary());
    const probePath = sampleVerifyTestValue(PROBE_TEST_GENERATOR.protocolPath());
    const probeSlug = sampleVerifyTestValue(PROBE_TEST_GENERATOR.slug());
    const unverifiedStatuses = [
      AUDIT_PROBE_STATUS.MISSING,
      AUDIT_PROBE_STATUS.NOT_RUN,
      AUDIT_PROBE_STATUS.FAILED,
      AUDIT_PROBE_STATUS.STALE,
      AUDIT_PROBE_STATUS.CALLER_ONLY,
    ] as const;

    for (const status of unverifiedStatuses) {
      const requiredProbes = [{ path: probePath, slug: probeSlug, status }];
      expect(
        validateAuditTerminal({
          terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
          events: [scenario.rootEvent],
          selector: { scopeType: VERIFY_SCOPE_TYPE.FILE, scopeIdentity: scenario.scopeIdentity },
          requiredProbes,
        }),
        status,
      ).toStrictEqual({
        ok: false,
        error: TERMINAL_METADATA_VALIDATION_ERROR.STATUS_CONFLICT,
        reason: expect.stringContaining(`${probePath}#${probeSlug}`),
      });
      expect(
        validateAuditTerminal({
          terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
          events: [scenario.rootEvent],
          selector: { scopeType: VERIFY_SCOPE_TYPE.FILE, scopeIdentity: scenario.scopeIdentity },
          requiredProbes,
        }),
        status,
      ).toStrictEqual({ ok: true, value: undefined });
    }

    expect(
      validateAuditTerminal({
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        events: [scenario.rootEvent],
        selector: { scopeType: VERIFY_SCOPE_TYPE.FILE, scopeIdentity: scenario.scopeIdentity },
        requiredProbes: [],
      }),
    ).toStrictEqual({ ok: true, value: undefined });

    expect(
      validateAuditTerminal({
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        events: [scenario.rootEvent],
        selector: { scopeType: VERIFY_SCOPE_TYPE.FILE, scopeIdentity: scenario.scopeIdentity },
        requiredProbes: [{ path: probePath, slug: probeSlug, status: AUDIT_PROBE_STATUS.VERIFIED }],
      }),
    ).toStrictEqual({ ok: true, value: undefined });
  });
});
