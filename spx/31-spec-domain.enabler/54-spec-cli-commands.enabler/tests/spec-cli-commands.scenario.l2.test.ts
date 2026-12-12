import { beforeAll, describe, expect, it } from "vitest";

import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { NODE_STATUS_EVIDENCE_OUTCOME } from "@/lib/node-status";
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
