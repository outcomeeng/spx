import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { PROBE_MANIFEST_FIELD } from "@/domains/verify/probe-manifest";
import { TERMINAL_REQUIREMENT, VERIFY_DRIVE_MODE, type VerifyDriveMode } from "@/domains/verify/verify";
import { buildSignedManifestScopeUnit, PROBE_TEST_GENERATOR } from "@testing/generators/verify/probe";
import { sampleVerifyTestValue } from "@testing/generators/verify/verify";
import {
  addProbeFinding,
  addProbeScope,
  finishProbeRun,
  probeRunEvents,
  probeRunStatus,
  startProbeRun,
  startSpxProbeRun,
} from "@testing/harnesses/verify/probe";

/**
 * The Mapping's rows in each drive mode whose manifest standing they hold for without a manifest:
 * `passed-clean` in caller mode alone, and every other row, whose standing is any, in both.
 */
function rowsWithoutManifest() {
  return PROBE_TEST_GENERATOR.terminalCases().flatMap((row) => {
    const isPassedClean = row.terminalStatus === JOURNAL_RUN_STATE_STATUS.PASSED && !row.withFinding;
    const driveModes = isPassedClean ? [VERIFY_DRIVE_MODE.CALLER] : Object.values(VERIFY_DRIVE_MODE);
    return driveModes.map((driveMode) => ({ ...row, driveMode }));
  });
}

/** A probe run carrying its protocol, an assertion and an artifact, and a finding when asked. */
async function runWithEvidence(withFinding: boolean, driveMode: VerifyDriveMode) {
  const units = sampleVerifyTestValue(PROBE_TEST_GENERATOR.runUnits());
  const run = await startProbeRun(units.protocol, { driveMode });
  for (const unit of [units.protocolUnit, units.assertionUnit, units.artifactUnit]) {
    const added = await addProbeScope(run, unit);
    expect(added.exitCode, added.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  }
  if (withFinding) {
    const finding = await addProbeFinding(run, sampleVerifyTestValue(PROBE_TEST_GENERATOR.findingFor(units)));
    expect(finding.exitCode, finding.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  }
  return run;
}

describe("probe terminal mapping", () => {
  it.each(rowsWithoutManifest().filter((row) => row.named === undefined))(
    "$case (driveMode: $driveMode): finish seals $terminalStatus",
    async ({ terminalStatus, withFinding, driveMode }) => {
      const run = await runWithEvidence(withFinding, driveMode);

      const finished = await finishProbeRun(run, terminalStatus);

      expect(finished.exitCode, finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(await probeRunStatus(run)).toMatchObject({ sealed: true, terminalStatus });
    },
  );

  it.each(rowsWithoutManifest().filter((row) => row.named !== undefined))(
    "$case (driveMode: $driveMode): finish refuses $terminalStatus (finding recorded: $withFinding), naming $named, and records nothing",
    async ({ terminalStatus, withFinding, driveMode, named }) => {
      const run = await runWithEvidence(withFinding, driveMode);
      const before = await probeRunEvents(run);

      const finished = await finishProbeRun(run, terminalStatus);

      expect(finished.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(finished.output).toContain(`: ${(named ?? []).join(", ")}`);
      expect(await probeRunEvents(run)).toEqual(before);
    },
  );

  it("passed-clean (driveMode: spx): finish seals passed when a verified signed manifest matching HEAD is recorded", async () => {
    const units = sampleVerifyTestValue(PROBE_TEST_GENERATOR.runUnits());
    const run = await startSpxProbeRun(units.protocol, { probeTrustedPublicKey: units.keyPair.publicKeyPem });
    const manifest = {
      ...units.manifest,
      [PROBE_MANIFEST_FIELD.COMMIT_SHA]: run.headCommit ?? units.manifest.commitSha,
    };
    const manifestUnit = buildSignedManifestScopeUnit(units.protocol, manifest, units.keyPair.privateKeyPem);
    for (const unit of [units.protocolUnit, units.assertionUnit, units.artifactUnit, manifestUnit]) {
      const added = await addProbeScope(run, unit);
      expect(added.exitCode, added.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    }

    const finished = await finishProbeRun(run, JOURNAL_RUN_STATE_STATUS.PASSED);

    expect(finished.exitCode, finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(await probeRunStatus(run)).toMatchObject({ sealed: true, terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED });
  });

  it("spx-missing-manifest: finish refuses passed on driveMode spx without a verified signed manifest and records nothing", async () => {
    const units = sampleVerifyTestValue(PROBE_TEST_GENERATOR.runUnits());
    const run = await startSpxProbeRun(units.protocol, { probeTrustedPublicKey: units.keyPair.publicKeyPem });
    for (const unit of [units.protocolUnit, units.assertionUnit, units.artifactUnit]) {
      const added = await addProbeScope(run, unit);
      expect(added.exitCode, added.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    }
    const before = await probeRunEvents(run);

    const finished = await finishProbeRun(run, JOURNAL_RUN_STATE_STATUS.PASSED);

    expect(finished.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(finished.output).toContain(TERMINAL_REQUIREMENT.PROBE_SPX_MANIFEST_VERIFIED);
    expect(await probeRunEvents(run)).toEqual(before);
  });

  it("spx-commit-mismatch: finish refuses passed on driveMode spx when manifest.commitSha differs from HEAD and records nothing", async () => {
    const units = sampleVerifyTestValue(PROBE_TEST_GENERATOR.runUnits());
    const run = await startSpxProbeRun(units.protocol, { probeTrustedPublicKey: units.keyPair.publicKeyPem });
    const otherCommit = sampleVerifyTestValue(
      PROBE_TEST_GENERATOR.commitSha().filter((sha) => sha !== run.headCommit),
    );
    const mismatchedManifest = { ...units.manifest, [PROBE_MANIFEST_FIELD.COMMIT_SHA]: otherCommit };
    const manifestUnit = buildSignedManifestScopeUnit(units.protocol, mismatchedManifest, units.keyPair.privateKeyPem);
    for (const unit of [units.protocolUnit, units.assertionUnit, units.artifactUnit, manifestUnit]) {
      const added = await addProbeScope(run, unit);
      expect(added.exitCode, added.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    }
    const before = await probeRunEvents(run);

    const finished = await finishProbeRun(run, JOURNAL_RUN_STATE_STATUS.PASSED);

    expect(finished.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(finished.output).toContain(TERMINAL_REQUIREMENT.PROBE_MANIFEST_COMMIT_MATCHES_HEAD);
    expect(await probeRunEvents(run)).toEqual(before);
  });
});
