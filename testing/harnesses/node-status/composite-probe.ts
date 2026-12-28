/**
 * Harness that sets up a 4.0 Node linking a Probe, records sealed `probe` run journals
 * (`driveMode: spx` signed or unsigned, or `driveMode: caller`), projects `spx.status.json`
 * through production `createNodeStatusResolvers` and `statusCommand`, and inspects claim
 * entries, currency, and derived lifecycle states under composite-pin drift.
 *
 * @module testing/harnesses/node-status/composite-probe
 */
import { join, posix } from "node:path";

import { appendJournalEvent, openJournalRun, sealJournalRun } from "@/commands/journal/runtime";
import { createNodeStatusResolvers } from "@/commands/spec/node-status-resolvers";
import { statusCommand } from "@/commands/spec/status";
import { JOURNAL_RUN_STATE_STATUS, type JournalRunStateStatus } from "@/domains/journal/run-state";
import { PROBE_MANIFEST_FIELD, type ProbeCompositePin, signProbeManifest } from "@/domains/verify/probe-manifest";
import {
  buildAppendEvent,
  buildRunContextEvent,
  buildTerminalEvent,
  PROBE_PAYLOAD_FIELD,
  PROBE_UNIT_KIND,
  VERIFY_APPEND_EVENT_TYPE,
  VERIFY_DRIVE_MODE,
  VERIFY_SCOPE_PAYLOAD_FIELD,
  VERIFY_VERIFICATION_TYPE,
  type VerifyDriveMode,
} from "@/domains/verify/verify";
import type { JournalEventInput, JsonValue } from "@/lib/agent-run-journal";
import type { GitDependencies } from "@/lib/git/root";
import {
  createNodeStatusProvider,
  createNodeStatusTreeSource,
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  NODE_STATUS_CLAIM_SHAPE,
  NODE_STATUS_MALLEABILITY,
  type NodeStatusClaim,
  type NodeStatusClaimEntry,
  type NodeStatusResultReport,
  readNodeStatus,
  readNodeStatusReports,
  serializeNodeStatusClaim,
} from "@/lib/node-status";
import { readSpecTree, SPEC_TREE_NODE_STATE, type SpecTreeNodeState } from "@/lib/spec-tree";
import { resolveVerificationBranchSlug, type StateStoreFileSystem } from "@/lib/state-store";
import { testingRegistry } from "@/test/registry";
import { NODE_STATUS_TEST_GENERATOR } from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitraryProbeCompositePin,
  generateProbeKeyPair,
  PROBE_TEST_GENERATOR,
  type ProbeSigningKeyPair,
} from "@testing/generators/verify/probe";
import { sampleVerifyTestValue } from "@testing/generators/verify/verify";
import {
  currentMethodologyConfig,
  PINNED_SPEC_FIXTURE,
  withPinnedNodeRepository,
} from "@testing/harnesses/node-status/node-status";
import {
  type RecordedAuditRun,
  sampleAuditVerifier,
  UNWATCHED_SINK,
} from "@testing/harnesses/node-status/sealed-audit-journal";

const RUN_INSTANT = new Date(Date.UTC(2026, 2, 1));

/** Options for recording one sealed `probe` run journal in the composite-probe repository. */
export interface RecordProbeJournalOptions {
  readonly driveMode: VerifyDriveMode;
  readonly terminalStatus?: JournalRunStateStatus;
  readonly includeManifest?: boolean;
  readonly signingPrivateKeyPem?: string;
  readonly compositePin?: ProbeCompositePin;
  readonly judgedPaths?: readonly string[];
  readonly at?: Date;
}

/** What a recorded `probe` run carries into the claim: its token, its Verifier, and the composite tuple it signed. */
export interface RecordedProbeRun {
  readonly runToken: string;
  readonly verifier: RecordedAuditRun["verifier"];
  readonly compositePin: ProbeCompositePin;
}

/** A committed 4.0 Node repository with a linked Probe and operations for projecting and reading its claim. */
export interface CompositeProbeRepository {
  readonly nodeId: string;
  readonly nodePath: string;
  readonly specPath: string;
  readonly probePath: string;
  readonly probeKey: string;
  readonly subjectPath: string;
  readonly headCommit: string;
  readonly keyPair: ProbeSigningKeyPair;
  readonly basePin: ProbeCompositePin;
  recordProbeRun(options: RecordProbeJournalOptions): Promise<RecordedProbeRun>;
  writeCommittedProbeEntry(entry: NodeStatusClaimEntry): Promise<void>;
  projectStatus(
    options?: { readonly activeCompositePin?: ProbeCompositePin; readonly trustedPublicKey?: string },
  ): Promise<void>;
  readClaim(): NodeStatusClaim | undefined;
  readProbeReport(activeCompositePin?: ProbeCompositePin): Promise<NodeStatusResultReport | undefined>;
  readDerivedNodeState(activeCompositePin?: ProbeCompositePin): Promise<SpecTreeNodeState | undefined>;
}

/** Full parameters for writing one sealed `probe` run journal into an in-memory store. */
export interface SealedProbeJournalInput {
  readonly productDir: string;
  readonly git: GitDependencies;
  readonly stateFiles: StateStoreFileSystem;
  readonly probePath: string;
  readonly artifactPath: string;
  readonly specPath: string;
  readonly assertionSlug: string;
  readonly driveMode: VerifyDriveMode;
  readonly headCommit: string;
  readonly compositePin: ProbeCompositePin;
  readonly judgedPaths: readonly string[];
  readonly includeManifest: boolean;
  readonly signingPrivateKeyPem: string;
  readonly terminalStatus: JournalRunStateStatus;
  readonly keyPrefix: string;
  readonly at: Date;
}

/** Open, populate, and seal one `probe` run journal in `stateFiles`, returning the identity it carries into the claim. */
export async function recordSealedProbeJournal(input: SealedProbeJournalInput): Promise<RecordedAuditRun> {
  const branchSlug = await resolveVerificationBranchSlug({
    cwd: input.productDir,
    isGitRepo: true,
    git: input.git,
  });
  const opened = await openJournalRun(
    { productDir: input.productDir, branchSlug, type: VERIFY_VERIFICATION_TYPE.PROBE },
    { now: () => input.at, fs: input.stateFiles },
  );
  if (!opened.ok) throw new Error(opened.error);
  const ref = opened.value.ref;
  const verifier = sampleAuditVerifier();
  const events: JournalEventInput[] = [
    buildRunContextEvent({
      runToken: ref.runToken,
      driveMode: input.driveMode,
      headCommit: input.headCommit,
      verifier,
      at: input.at,
    }),
    buildAppendEvent({
      eventType: VERIFY_APPEND_EVENT_TYPE.SCOPE,
      idempotencyKey: `${input.keyPrefix}-protocol`,
      payload: {
        [PROBE_PAYLOAD_FIELD.UNIT_KIND]: PROBE_UNIT_KIND.PROTOCOL,
        [PROBE_PAYLOAD_FIELD.SUBJECT]: input.probePath,
        ...(input.judgedPaths.length === 0
          ? {}
          : { [VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS]: [...input.judgedPaths] }),
      },
      at: input.at,
    }),
    buildAppendEvent({
      eventType: VERIFY_APPEND_EVENT_TYPE.SCOPE,
      idempotencyKey: `${input.keyPrefix}-artifact`,
      payload: {
        [PROBE_PAYLOAD_FIELD.UNIT_KIND]: PROBE_UNIT_KIND.ARTIFACT,
        [PROBE_PAYLOAD_FIELD.SUBJECT]: input.artifactPath,
      },
      at: input.at,
    }),
    buildAppendEvent({
      eventType: VERIFY_APPEND_EVENT_TYPE.SCOPE,
      idempotencyKey: `${input.keyPrefix}-assertion`,
      payload: {
        [PROBE_PAYLOAD_FIELD.UNIT_KIND]: PROBE_UNIT_KIND.ASSERTION,
        [PROBE_PAYLOAD_FIELD.SUBJECT]: input.specPath,
        [PROBE_PAYLOAD_FIELD.SLUG]: input.assertionSlug,
      },
      at: input.at,
    }),
  ];
  if (input.includeManifest) {
    const signature = signProbeManifest(input.compositePin, input.signingPrivateKeyPem);
    events.push(
      buildAppendEvent({
        eventType: VERIFY_APPEND_EVENT_TYPE.SCOPE,
        idempotencyKey: `${input.keyPrefix}-manifest`,
        payload: {
          [PROBE_PAYLOAD_FIELD.UNIT_KIND]: PROBE_UNIT_KIND.MANIFEST,
          [PROBE_PAYLOAD_FIELD.SUBJECT]: input.probePath,
          [PROBE_PAYLOAD_FIELD.MANIFEST]: JSON.parse(JSON.stringify(input.compositePin)) as JsonValue,
          [PROBE_PAYLOAD_FIELD.SIGNATURE]: signature,
        },
        at: input.at,
      }),
    );
  }
  events.push(
    buildTerminalEvent({
      runToken: ref.runToken,
      terminalStatus: input.terminalStatus,
      at: input.at,
    }),
  );
  for (const event of events) {
    const appended = await appendJournalEvent(ref, event, UNWATCHED_SINK, { fs: input.stateFiles });
    if (!appended.ok) throw new Error(appended.error);
  }
  const sealed = await sealJournalRun(ref, { fs: input.stateFiles });
  if (!sealed.ok) throw new Error(sealed.error);
  return { run: ref.runToken, verifier };
}

/** Set up a 4.0 Node repository linking a Probe and pass its operations to `callback`. */
export function withCompositeProbeRepository(
  callback: (repository: CompositeProbeRepository) => Promise<void>,
): Promise<void> {
  const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
  const keyPair = generateProbeKeyPair();
  return withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
    const { env, git, stateFiles, target } = repository;
    const { productDir } = env;
    const headCommit = await repository.commitAll();
    const [subjectPath = ""] = repository.subjectPaths;
    const [probePath = ""] = repository.probePaths;
    const [testPath = ""] = repository.testPaths;
    const [evalPath = ""] = repository.evalPaths;
    const [auditSlug = ""] = repository.auditRuleSlugs;
    const probeKey = posix.relative(repository.nodePath, probePath);
    const drawnPin = sampleGeneratedValue(arbitraryProbeCompositePin({ commitSha: headCommit }));
    const artifactName = sampleVerifyTestValue(PROBE_TEST_GENERATOR.artifactName());
    const artifactPath = `${posix.dirname(probePath)}/${artifactName}`;
    const assertionSlug = sampleVerifyTestValue(PROBE_TEST_GENERATOR.slug());
    const basePin: ProbeCompositePin = {
      ...drawnPin,
      [PROBE_MANIFEST_FIELD.COMMIT_SHA]: headCommit,
    };

    const nonProbePassed = { verdict: "passed" as const, read: [subjectPath] };
    const nonProbeResolvers = repository.resolversOfRecordedRuns({
      tests: { [testPath]: nonProbePassed, [evalPath]: nonProbePassed },
      audit: { [auditSlug]: nonProbePassed },
      evidence: { test: nonProbePassed, eval: nonProbePassed },
    });

    let seqTick = 0;

    const recordProbeRun = async (options: RecordProbeJournalOptions): Promise<RecordedProbeRun> => {
      seqTick += 1;
      const pin = options.compositePin ?? basePin;
      const { run, verifier } = await recordSealedProbeJournal({
        productDir,
        git,
        stateFiles,
        probePath,
        artifactPath,
        specPath: repository.specPath,
        assertionSlug,
        driveMode: options.driveMode,
        headCommit,
        compositePin: pin,
        judgedPaths: options.judgedPaths ?? [subjectPath],
        includeManifest: options.includeManifest ?? (options.driveMode === VERIFY_DRIVE_MODE.SPX),
        signingPrivateKeyPem: options.signingPrivateKeyPem ?? keyPair.privateKeyPem,
        terminalStatus: options.terminalStatus ?? JOURNAL_RUN_STATE_STATUS.PASSED,
        keyPrefix: `probe-${seqTick}`,
        at: options.at ?? new Date(RUN_INSTANT.getTime() + seqTick * 1000),
      });
      return { runToken: run, verifier, compositePin: pin };
    };

    const writeCommittedProbeEntry = async (entry: NodeStatusClaimEntry): Promise<void> => {
      const claim: NodeStatusClaim = {
        [NODE_STATUS_CLAIM_FIELD.STATE]: SPEC_TREE_NODE_STATE.PASSING,
        [NODE_STATUS_CLAIM_FIELD.MALLEABILITY]: NODE_STATUS_MALLEABILITY.IMPLEMENTATION,
        [NODE_STATUS_CLAIM_FIELD.VERIFICATION]: {
          [NODE_STATUS_CLAIM_SECTION.PROBE]: {
            [probeKey]: entry,
          },
        },
      };
      await env.files.writeText(
        join(productDir, repository.nodePath, "spx.status.json"),
        serializeNodeStatusClaim(claim),
      );
    };

    const projectStatus = async (
      options: { readonly activeCompositePin?: ProbeCompositePin; readonly trustedPublicKey?: string } = {},
    ): Promise<void> => {
      const productionResolvers = createNodeStatusResolvers({
        productDir,
        registry: testingRegistry,
        git,
        files: env.files,
        fs: stateFiles,
        journalFs: stateFiles,
        processEnv: {},
        probeTrustedPublicKey: options.trustedPublicKey ?? keyPair.publicKeyPem,
      });
      await statusCommand({
        cwd: productDir,
        ...target,
        update: true,
        ...(options.activeCompositePin === undefined ? {} : { activeCompositePin: options.activeCompositePin }),
        resolveOutcomeFor: () => nonProbeResolvers.resolveOutcome,
        resolveReadPathsFor: () => nonProbeResolvers.resolveReadPaths,
        resolveAttributedResultsFor: () => nonProbeResolvers.resolveAttributedResults,
        resolveProbeResultsFor: () => productionResolvers.resolveProbeResults,
      });
    };

    const readClaim = (): NodeStatusClaim | undefined => {
      const read = readNodeStatus(join(productDir, repository.nodePath), env.files);
      return read?.shape === NODE_STATUS_CLAIM_SHAPE.CURRENT ? read.claim : undefined;
    };

    const readProbeReport = async (
      activeCompositePin?: ProbeCompositePin,
    ): Promise<NodeStatusResultReport | undefined> => {
      const reports = await readNodeStatusReports(productDir, {
        gitDependencies: git,
        files: env.files,
        ...(activeCompositePin === undefined ? {} : { activeCompositePin }),
      });
      return reports.get(repository.nodeId)?.results.find(
        (result) => result.section === "probe" && result.key === probeKey,
      );
    };

    const readDerivedNodeState = async (
      activeCompositePin?: ProbeCompositePin,
    ): Promise<SpecTreeNodeState | undefined> => {
      const snapshot = await readSpecTree({
        source: createNodeStatusTreeSource(productDir, env.files),
        evidence: await createNodeStatusProvider(productDir, {
          gitDependencies: git,
          files: env.files,
          ...(activeCompositePin === undefined ? {} : { activeCompositePin }),
        }),
      });
      return snapshot.allNodes.find((node) => node.id === repository.nodeId)?.state;
    };

    await callback({
      nodeId: repository.nodeId,
      nodePath: repository.nodePath,
      specPath: repository.specPath,
      probePath,
      probeKey,
      subjectPath,
      headCommit,
      keyPair,
      basePin,
      recordProbeRun,
      writeCommittedProbeEntry,
      projectStatus,
      readClaim,
      readProbeReport,
      readDerivedNodeState,
    });
  }, PINNED_SPEC_FIXTURE.ALL_EVIDENCE);
}
