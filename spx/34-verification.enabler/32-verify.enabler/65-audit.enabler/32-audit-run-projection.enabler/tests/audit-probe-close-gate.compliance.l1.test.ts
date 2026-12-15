import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { coveredNodeIdsOfAuditRun, isDeclarationOrGovernancePath } from "@/domains/verify/probe-close-gate";
import { PROBE_MANIFEST_FIELD } from "@/domains/verify/probe-manifest";
import {
  AUDIT_PROBE_STATUS,
  TERMINAL_REQUIREMENT,
  VERIFY_DRIVE_MODE,
  VERIFY_SCOPE_TYPE,
} from "@/domains/verify/verify";
import { NODE_STATUS_CLAIM_FIELD, NODE_STATUS_EVIDENCE_OUTCOME } from "@/lib/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryDistinctProbeCompositePinPair, mutateCompositePinField } from "@testing/generators/verify/probe";
import { type CloseAuditGateEnv, withCloseAuditGateEnv } from "@testing/harnesses/verify/audit-close-gate";

async function expectCloseApprovalRefused(
  env: CloseAuditGateEnv,
  options: { readonly activeCompositePin?: CloseAuditGateEnv["validPin"] } = {},
): Promise<void> {
  const result = await env.runCloseAuditFinish({
    terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
    ...(options.activeCompositePin === undefined ? {} : { activeCompositePin: options.activeCompositePin }),
  });

  expect(result.finished.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
  expect(result.finished.output).toContain(TERMINAL_REQUIREMENT.AUDIT_REQUIRED_PROBES_VERIFIED);
  expect(result.finished.output).toContain(env.expectedReportedPath);
  expect(result.finished.output).toContain(env.probeSlug);
  expect(result.eventsAfter).toEqual(result.eventsBefore);
}

describe("probe-existence-close-gate", () => {
  it("refuses approval before sealing when a covered Node declares an unlinked Probe row, naming the spec path and slug", async () => {
    await withCloseAuditGateEnv({ linkedProbe: false }, async (env) => {
      await expectCloseApprovalRefused(env);
    });
  });

  it("refuses approval before sealing when a linked Probe has no recorded Probe result or claim, naming the Probe path and slug", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await expectCloseApprovalRefused(env);
    });
  });

  it("refuses approval before sealing when a linked Probe is recorded only as not-run in spx.status.json", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await env.writeCommittedProbeClaim({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN,
      });

      await expectCloseApprovalRefused(env);
    });
  });

  it("refuses approval before sealing when the sealed driveMode spx Probe run failed", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.SPX,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.FAILED,
      });

      await expectCloseApprovalRefused(env);
    });
  });

  it("refuses approval before sealing when the Probe is backed only by a driveMode caller run", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.CALLER,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
        includeManifest: false,
      });

      await expectCloseApprovalRefused(env);
    });
  });

  it("refuses approval before sealing when the Probe run is stale due to a later subject commit or compositePin drift", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      const { primary, alternate } = sampleGeneratedValue(
        arbitraryDistinctProbeCompositePinPair({ commitSha: env.headCommit }),
      );
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.SPX,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
        compositePin: primary,
      });

      const driftedPin = mutateCompositePinField(primary, PROBE_MANIFEST_FIELD.SANDBOX_IMAGE_DIGEST, alternate);
      await expectCloseApprovalRefused(env, { activeCompositePin: driftedPin });

      await env.commitSubjectMutation();
      await expectCloseApprovalRefused(env);
    });
  });

  it("approves and seals the close audit once every declared Probe carries a current, passing, CI-signed driveMode spx result", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.SPX,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
      });

      const result = await env.runCloseAuditFinish({
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        activeCompositePin: env.validPin,
      });

      expect(result.finished.exitCode, result.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.eventsAfter.length).toBeGreaterThan(result.eventsBefore.length);
    });
  });

  it("keeps a verified driveMode spx Probe run current across an unrelated commit outside its judged paths", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.SPX,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
      });
      await env.commitUnrelatedFile();

      const result = await env.runCloseAuditFinish({
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        activeCompositePin: env.validPin,
      });

      expect(result.finished.exitCode, result.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.eventsAfter.length).toBeGreaterThan(result.eventsBefore.length);
    });
  });

  it("refuses committed-claim fallback when a local driveMode caller run sits in the journal on an unchanged sibling Probe", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await env.writeCommittedProbeClaim({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
        [NODE_STATUS_CLAIM_FIELD.COMMIT]: env.headCommit,
        [NODE_STATUS_CLAIM_FIELD.RUN]: "2026-04-01_00-00-00-000-000000000001",
        [NODE_STATUS_CLAIM_FIELD.READ]: [env.specPath, env.probePath, env.subjectPath],
        [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: env.validPin,
      });
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.CALLER,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
        includeManifest: false,
      });

      await expectCloseApprovalRefused(env, { activeCompositePin: env.validPin });
    });
  });

  it("approves an unchanged sibling Probe backed by a hardened committed spx.status.json claim with run provenance and full read set", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await env.writeCommittedProbeClaim({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
        [NODE_STATUS_CLAIM_FIELD.COMMIT]: env.headCommit,
        [NODE_STATUS_CLAIM_FIELD.RUN]: "2026-04-01_00-00-00-000-000000000001",
        [NODE_STATUS_CLAIM_FIELD.READ]: [env.specPath, env.probePath, env.subjectPath],
        [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: env.validPin,
      });

      const result = await env.runCloseAuditFinish({
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        activeCompositePin: env.validPin,
      });

      expect(result.finished.exitCode, result.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.eventsAfter.length).toBeGreaterThan(result.eventsBefore.length);
    });
  });

  it("refuses committed-claim fallback when the probe path changed in the merged changeset", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await env.writeCommittedProbeClaim({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
        [NODE_STATUS_CLAIM_FIELD.COMMIT]: env.headCommit,
        [NODE_STATUS_CLAIM_FIELD.RUN]: "2026-04-01_00-00-00-000-000000000001",
        [NODE_STATUS_CLAIM_FIELD.READ]: [env.specPath, env.probePath, env.subjectPath],
        [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: env.validPin,
      });

      await expectCloseApprovalRefused(env, { activeCompositePin: env.validPin });
    });
  });

  it("refuses committed-claim fallback when run provenance is missing or read omits the spec or probe path", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await env.writeCommittedProbeClaim({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
        [NODE_STATUS_CLAIM_FIELD.COMMIT]: env.headCommit,
        [NODE_STATUS_CLAIM_FIELD.READ]: [env.specPath, env.probePath, env.subjectPath],
        [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: env.validPin,
      });
      await expectCloseApprovalRefused(env, { activeCompositePin: env.validPin });

      await env.writeCommittedProbeClaim({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
        [NODE_STATUS_CLAIM_FIELD.COMMIT]: env.headCommit,
        [NODE_STATUS_CLAIM_FIELD.RUN]: "2026-04-01_00-00-00-000-000000000001",
        [NODE_STATUS_CLAIM_FIELD.READ]: [env.specPath],
        [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: env.validPin,
      });
      await expectCloseApprovalRefused(env, { activeCompositePin: env.validPin });
    });
  });

  it("exempts an unlinked Probe row when the merged Changeset modifies solely declaration/governance files", async () => {
    await withCloseAuditGateEnv({ linkedProbe: false, declarationOnlyChangeset: true }, async (env) => {
      const result = await env.runCloseAuditFinish({
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        activeCompositePin: env.validPin,
      });

      expect(result.finished.exitCode, result.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.eventsAfter.length).toBeGreaterThan(result.eventsBefore.length);
    });
  });

  it("still requires a linked Probe row even when the merged Changeset modifies solely declaration/governance files", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await expectCloseApprovalRefused(env);
    });
  });

  it("excludes intervening commits between Base and headCommit^1 on a changeset-scoped close audit", async () => {
    await withCloseAuditGateEnv(
      { linkedProbe: true, interveningUnverifiedNode: true },
      async (env) => {
        await env.recordProbeRun({
          driveMode: VERIFY_DRIVE_MODE.SPX,
          terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
        });

        const result = await env.runCloseAuditFinish({
          terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
          activeCompositePin: env.validPin,
          scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
        });

        expect(result.finished.exitCode, result.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect(result.eventsAfter.length).toBeGreaterThan(result.eventsBefore.length);
      },
    );
  });

  it("refuses approval when headCommit modifies an unlinked Probe spec alongside a non-Node-directory .spec.md file", async () => {
    await withCloseAuditGateEnv(
      { linkedProbe: false, declarationOnlyChangeset: true, nonDeclarationProbeFixturePath: true },
      async (env) => {
        await expectCloseApprovalRefused(env);
      },
    );
  });

  it("refuses approval when headCommit modifies an unlinked Probe spec alongside a skill template .spec.md outside spx/", async () => {
    await withCloseAuditGateEnv(
      { linkedProbe: false, declarationOnlyChangeset: true, outsideSpxSpecLikePath: true },
      async (env) => {
        await expectCloseApprovalRefused(env);
      },
    );
  });

  it("derives covered Nodes from mergedChangesetPaths and classifies declaration/governance paths vs probe paths", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      const covered = coveredNodeIdsOfAuditRun([], [], [env.specPath]);
      expect(covered.length).toBe(1);
      expect(isDeclarationOrGovernancePath(env.specPath)).toBe(true);
      expect(isDeclarationOrGovernancePath(env.probePath)).toBe(false);
      expect(isDeclarationOrGovernancePath(env.subjectPath)).toBe(false);
    });
  });

  it("reports missing-trust-config when probePublicKey is absent and a required Probe applies", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.SPX,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
      });

      const result = await env.runCloseAuditFinish({
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        activeCompositePin: env.validPin,
        probeTrustedPublicKey: null,
      });

      expect(result.finished.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(result.finished.output).toContain(AUDIT_PROBE_STATUS.MISSING_TRUST_CONFIG);
      expect(result.finished.output).toContain(env.expectedReportedPath);
      expect(result.finished.output).toContain(env.probeSlug);
      expect(result.eventsAfter).toEqual(result.eventsBefore);
    });
  });

  it("approves a close audit with no probePublicKey when zero required Probes apply", async () => {
    await withCloseAuditGateEnv({ noProbes: true }, async (env) => {
      const result = await env.runCloseAuditFinish({
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        probeTrustedPublicKey: null,
      });

      expect(result.finished.exitCode, result.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.eventsAfter.length).toBeGreaterThan(result.eventsBefore.length);
    });
  });

  it("refuses prose-exempted Probe rows marked barred or deferred", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, proseExemptedProbe: "barred" }, async (env) => {
      await expectCloseApprovalRefused(env);
    });
    await withCloseAuditGateEnv({ linkedProbe: false, proseExemptedProbe: "deferred" }, async (env) => {
      await expectCloseApprovalRefused(env);
    });
  });
});
