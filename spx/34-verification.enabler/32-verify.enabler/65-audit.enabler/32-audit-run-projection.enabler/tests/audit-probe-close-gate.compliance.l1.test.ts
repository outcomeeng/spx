import { posix } from "node:path";

import { describe, expect, it } from "vitest";

import {
  VERIFY_CLI_EXIT_CODE,
  verifyAppendScopeCommand,
  verifyFinishCommand,
  verifyStartCommand,
} from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { coveredNodeIdsOfAuditRun, isDeclarationOrGovernancePath } from "@/domains/verify/probe-close-gate";
import { PROBE_MANIFEST_FIELD, PROBE_TRUSTED_PUBLIC_KEY_ENV } from "@/domains/verify/probe-manifest";
import {
  AUDIT_CLASS,
  AUDIT_COVERAGE_REQUIREMENT,
  AUDIT_COVERAGE_STATUS,
  AUDIT_KIND,
  AUDIT_PROBE_STATUS,
  type AuditProbeStatus,
  type AuditScopeUnit,
  TERMINAL_REQUIREMENT,
  VERIFY_DRIVE_MODE,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { NODE_STATUS_CLAIM_FIELD, NODE_STATUS_EVIDENCE_OUTCOME, type NodeStatusClaimEntry } from "@/lib/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryAuditScopeUnit, auditScopeEvent } from "@testing/generators/verify/audit";
import {
  arbitraryDistinctProbeCompositePinPair,
  generateProbeKeyPair,
  mutateCompositePinField,
} from "@testing/generators/verify/probe";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { type CloseAuditGateEnv, withCloseAuditGateEnv } from "@testing/harnesses/verify/audit-close-gate";
import {
  createVerifyRunContextScenario,
  parseStartReport,
  verifyAppendOptions,
  verifyDeps,
  verifyFinishOptions,
  verifyStartOptions,
  withFileScope,
  withVerificationType,
} from "@testing/harnesses/verify/harness";

function committedProbeClaim(
  env: CloseAuditGateEnv,
  overrides: {
    readonly includeRun?: boolean;
    readonly read?: readonly string[];
  } = {},
): NodeStatusClaimEntry {
  return {
    [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.PASSED,
    [NODE_STATUS_CLAIM_FIELD.COMMIT]: env.headCommit,
    ...(overrides.includeRun === false
      ? {}
      : { [NODE_STATUS_CLAIM_FIELD.RUN]: "2026-04-01_00-00-00-000-000000000001" }),
    [NODE_STATUS_CLAIM_FIELD.READ]: overrides.read ?? [env.specPath, env.probePath, env.subjectPath],
    [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: env.validPin,
  };
}

function nodeIdOf(env: CloseAuditGateEnv): string {
  return posix.relative("spx", posix.dirname(env.specPath));
}

async function expectCloseApprovalRefused(
  env: CloseAuditGateEnv,
  { standing, ...options }:
    & Partial<Parameters<CloseAuditGateEnv["runCloseAuditFinish"]>[0]>
    & { readonly standing?: AuditProbeStatus } = {},
): Promise<void> {
  const result = await env.runCloseAuditFinish({ ...options, terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED });

  if (standing !== undefined) expect(result.finished.output).toContain(`(${standing})`);
  expect(result.finished.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
  expect(result.finished.output).toContain(TERMINAL_REQUIREMENT.AUDIT_REQUIRED_PROBES_VERIFIED);
  expect(result.finished.output).toContain(env.expectedReportedPath);
  expect(result.finished.output).toContain(env.probeSlug);
  expect(result.eventsAfter).toEqual(result.eventsBefore);
}

/** A Node spec that declares one unlinked `Probe:` row for each slug. */
function specDeclaringProbes(slugs: readonly string[]): string {
  return ["# Node", "", "## Probe: behavior", "", ...slugs.map((slug) => `- ${slug}: Exercises the behavior.`), ""]
    .join("\n");
}

/** Finish an audit as approved, with the key configured, over the given specs: the first is its file root. */
async function finishAuditOverSpecs(
  specs: readonly {
    readonly path: string;
    readonly slugs: readonly string[];
    readonly unit?: Partial<AuditScopeUnit>;
  }[],
  { closing }: { readonly closing: boolean },
) {
  const [root] = specs;
  const scenario = withFileScope(
    withVerificationType(createVerifyRunContextScenario(), VERIFY_VERIFICATION_TYPE.AUDIT),
    root.path,
  );
  const files = createInMemoryFileTree();
  const deps = {
    ...verifyDeps(scenario, createInMemoryStateStoreFileSystem()),
    files,
    probeTrustedPublicKey: generateProbeKeyPair().publicKeyPem,
    readPayloadSource: async (source: string) => source,
  };
  const { runToken } = parseStartReport((await verifyStartCommand(verifyStartOptions(scenario), deps)).output);
  const { parentUnitId: _parent, ...drawn } = sampleGeneratedValue(arbitraryAuditScopeUnit());
  for (const { path, slugs, unit } of specs) {
    await files.writeText(posix.join(scenario.productDir, path), specDeclaringProbes(slugs));
    const scopeUnit: AuditScopeUnit = {
      ...drawn,
      ...(closing
        ? { auditClass: AUDIT_CLASS.COORDINATION, auditKind: AUDIT_KIND.CHANGE }
        : { auditClass: AUDIT_CLASS.SPEC, auditKind: AUDIT_KIND.SPEC }),
      unitId: path,
      subject: path,
      coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
      coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED,
      ...(path === root.path ? {} : { parentUnitId: root.path }),
      ...unit,
    };
    const appended = await verifyAppendScopeCommand(
      verifyAppendOptions(scenario, { run: runToken, payload: JSON.stringify(scopeUnit), idempotencyKey: path }),
      deps,
    );
    expect(appended.exitCode, appended.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  }
  return verifyFinishCommand(
    verifyFinishOptions(scenario, { run: runToken, terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED }),
    deps,
  );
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
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await env.writeCommittedProbeClaim({
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN,
      });

      await expectCloseApprovalRefused(env, { standing: AUDIT_PROBE_STATUS.NOT_RUN });
    });
  });

  it("refuses approval before sealing when the sealed driveMode spx Probe run failed", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.SPX,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.FAILED,
      });

      await expectCloseApprovalRefused(env, { standing: AUDIT_PROBE_STATUS.FAILED });
    });
  });

  it("refuses approval before sealing when the Probe is backed only by a driveMode caller run", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.CALLER,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
        includeManifest: false,
      });

      await expectCloseApprovalRefused(env, { standing: AUDIT_PROBE_STATUS.CALLER_ONLY });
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
      await expectCloseApprovalRefused(env, { activeCompositePin: driftedPin, standing: AUDIT_PROBE_STATUS.STALE });

      await env.commitSubjectMutation();
      await expectCloseApprovalRefused(env, { standing: AUDIT_PROBE_STATUS.STALE });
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
      await env.writeCommittedProbeClaim(committedProbeClaim(env));
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.CALLER,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
        includeManifest: false,
      });

      await expectCloseApprovalRefused(env, { activeCompositePin: env.validPin });
    });
  });

  it("refuses committed-claim fallback beside a failed run and beside a run no trusted key signed", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await env.writeCommittedProbeClaim(committedProbeClaim(env));
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.SPX,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.FAILED,
      });

      await expectCloseApprovalRefused(env, {
        activeCompositePin: env.validPin,
        standing: AUDIT_PROBE_STATUS.FAILED,
      });
    });

    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await env.writeCommittedProbeClaim(committedProbeClaim(env));
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.SPX,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
        signingPrivateKeyPem: generateProbeKeyPair().privateKeyPem,
      });

      await expectCloseApprovalRefused(env, {
        activeCompositePin: env.validPin,
        standing: AUDIT_PROBE_STATUS.MISSING,
      });
    });
  });

  it("approves an unchanged sibling Probe backed by a hardened committed spx.status.json claim with run provenance and full read set", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await env.writeCommittedProbeClaim(committedProbeClaim(env));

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
      await env.writeCommittedProbeClaim(committedProbeClaim(env));

      await expectCloseApprovalRefused(env, { activeCompositePin: env.validPin });
    });
  });

  it("refuses committed-claim fallback when run provenance is missing or read omits the spec or probe path", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await env.writeCommittedProbeClaim(committedProbeClaim(env, { includeRun: false }));
      await expectCloseApprovalRefused(env, { activeCompositePin: env.validPin });

      await env.writeCommittedProbeClaim(committedProbeClaim(env, { read: [env.specPath] }));
      await expectCloseApprovalRefused(env, { activeCompositePin: env.validPin });
    });
  });

  it("refuses a committed claim whose verdict is failed, naming it failed", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await env.writeCommittedProbeClaim({
        ...committedProbeClaim(env),
        [NODE_STATUS_CLAIM_FIELD.VERDICT]: NODE_STATUS_EVIDENCE_OUTCOME.FAILED,
      });

      await expectCloseApprovalRefused(env, {
        activeCompositePin: env.validPin,
        standing: AUDIT_PROBE_STATUS.FAILED,
      });
    });
  });

  it("refuses a committed claim without a composite pin, naming it backed by a caller run alone", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      const { [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: _pin, ...unpinned } = committedProbeClaim(env);
      await env.writeCommittedProbeClaim(unpinned);

      await expectCloseApprovalRefused(env, {
        activeCompositePin: env.validPin,
        standing: AUDIT_PROBE_STATUS.CALLER_ONLY,
      });
    });
  });

  it("refuses a committed claim whose composite pin names another commit than the claim", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      const { alternate } = sampleGeneratedValue(arbitraryDistinctProbeCompositePinPair());
      await env.writeCommittedProbeClaim({
        ...committedProbeClaim(env),
        [NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN]: {
          ...env.validPin,
          [PROBE_MANIFEST_FIELD.COMMIT_SHA]: alternate[PROBE_MANIFEST_FIELD.COMMIT_SHA],
        },
      });

      await expectCloseApprovalRefused(env, { standing: AUDIT_PROBE_STATUS.STALE });
    });
  });

  it("refuses a committed claim whose composite pin differs from the active one", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      const { alternate } = sampleGeneratedValue(arbitraryDistinctProbeCompositePinPair());
      await env.writeCommittedProbeClaim(committedProbeClaim(env));

      await expectCloseApprovalRefused(env, {
        activeCompositePin: mutateCompositePinField(
          env.validPin,
          PROBE_MANIFEST_FIELD.SANDBOX_IMAGE_DIGEST,
          alternate,
        ),
        standing: AUDIT_PROBE_STATUS.STALE,
      });
    });
  });

  it("refuses a committed claim whose read list names the probe path without the spec", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await env.writeCommittedProbeClaim(committedProbeClaim(env, { read: [env.probePath, env.subjectPath] }));

      await expectCloseApprovalRefused(env, {
        activeCompositePin: env.validPin,
        standing: AUDIT_PROBE_STATUS.STALE,
      });
    });
  });

  it("refuses a committed claim once a file it read changed in a later commit", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, declarationOnlyChangeset: true }, async (env) => {
      await env.writeCommittedProbeClaim(committedProbeClaim(env));
      await env.commitSubjectMutation();

      await expectCloseApprovalRefused(env, {
        activeCompositePin: env.validPin,
        standing: AUDIT_PROBE_STATUS.STALE,
      });
    });
  });

  it("refuses a driveMode spx Probe run whose manifest an untrusted key signed", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.SPX,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
        signingPrivateKeyPem: generateProbeKeyPair().privateKeyPem,
      });

      await expectCloseApprovalRefused(env, {
        activeCompositePin: env.validPin,
        standing: AUDIT_PROBE_STATUS.MISSING,
      });
    });
  });

  it("refuses a Probe run on an earlier commit when the merged Changeset changed a governed file the run did not judge", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      await env.recordProbeRun({
        driveMode: VERIFY_DRIVE_MODE.SPX,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
      });
      await env.commitUnjudgedGovernedFile();

      await expectCloseApprovalRefused(env, {
        activeCompositePin: env.validPin,
        standing: AUDIT_PROBE_STATUS.STALE,
      });
    });
  });

  it("enforces the gate with the public key the environment names, without an injected key", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      const keySource = {
        probeTrustedPublicKey: null,
        processEnv: { [PROBE_TRUSTED_PUBLIC_KEY_ENV]: env.keyPair.publicKeyPem },
        activeCompositePin: env.validPin,
      };
      await expectCloseApprovalRefused(env, { ...keySource, standing: AUDIT_PROBE_STATUS.MISSING });

      await env.recordProbeRun({ driveMode: VERIFY_DRIVE_MODE.SPX });
      const result = await env.runCloseAuditFinish({
        ...keySource,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      });

      expect(result.finished.exitCode, result.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    });
  });

  it("enforces the gate with the public key the product configuration names, without an injected key", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, publicKeyInConfig: true }, async (env) => {
      const keySource = { probeTrustedPublicKey: null, activeCompositePin: env.validPin };
      await expectCloseApprovalRefused(env, { ...keySource, standing: AUDIT_PROBE_STATUS.MISSING });

      await env.recordProbeRun({ driveMode: VERIFY_DRIVE_MODE.SPX });
      const result = await env.runCloseAuditFinish({
        ...keySource,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      });

      expect(result.finished.exitCode, result.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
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
      expect(coveredNodeIdsOfAuditRun([], [], [env.specPath])).toEqual([nodeIdOf(env)]);
      expect(isDeclarationOrGovernancePath(env.specPath)).toBe(true);
      expect(isDeclarationOrGovernancePath(env.probePath)).toBe(false);
      expect(isDeclarationOrGovernancePath(env.subjectPath)).toBe(false);
    });
  });

  it("derives a covered Node from the subject of a scope unit alone, and from a judged path alone", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      const unit = sampleGeneratedValue(arbitraryAuditScopeUnit());
      const judging = { ...unit, judgedPaths: [env.probePath] };

      expect(coveredNodeIdsOfAuditRun([{ ...unit, subject: env.specPath }], [])).toEqual([nodeIdOf(env)]);
      expect(coveredNodeIdsOfAuditRun([], [auditScopeEvent(judging)])).toEqual([nodeIdOf(env)]);
    });
  });

  it.each([
    ["/15-choice.adr.md", true],
    ["/15-choice.pdr.md", true],
    ["/spx.status.json", true],
    ["/ISSUES.md", false],
  ])("classifies %s in a Node as a declaration or governance path: %s", async (file, governs) => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      expect(isDeclarationOrGovernancePath(`${posix.dirname(env.specPath)}${file}`)).toBe(governs);
    });
  });

  it("skips Probe-existence enforcement and approves when probePublicKey is absent even if required Probes have no CI-signed runs or are unlinked", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true }, async (env) => {
      const result = await env.runCloseAuditFinish({
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        activeCompositePin: env.validPin,
        probeTrustedPublicKey: null,
      });

      expect(result.finished.exitCode, result.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.eventsAfter.length).toBeGreaterThan(result.eventsBefore.length);
    });

    await withCloseAuditGateEnv({ linkedProbe: false }, async (env) => {
      const result = await env.runCloseAuditFinish({
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        probeTrustedPublicKey: null,
      });

      expect(result.finished.exitCode, result.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.eventsAfter.length).toBeGreaterThan(result.eventsBefore.length);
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

  it("names every Probe row of a Node and of every covered Node that lacks its evidence", async () => {
    const first = { path: "spx/21-first.enabler/first.md", slugs: ["first-row", "second-row"] };
    const second = { path: "spx/32-second.enabler/second.md", slugs: ["other-row"] };

    const finished = await finishAuditOverSpecs([first, second], { closing: true });

    expect(finished.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(finished.output).toContain(TERMINAL_REQUIREMENT.AUDIT_REQUIRED_PROBES_VERIFIED);
    for (const { path, slugs } of [first, second]) {
      for (const slug of slugs) expect(finished.output).toContain(`${path}#${slug} (${AUDIT_PROBE_STATUS.MISSING})`);
    }
  });

  it("stays inactive on an audit that is no close audit, over the Node a close audit refuses", async () => {
    const node = { path: "spx/21-first.enabler/first.md", slugs: ["first-row"] };

    const closing = await finishAuditOverSpecs([node], { closing: true });
    const auditing = await finishAuditOverSpecs([node], { closing: false });

    expect(closing.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(auditing.exitCode, auditing.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  });

  it.each([AUDIT_COVERAGE_STATUS.NOT_APPLICABLE, AUDIT_COVERAGE_STATUS.SKIPPED])(
    "refuses scope coverage %s as an exemption of a required Probe",
    async (coverageStatus) => {
      const closing = { path: "spx/21-first.enabler/first.md", slugs: [] };
      const exempted = {
        path: "spx/32-second.enabler/second.md",
        slugs: ["other-row"],
        unit: { coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.OPTIONAL, coverageStatus },
      };

      const finished = await finishAuditOverSpecs([closing, exempted], { closing: true });

      expect(finished.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(finished.output).toContain(`${exempted.path}#other-row (${AUDIT_PROBE_STATUS.MISSING})`);
    },
  );

  it("refuses prose-exempted Probe rows marked barred or deferred", async () => {
    await withCloseAuditGateEnv({ linkedProbe: true, proseExemptedProbe: "barred" }, async (env) => {
      await expectCloseApprovalRefused(env);
    });
    await withCloseAuditGateEnv({ linkedProbe: false, proseExemptedProbe: "deferred" }, async (env) => {
      await expectCloseApprovalRefused(env);
    });
  });
});
