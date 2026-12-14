import { describe, expect, it } from "vitest";

import { PROBE_MANIFEST_FIELDS } from "@/domains/verify/probe-manifest";
import { VERIFY_DRIVE_MODE } from "@/domains/verify/verify";
import {
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  NODE_STATUS_CURRENCY,
  NODE_STATUS_EVIDENCE_OUTCOME,
} from "@/lib/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitraryDistinctProbeCompositePinPair,
  generateProbeKeyPair,
  mutateCompositePinField,
} from "@testing/generators/verify/probe";
import { withCompositeProbeRepository } from "@testing/harnesses/node-status/composite-probe";

describe("spx-signed-probe-only", () => {
  it("never folds a driveMode caller run into a committed passing probe entry, even if it carries a signed manifest", async () => {
    await withCompositeProbeRepository(async (repo) => {
      await repo.recordProbeRun({ driveMode: VERIFY_DRIVE_MODE.CALLER, includeManifest: true });

      await repo.projectStatus();

      const entry = repo.readClaim()?.[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.PROBE]?.[
        repo.probeKey
      ];
      expect(entry).toEqual({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN,
      });
    });
  });

  it("never folds a driveMode spx run whose manifest signature fails verification against the trusted-runner public key", async () => {
    await withCompositeProbeRepository(async (repo) => {
      const untrustedKeyPair = generateProbeKeyPair();
      await repo.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.SPX,
        includeManifest: true,
        signingPrivateKeyPem: untrustedKeyPair.privateKeyPem,
      });

      await repo.projectStatus({ trustedPublicKey: repo.keyPair.publicKeyPem });

      const entry = repo.readClaim()?.[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.PROBE]?.[
        repo.probeKey
      ];
      expect(entry).toEqual({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN,
      });
    });
  });

  it("does not let a newer driveMode caller iteration run shadow a verified driveMode spx run in the journal", async () => {
    await withCompositeProbeRepository(async (repo) => {
      const verified = await repo.recordProbeRun({ driveMode: VERIFY_DRIVE_MODE.SPX });
      await repo.recordProbeRun({ driveMode: VERIFY_DRIVE_MODE.CALLER, includeManifest: false });

      await repo.projectStatus({ activeCompositePin: verified.compositePin });

      const entry = repo.readClaim()?.[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.PROBE]?.[
        repo.probeKey
      ];
      expect(entry).toMatchObject({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
        [NODE_STATUS_CLAIM_FIELD.RUN]: verified.runToken,
        [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: verified.compositePin,
      });
    });
  });

  it("preserves a current committed CI-signed probe entry when only a local driveMode caller run sits in the journal", async () => {
    await withCompositeProbeRepository(async (repo) => {
      const committedEntry = {
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
        [NODE_STATUS_CLAIM_FIELD.COMMIT]: repo.headCommit,
        [NODE_STATUS_CLAIM_FIELD.READ]: [repo.specPath, repo.probePath, repo.subjectPath],
        [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: repo.basePin,
      };
      await repo.writeCommittedProbeEntry(committedEntry);
      await repo.recordProbeRun({ driveMode: VERIFY_DRIVE_MODE.CALLER, includeManifest: false });

      await repo.projectStatus({ activeCompositePin: repo.basePin });

      const entry = repo.readClaim()?.[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.PROBE]?.[
        repo.probeKey
      ];
      expect(entry).toEqual(committedEntry);
    });
  });
});

describe("composite-pin-drift-invalidates", () => {
  it("marks a committed probe entry not-current whenever any of the eight compositePin digests drifts from the active tuple", async () => {
    await withCompositeProbeRepository(async (repo) => {
      const { primary, alternate } = sampleGeneratedValue(
        arbitraryDistinctProbeCompositePinPair({ commitSha: repo.headCommit }),
      );
      const recorded = await repo.recordProbeRun({ driveMode: VERIFY_DRIVE_MODE.SPX, compositePin: primary });
      await repo.projectStatus({ activeCompositePin: recorded.compositePin });

      const baseline = await repo.readProbeReport(recorded.compositePin);
      expect(baseline?.currency).toBe(NODE_STATUS_CURRENCY.CURRENT);

      for (const field of PROBE_MANIFEST_FIELDS) {
        const drifted = mutateCompositePinField(recorded.compositePin, field, alternate);
        const report = await repo.readProbeReport(drifted);
        expect(report?.currency, field).toBe(NODE_STATUS_CURRENCY.NOT_CURRENT);
      }
    });
  });
});
