import { describe, expect, it } from "vitest";

import { PROBE_MANIFEST_FIELDS } from "@/domains/verify/probe-manifest";
import { VERIFY_DRIVE_MODE } from "@/domains/verify/verify";
import {
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  NODE_STATUS_CURRENCY,
  NODE_STATUS_EVIDENCE_OUTCOME,
} from "@/lib/node-status";
import { SPEC_TREE_NODE_STATE } from "@/lib/spec-tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryDistinctProbeCompositePinPair, mutateCompositePinField } from "@testing/generators/verify/probe";
import { withCompositeProbeRepository } from "@testing/harnesses/node-status/composite-probe";

describe("composite-probe-pin mapping", () => {
  it("spx-signed-current: folds a verified signed driveMode spx probe run to passed with commit, read, actor, run, and eight-digest compositePin", async () => {
    await withCompositeProbeRepository(async (repo) => {
      const recorded = await repo.recordProbeRun({ driveMode: VERIFY_DRIVE_MODE.SPX });

      await repo.projectStatus({ activeCompositePin: recorded.compositePin });

      const claim = repo.readClaim();
      const entry = claim?.[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.PROBE]?.[repo.probeKey];
      expect(entry).toMatchObject({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
        [NODE_STATUS_CLAIM_FIELD.COMMIT]: repo.headCommit,
        [NODE_STATUS_CLAIM_FIELD.RUN]: recorded.runToken,
        [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: recorded.compositePin,
      });
      expect(entry?.[NODE_STATUS_CLAIM_FIELD.ACTOR]).toEqual(recorded.verifier);
      expect(new Set(entry?.[NODE_STATUS_CLAIM_FIELD.READ])).toEqual(
        new Set([repo.specPath, repo.probePath, repo.subjectPath]),
      );
      const report = await repo.readProbeReport(recorded.compositePin);
      expect(report?.currency).toBe(NODE_STATUS_CURRENCY.CURRENT);
      expect(await repo.readDerivedNodeState(recorded.compositePin)).toBe(SPEC_TREE_NODE_STATE.PASSING);
    });
  });

  it.each(PROBE_MANIFEST_FIELDS)(
    "composite-drift (%s): marks committed probe entry not-current and prevents passing when that digest differs",
    async (field) => {
      await withCompositeProbeRepository(async (repo) => {
        const { primary, alternate } = sampleGeneratedValue(
          arbitraryDistinctProbeCompositePinPair({ commitSha: repo.headCommit }),
        );
        const recorded = await repo.recordProbeRun({ driveMode: VERIFY_DRIVE_MODE.SPX, compositePin: primary });
        await repo.projectStatus({ activeCompositePin: recorded.compositePin });

        const driftedTuple = mutateCompositePinField(recorded.compositePin, field, alternate);

        const report = await repo.readProbeReport(driftedTuple);
        expect(report?.currency).toBe(NODE_STATUS_CURRENCY.NOT_CURRENT);
        expect(await repo.readDerivedNodeState(driftedTuple)).not.toBe(SPEC_TREE_NODE_STATE.PASSING);
      });
    },
  );

  it("caller-unsigned: folds a sealed driveMode caller probe run to not-run with no pin", async () => {
    await withCompositeProbeRepository(async (repo) => {
      await repo.recordProbeRun({ driveMode: VERIFY_DRIVE_MODE.CALLER, includeManifest: false });

      await repo.projectStatus();

      const claim = repo.readClaim();
      const entry = claim?.[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.PROBE]?.[repo.probeKey];
      expect(entry).toEqual({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN,
      });
    });
  });

  it("missing-read-paths: folds a driveMode spx probe run without subject read paths to not-run with no pin", async () => {
    await withCompositeProbeRepository(async (repo) => {
      await repo.recordProbeRun({ driveMode: VERIFY_DRIVE_MODE.SPX, judgedPaths: [] });

      await repo.projectStatus();

      const claim = repo.readClaim();
      const entry = claim?.[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.PROBE]?.[repo.probeKey];
      expect(entry).toEqual({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN,
      });
    });
  });
});
