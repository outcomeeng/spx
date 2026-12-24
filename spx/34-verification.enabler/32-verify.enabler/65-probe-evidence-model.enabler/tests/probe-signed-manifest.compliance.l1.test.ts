import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { EVIDENCE_REQUIREMENT } from "@/domains/verify/evidence-rejection";
import { PROBE_MANIFEST_FIELD, PROBE_MANIFEST_FIELDS, sha256DigestOfBytes } from "@/domains/verify/probe-manifest";
import { PROBE_PAYLOAD_FIELD, TERMINAL_REQUIREMENT, VERIFY_DRIVE_MODE } from "@/domains/verify/verify";
import {
  buildSignedManifestScopeUnit,
  generateProbeKeyPair,
  PROBE_TEST_GENERATOR,
  type ProbeRunUnits,
} from "@testing/generators/verify/probe";
import { sampleVerifyTestValue } from "@testing/generators/verify/verify";
import {
  addProbeScope,
  finishProbeRun,
  type ProbeRunEnv,
  probeRunEvents,
  probeRunStatus,
  startProbeRun,
  startSpxProbeRun,
} from "@testing/harnesses/verify/probe";

function drawUnits(): ProbeRunUnits {
  return sampleVerifyTestValue(PROBE_TEST_GENERATOR.runUnits());
}

async function seedStandardProbeUnits(run: ProbeRunEnv, units: ProbeRunUnits): Promise<void> {
  for (const unit of [units.protocolUnit, units.assertionUnit, units.artifactUnit]) {
    const added = await addProbeScope(run, unit);
    expect(added.exitCode, added.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  }
}

/** A manifest field's digest, or each digest of its map, one character short of its form. */
function truncatedDigests(value: string | Readonly<Record<string, string>>): string | Record<string, string> {
  if (!(value instanceof Object)) return value.slice(0, -1);
  return Object.fromEntries(Object.entries(value).map(([name, digest]) => [name, digest.slice(0, -1)]));
}

describe("spx-drive-mode-manifest-required", () => {
  it("refuses driveMode spx finish with passed when no signed manifest unit was recorded, and seals passed once one is verified", async () => {
    const units = drawUnits();
    const run = await startSpxProbeRun(units.protocol, { probeTrustedPublicKey: units.keyPair.publicKeyPem });
    await seedStandardProbeUnits(run, units);
    const beforeRefusal = await probeRunEvents(run);

    const refused = await finishProbeRun(run, JOURNAL_RUN_STATE_STATUS.PASSED);

    expect(refused.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(refused.output).toContain(TERMINAL_REQUIREMENT.PROBE_SPX_MANIFEST_VERIFIED);
    expect(await probeRunEvents(run)).toEqual(beforeRefusal);

    const manifest = {
      ...units.manifest,
      [PROBE_MANIFEST_FIELD.COMMIT_SHA]: run.headCommit ?? units.manifest.commitSha,
    };
    const addedManifest = await addProbeScope(
      run,
      buildSignedManifestScopeUnit(units.protocol, manifest, units.keyPair.privateKeyPem),
    );
    expect(addedManifest.exitCode, addedManifest.output).toBe(VERIFY_CLI_EXIT_CODE.OK);

    const passed = await finishProbeRun(run, JOURNAL_RUN_STATE_STATUS.PASSED);

    expect(passed.exitCode, passed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(await probeRunStatus(run)).toMatchObject({
      sealed: true,
      driveMode: VERIFY_DRIVE_MODE.SPX,
      terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
    });
  });
});

describe("manifest-binding-and-signature", () => {
  it.each(PROBE_MANIFEST_FIELDS)(
    "refuses a manifest unit missing %s before any journal event appends, naming the field path",
    async (field) => {
      const units = drawUnits();
      const run = await startSpxProbeRun(units.protocol, { probeTrustedPublicKey: units.keyPair.publicKeyPem });
      await seedStandardProbeUnits(run, units);
      const manifestRecord = { ...units.manifest } as Record<string, unknown>;
      delete manifestRecord[field];
      const before = await probeRunEvents(run);

      const added = await addProbeScope(run, {
        ...units.manifestUnit,
        [PROBE_PAYLOAD_FIELD.MANIFEST]: manifestRecord,
      });

      expect(added.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(added.output).toContain(`"${PROBE_PAYLOAD_FIELD.MANIFEST}.${field}"`);
      expect(await probeRunEvents(run)).toEqual(before);
    },
  );

  it.each(PROBE_MANIFEST_FIELDS)(
    "refuses a manifest unit signed with the trusted key whose %s is no digest of its form before any journal event appends, naming the field path",
    async (field) => {
      const units = drawUnits();
      const run = await startSpxProbeRun(units.protocol, { probeTrustedPublicKey: units.keyPair.publicKeyPem });
      await seedStandardProbeUnits(run, units);
      const manifest = { ...units.manifest, [field]: truncatedDigests(units.manifest[field]) };
      const before = await probeRunEvents(run);

      const added = await addProbeScope(
        run,
        buildSignedManifestScopeUnit(units.protocol, manifest, units.keyPair.privateKeyPem),
      );

      expect(added.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(added.output).toContain(`"${PROBE_PAYLOAD_FIELD.MANIFEST}.${field}`);
      expect(await probeRunEvents(run)).toEqual(before);
    },
  );

  it("refuses a manifest unit missing signature or failing Ed25519 verification against the configured trusted-runner public key", async () => {
    const units = drawUnits();
    const otherKeys = generateProbeKeyPair();
    const run = await startSpxProbeRun(units.protocol, { probeTrustedPublicKey: units.keyPair.publicKeyPem });
    await seedStandardProbeUnits(run, units);
    const before = await probeRunEvents(run);

    const { [PROBE_PAYLOAD_FIELD.SIGNATURE]: _dropped, ...withoutSignature } = units.manifestUnit;
    const missingSig = await addProbeScope(run, withoutSignature);
    expect(missingSig.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(missingSig.output).toContain(`"${PROBE_PAYLOAD_FIELD.SIGNATURE}"`);

    const wrongKeyUnit = buildSignedManifestScopeUnit(units.protocol, units.manifest, otherKeys.privateKeyPem);
    const badSig = await addProbeScope(run, wrongKeyUnit);
    expect(badSig.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(badSig.output).toContain(EVIDENCE_REQUIREMENT.PROBE_MANIFEST_SIGNATURE_VERIFIED);
    expect(await probeRunEvents(run)).toEqual(before);
  });

  it("refuses a manifest unit when no trusted-runner public key is configured (fails closed)", async () => {
    const units = drawUnits();
    const run = await startSpxProbeRun(units.protocol);
    await seedStandardProbeUnits(run, units);
    const before = await probeRunEvents(run);

    const added = await addProbeScope(run, units.manifestUnit);

    expect(added.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(added.output).toContain(EVIDENCE_REQUIREMENT.PROBE_MANIFEST_SIGNATURE_VERIFIED);
    expect(await probeRunEvents(run)).toEqual(before);
  });

  it("refuses driveMode spx finish with passed when a recorded artifact file digest disagrees with manifest.trajectoryDigests", async () => {
    const units = drawUnits();
    const actualBytes = new TextEncoder().encode(sampleVerifyTestValue(PROBE_TEST_GENERATOR.slug()));
    const actualDigest = sha256DigestOfBytes(actualBytes);
    const wrongDigest = sampleVerifyTestValue(
      PROBE_TEST_GENERATOR.sha256Digest().filter((digest) => digest !== actualDigest),
    );
    const run = await startSpxProbeRun(units.protocol, {
      probeTrustedPublicKey: units.keyPair.publicKeyPem,
      readCheckFile: async () => actualBytes,
    });
    await seedStandardProbeUnits(run, units);
    const manifest = {
      ...units.manifest,
      [PROBE_MANIFEST_FIELD.COMMIT_SHA]: run.headCommit ?? units.manifest.commitSha,
      [PROBE_MANIFEST_FIELD.TRAJECTORY_DIGESTS]: {
        [units.artifactUnit.subject]: wrongDigest,
      },
    };
    const added = await addProbeScope(
      run,
      buildSignedManifestScopeUnit(units.protocol, manifest, units.keyPair.privateKeyPem),
    );
    expect(added.exitCode, added.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const before = await probeRunEvents(run);

    const finished = await finishProbeRun(run, JOURNAL_RUN_STATE_STATUS.PASSED);

    expect(finished.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(finished.output).toContain(TERMINAL_REQUIREMENT.PROBE_MANIFEST_ARTIFACT_DIGEST_MATCHES);
    expect(await probeRunEvents(run)).toEqual(before);
  });
});

describe("caller-drive-mode-iteration-only", () => {
  it("seals a local driveMode caller run without a manifest while recording driveMode caller rather than spx", async () => {
    const units = drawUnits();
    const run = await startProbeRun(units.protocol);
    await seedStandardProbeUnits(run, units);

    const finished = await finishProbeRun(run, JOURNAL_RUN_STATE_STATUS.PASSED);

    expect(finished.exitCode, finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(await probeRunStatus(run)).toMatchObject({
      sealed: true,
      driveMode: VERIFY_DRIVE_MODE.CALLER,
      terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
    });
  });
});
