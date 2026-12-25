/**
 * Harness that sets up an in-memory git repository holding a 4.0 Node whose spec declares a
 * `Probe:` assertion row, records optional sealed Probe runs or committed status claims, and
 * drives a close-audit run through `verifyStartCommand`, `verifyAppendScopeCommand`, and
 * `verifyFinishCommand`.
 *
 * @module testing/harnesses/verify/audit-close-gate
 */
import { join, posix } from "node:path";

import { readJournalEvents } from "@/commands/journal/runtime";
import {
  verifyAppendScopeCommand,
  type VerifyCliDeps,
  verifyFinishCommand,
  verifyStartCommand,
  type VerifyStartReport,
} from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS, type JournalRunStateStatus } from "@/domains/journal/run-state";
import { PROBE_MANIFEST_FIELD, type ProbeCompositePin } from "@/domains/verify/probe-manifest";
import {
  AUDIT_CLASS,
  AUDIT_COVERAGE_REQUIREMENT,
  AUDIT_COVERAGE_STATUS,
  AUDIT_KIND,
  VERIFY_DRIVE_MODE,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
  type VerifyDriveMode,
  type VerifyScopeType,
} from "@/domains/verify/verify";
import { JOURNAL_SEQ_BASE, type JournalEvent } from "@/lib/agent-run-journal";
import {
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  NODE_STATUS_MALLEABILITY,
  type NodeStatusClaim,
  type NodeStatusClaimEntry,
  serializeNodeStatusClaim,
} from "@/lib/node-status";
import { SPEC_TREE_NODE_STATE } from "@/lib/spec-tree";
import { resolveVerificationBranchSlug } from "@/lib/state-store";
import { NODE_STATUS_TEST_GENERATOR } from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryAuditScopeUnit } from "@testing/generators/verify/audit";
import {
  arbitraryProbeCompositePin,
  generateProbeKeyPair,
  PROBE_TEST_GENERATOR,
  type ProbeSigningKeyPair,
} from "@testing/generators/verify/probe";
import { sampleVerifyTestValue } from "@testing/generators/verify/verify";
import { recordSealedProbeJournal } from "@testing/harnesses/node-status/composite-probe";
import { currentMethodologyConfig, withPinnedNodeRepository } from "@testing/harnesses/node-status/node-status";
import { UNWATCHED_SINK } from "@testing/harnesses/node-status/sealed-audit-journal";

const CLOSE_RUN_TIME = new Date(Date.UTC(2026, 3, 1));

export interface CloseGateCommandResult {
  readonly exitCode: number;
  readonly output: string;
}

export interface CloseGateProbeRunOptions {
  readonly driveMode: VerifyDriveMode;
  readonly terminalStatus?: JournalRunStateStatus;
  readonly headCommit?: string;
  readonly compositePin?: ProbeCompositePin;
  readonly signingPrivateKeyPem?: string;
  readonly includeManifest?: boolean;
}

export interface CloseAuditGateEnv {
  readonly specPath: string;
  readonly probeSlug: string;
  readonly probePath: string;
  readonly expectedReportedPath: string;
  readonly subjectPath: string;
  readonly headCommit: string;
  readonly keyPair: ProbeSigningKeyPair;
  readonly validPin: ProbeCompositePin;
  recordProbeRun(options: CloseGateProbeRunOptions): Promise<void>;
  writeCommittedProbeClaim(entry: NodeStatusClaimEntry): Promise<void>;
  commitSubjectMutation(): Promise<string>;
  commitUnrelatedFile(): Promise<string>;
  /** Commit the Probe's artifact, a governed file of the Node that no recorded Probe run judged. */
  commitUnjudgedGovernedFile(): Promise<string>;
  runCloseAuditFinish(options: {
    readonly terminalStatus: JournalRunStateStatus;
    readonly activeCompositePin?: ProbeCompositePin;
    readonly scopeType?: VerifyScopeType;
    /** The injected key: the harness's own when omitted, none when `null`. */
    readonly probeTrustedPublicKey?: string | null;
    /** The environment `finish` reads; empty when omitted. */
    readonly processEnv?: NodeJS.ProcessEnv;
  }): Promise<{
    readonly finished: CloseGateCommandResult;
    readonly eventsBefore: readonly JournalEvent[];
    readonly eventsAfter: readonly JournalEvent[];
  }>;
}

export interface WithCloseAuditGateOptions {
  readonly linkedProbe?: boolean;
  readonly noProbes?: boolean;
  readonly proseExemptedProbe?: string;
  readonly declarationOnlyChangeset?: boolean;
  readonly interveningUnverifiedNode?: boolean;
  readonly nonDeclarationProbeFixturePath?: boolean;
  readonly outsideSpxSpecLikePath?: boolean;
  /** Whether the product configuration names the harness's public key as `verification.probePublicKey`. */
  readonly publicKeyInConfig?: boolean;
}

/** Run `callback` against an in-memory git repository whose Node spec declares one `Probe:` row. */
export function withCloseAuditGateEnv(
  options: WithCloseAuditGateOptions,
  callback: (env: CloseAuditGateEnv) => Promise<void>,
): Promise<void> {
  const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
  const keyPair = generateProbeKeyPair();
  const probeSlug = sampleVerifyTestValue(PROBE_TEST_GENERATOR.slug());
  const artifactName = sampleVerifyTestValue(PROBE_TEST_GENERATOR.artifactName());
  const linked = options.linkedProbe ?? true;

  const config = {
    ...currentMethodologyConfig(),
    ...(options.publicKeyInConfig ? { verification: { probePublicKey: keyPair.publicKeyPem } } : {}),
  };

  return withPinnedNodeRepository(fixture, config, async (repository) => {
    const { env, git, stateFiles } = repository;
    const { productDir } = env;
    const probeRel = `probes/${probeSlug}/probe.md`;
    const probePath = `${repository.nodePath}/${probeRel}`;
    const artifactPath = `${posix.dirname(probePath)}/${artifactName}`;
    const [subjectPath = ""] = repository.subjectPaths;

    const probeRow = linked
      ? `- [${probeSlug}](${probeRel}): Exercises the target behavior.${
        options.proseExemptedProbe ? ` (${options.proseExemptedProbe})` : ""
      }`
      : `- ${probeSlug}: Exercises the target behavior.${
        options.proseExemptedProbe ? ` (${options.proseExemptedProbe})` : ""
      }`;
    const specLines = [
      "---",
      "malleability: implementation",
      "---",
      "",
      `# ${fixture.slug}`,
      "",
      "PROVIDES behavior",
      "SO THAT callers",
      "CAN observe it",
      "",
    ];
    if (!options.noProbes) {
      specLines.push("## Probe: target behavior", "", probeRow, "");
    }
    const specContent = specLines.join("\n");
    const baseCommit = await repository.commitAll();
    if (options.interveningUnverifiedNode) {
      const otherSlug = sampleVerifyTestValue(PROBE_TEST_GENERATOR.slug());
      const otherNodePath = `spx/99-${otherSlug}.enabler`;
      await env.writeRaw(
        `${otherNodePath}/${otherSlug}.md`,
        [
          "---",
          "malleability: implementation",
          "---",
          "",
          `# ${otherSlug}`,
          "",
          "## Probe: intervening behavior",
          "",
          `- ${otherSlug}: Unverified intervening probe.`,
          "",
        ].join("\n"),
      );
      await repository.commitAll();
    }
    if (!options.noProbes) {
      if (!options.declarationOnlyChangeset) {
        await env.writeRaw(probePath, `# Probe ${probeSlug}\n`);
      } else if (linked) {
        await env.writeRaw(probePath, `# Probe ${probeSlug}\n`);
        await repository.commitAll();
      }
    }
    if (options.nonDeclarationProbeFixturePath) {
      await env.writeRaw(
        `${posix.dirname(probePath)}/fixtures/${artifactName}.spec.md`,
        `# Fixture ${artifactName}\n`,
      );
    }
    if (options.outsideSpxSpecLikePath) {
      await env.writeRaw(
        `skills/${probeSlug}/templates/${artifactName}.spec.md`,
        `# Template ${artifactName}\n`,
      );
    }
    await env.writeRaw(repository.specPath, specContent);
    const headCommit = await repository.commitAll();
    const validPin: ProbeCompositePin = {
      ...sampleGeneratedValue(arbitraryProbeCompositePin({ commitSha: headCommit })),
      [PROBE_MANIFEST_FIELD.COMMIT_SHA]: headCommit,
    };

    let tick = 0;

    const recordProbeRun = async (runOptions: CloseGateProbeRunOptions): Promise<void> => {
      tick += 1;
      const runHead = runOptions.headCommit ?? headCommit;
      await recordSealedProbeJournal({
        productDir,
        git,
        stateFiles,
        probePath,
        artifactPath,
        specPath: repository.specPath,
        assertionSlug: probeSlug,
        driveMode: runOptions.driveMode,
        headCommit: runHead,
        compositePin: runOptions.compositePin ?? { ...validPin, [PROBE_MANIFEST_FIELD.COMMIT_SHA]: runHead },
        judgedPaths: [subjectPath],
        includeManifest: runOptions.includeManifest ?? (runOptions.driveMode === VERIFY_DRIVE_MODE.SPX),
        signingPrivateKeyPem: runOptions.signingPrivateKeyPem ?? keyPair.privateKeyPem,
        terminalStatus: runOptions.terminalStatus ?? JOURNAL_RUN_STATE_STATUS.PASSED,
        keyPrefix: `close-probe-${tick}`,
        at: new Date(CLOSE_RUN_TIME.getTime() + tick * 1000),
      });
    };

    const writeCommittedProbeClaim = async (entry: NodeStatusClaimEntry): Promise<void> => {
      const claim: NodeStatusClaim = {
        [NODE_STATUS_CLAIM_FIELD.STATE]: SPEC_TREE_NODE_STATE.PASSING,
        [NODE_STATUS_CLAIM_FIELD.MALLEABILITY]: NODE_STATUS_MALLEABILITY.IMPLEMENTATION,
        [NODE_STATUS_CLAIM_FIELD.VERIFICATION]: {
          [NODE_STATUS_CLAIM_SECTION.PROBE]: {
            [probeRel]: entry,
          },
        },
      };
      await env.files.writeText(
        join(productDir, repository.nodePath, "spx.status.json"),
        serializeNodeStatusClaim(claim),
      );
    };

    const commitSubjectMutation = async (): Promise<string> => {
      await env.writeRaw(subjectPath, `// mutated ${tick += 1}\nexport const mutated = ${tick};\n`);
      return repository.commitAll();
    };

    const runCloseAuditFinish = async (finishOpts: {
      readonly terminalStatus: JournalRunStateStatus;
      readonly activeCompositePin?: ProbeCompositePin;
      readonly scopeType?: VerifyScopeType;
      readonly probeTrustedPublicKey?: string | null;
      readonly processEnv?: NodeJS.ProcessEnv;
    }) => {
      tick += 1;
      const at = new Date(CLOSE_RUN_TIME.getTime() + (tick + 100) * 1000);
      const branchSlug = await resolveVerificationBranchSlug({ cwd: productDir, isGitRepo: true, git });
      const scopeType = finishOpts.scopeType ?? VERIFY_SCOPE_TYPE.FILE;
      const scopeValue = scopeType === VERIFY_SCOPE_TYPE.CHANGESET
        ? `${baseCommit}..${headCommit}`
        : repository.specPath;
      const trustedKey = finishOpts.probeTrustedPublicKey === undefined
        ? keyPair.publicKeyPem
        : finishOpts.probeTrustedPublicKey;
      const deps: VerifyCliDeps = {
        cwd: productDir,
        git,
        fs: stateFiles,
        files: env.files,
        processEnv: finishOpts.processEnv ?? {},
        now: () => at,
        ...(trustedKey === null ? {} : { probeTrustedPublicKey: trustedKey }),
        ...(finishOpts.activeCompositePin === undefined ? {} : { activeCompositePin: finishOpts.activeCompositePin }),
        readInputSource: async () => Buffer.from(specContent, "utf8"),
        readPayloadSource: async (source) => source,
        journalBinding: { localSink: UNWATCHED_SINK },
      };
      const started = await verifyStartCommand(
        {
          verificationType: VERIFY_VERIFICATION_TYPE.AUDIT,
          scopeType,
          scope: scopeValue,
          input: repository.specPath,
        },
        deps,
      );
      if (started.exitCode !== 0) throw new Error(`start close audit failed: ${started.output}`);
      const { runToken } = JSON.parse(started.output) as VerifyStartReport;
      const drawn = sampleVerifyTestValue(arbitraryAuditScopeUnit());
      const { parentUnitId: _ignored, ...rest } = drawn;
      const closeUnit = {
        ...rest,
        auditClass: AUDIT_CLASS.COORDINATION,
        auditKind: AUDIT_KIND.CHANGE,
        subject: repository.specPath,
        coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
        coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED,
        priorContext: {
          ...rest.priorContext,
          concernPartition: "close",
        },
      };
      const added = await verifyAppendScopeCommand(
        {
          verificationType: VERIFY_VERIFICATION_TYPE.AUDIT,
          scopeType,
          scope: scopeValue,
          run: runToken,
          payload: JSON.stringify(closeUnit),
          idempotencyKey: `close-root-${tick}`,
        },
        deps,
      );
      if (added.exitCode !== 0) throw new Error(`append close scope failed: ${added.output}`);
      const scope = {
        productDir,
        branchSlug,
        type: VERIFY_VERIFICATION_TYPE.AUDIT,
        runToken,
      };
      const beforeResult = await readJournalEvents(scope, JOURNAL_SEQ_BASE, { fs: stateFiles });
      const eventsBefore = beforeResult.ok ? beforeResult.value : [];
      const finished = await verifyFinishCommand(
        {
          verificationType: VERIFY_VERIFICATION_TYPE.AUDIT,
          scopeType,
          scope: scopeValue,
          run: runToken,
          terminalStatus: finishOpts.terminalStatus,
        },
        deps,
      );
      const afterResult = await readJournalEvents(scope, JOURNAL_SEQ_BASE, { fs: stateFiles });
      const eventsAfter = afterResult.ok ? afterResult.value : [];
      return { finished, eventsBefore, eventsAfter };
    };

    await callback({
      specPath: repository.specPath,
      probeSlug,
      probePath,
      expectedReportedPath: linked ? probePath : repository.specPath,
      subjectPath,
      headCommit,
      keyPair,
      validPin,
      recordProbeRun,
      writeCommittedProbeClaim,
      commitSubjectMutation,
      commitUnrelatedFile: () => repository.commitUnrelatedFile(),
      commitUnjudgedGovernedFile: async () => {
        await env.writeRaw(artifactPath, `${artifactName}\n`);
        return repository.commitAll();
      },
      runCloseAuditFinish,
    });
  });
}
