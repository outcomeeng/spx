import { beforeAll, describe, expect, it } from "vitest";

import { SPEC_STATUS_CHECK_MESSAGE } from "@/commands/spec/status";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { NODE_STATUS_CLAIM_DIFFERENCE, NODE_STATUS_EVIDENCE_OUTCOME } from "@/lib/node-status";
import { type BuiltStatusObservation, observeBuiltStatus } from "@testing/harnesses/spec-tree/status-check-process";
import { observeRealRunResolution, type RealRunResolution } from "@testing/harnesses/testing/real-status-run";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("spx spec status through the built executable", () => {
  let observed: BuiltStatusObservation;

  beforeAll(async () => {
    observed = await observeBuiltStatus();
  }, VITEST_TEST_TIMEOUT);

  it("reports from --update the rollup a subsequent status run renders", () => {
    const { nodeId, status, update } = observed;

    expect(update.exitCode, update.stderr).toBe(0);
    expect(status.exitCode, status.stderr).toBe(0);
    expect(update.stdout).toContain(nodeId);
    expect(update.stdout).toBe(status.stdout);
  });

  it("writes nothing from --update --check, failing over claims that differ from the projection and passing over claims that differ only in pin commits", () => {
    const { drifted, nodeId, projectedClaims, repinned } = observed;

    expect(drifted.run.exitCode).not.toBe(0);
    for (
      const reported of [
        SPEC_STATUS_CHECK_MESSAGE.DIFFERENCES,
        nodeId,
        drifted.verdictKey,
        drifted.readKey,
        ...Object.values(NODE_STATUS_CLAIM_DIFFERENCE),
      ]
    ) {
      expect(drifted.run.stderr).toContain(reported);
    }
    expect(drifted.claimsAfter).toEqual(drifted.claimsBefore);

    // Re-pinning must change the committed bytes, or the case would compare identical claims.
    expect(repinned.claimsBefore).not.toEqual(projectedClaims);
    expect(repinned.run.exitCode, repinned.run.stderr).toBe(0);
    expect(repinned.run.stderr).toHaveLength(0);
    expect(repinned.run.stdout).toHaveLength(0);
    expect(repinned.claimsAfter).toEqual(repinned.claimsBefore);
  });
});

describe("a sealed journal of a real test run", () => {
  let resolution: RealRunResolution;

  beforeAll(async () => {
    resolution = await observeRealRunResolution();
  }, VITEST_TEST_TIMEOUT);

  it("resolves both modules as not-run when one fails to load and the other passes", () => {
    const { loadable, run, unloadable } = resolution;

    expect(run.terminalStatus).not.toBe(JOURNAL_RUN_STATE_STATUS.PASSED);
    expect(run.findings).toEqual([]);
    expect(run.scopes).toHaveLength(2);
    expect(unloadable).toBe(NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN);
    expect(loadable).toBe(NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN);
  });
});
