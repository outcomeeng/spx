/**
 * Harness that commits a node linking a test, an eval, a probe, and an audit rule beside a dependency lockfile,
 * projects its claim through the production `spx spec status --update` and the production status resolvers from
 * sealed run journals that each record the lockfile among the paths they read,
 * and reads the claim's pins and their currency after a commit that changes only the lockfile.
 *
 * @module testing/harnesses/node-status/lockfile-pin
 */
import { join, posix } from "node:path";

import { createNodeStatusResolvers } from "@/commands/spec/node-status-resolvers";
import { statusCommand } from "@/commands/spec/status";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { VERIFY_DRIVE_MODE } from "@/domains/verify/verify";
import { NODE_STATUS_CLAIM_SECTION, type NodeStatusClaimSection } from "@/lib/node-status";
import { testingRegistry } from "@/test/registry";
import { arbitraryLockfileContents } from "@testing/generators/node-status/lockfile-pin";
import { NODE_STATUS_TEST_GENERATOR } from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitraryProbeCompositePin,
  generateProbeKeyPair,
  PROBE_TEST_GENERATOR,
} from "@testing/generators/verify/probe";
import { sampleVerifyTestValue } from "@testing/generators/verify/verify";
import { recordSealedProbeJournal } from "@testing/harnesses/node-status/composite-probe";
import {
  currentMethodologyConfig,
  PINNED_SPEC_FIXTURE,
  withPinnedNodeRepository,
} from "@testing/harnesses/node-status/node-status";
import {
  type JournalStore,
  recordSealedAssertionAuditJournal,
  recordSealedAuditJournal,
} from "@testing/harnesses/node-status/sealed-audit-journal";
import { readStatusJsonNode, type ReportedStatusResult } from "@testing/harnesses/spec-tree/status-json";
import { PASSED_TERMINAL_STATUS, recordSealedTestJournal } from "@testing/harnesses/testing/status-journal";

const RUN_INSTANT = new Date(Date.UTC(2026, 0, 1));

/** A committed node and the operations a test drives over its claim. */
export interface LockfilePinRepository {
  readonly lockfilePath: string;
  /**
   * Record one sealed run for each result, project the claim from them, and commit it. Each run read a subject and
   * the lockfile: a `test` run over the linked test and the linked eval, the one run the production resolvers take
   * an eval's result from, a signed `probe` run, and an `audit` run each for the Audit rule and for the tests.
   */
  projectAndCommit(): Promise<void>;
  /** Commit a change to the lockfile and to nothing else. */
  commitLockfileOnlyChange(): Promise<void>;
  /**
   * Record the same sealed runs, commit a change to the lockfile and to nothing else, and only then project the
   * claim and commit it, so the production resolvers meet runs whose judged paths changed after their head commit.
   */
  projectAfterLockfileOnlyChange(): Promise<void>;
  /** The claim's result of `section` as `spx spec status --json` reports it, its pin and currency included. */
  reportedResult(section: NodeStatusClaimSection): Promise<ReportedStatusResult | undefined>;
}

/** Commit the node beside the dependency lockfile `lockfilePath` and hand it to `callback`. */
export function withLockfilePinRepository(
  lockfilePath: string,
  callback: (repository: LockfilePinRepository) => Promise<void>,
): Promise<void> {
  const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
  const contents = sampleGeneratedValue(arbitraryLockfileContents());
  return withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
    const { env, git, stateFiles, target } = repository;
    const { productDir } = env;
    await env.writeRaw(lockfilePath, contents.before);
    let head = await repository.commitAll();
    const [subject = ""] = repository.subjectPaths;
    const [testPath = ""] = repository.testPaths;
    const [evalPath = ""] = repository.evalPaths;
    const [probePath = ""] = repository.probePaths;
    const [auditSlug = ""] = repository.auditRuleSlugs;
    const keyOf = (path: string): string => posix.relative(repository.nodePath, path);
    const keyOfSection: Readonly<Record<NodeStatusClaimSection, string>> = {
      [NODE_STATUS_CLAIM_SECTION.TEST]: keyOf(testPath),
      [NODE_STATUS_CLAIM_SECTION.EVAL]: keyOf(evalPath),
      [NODE_STATUS_CLAIM_SECTION.PROBE]: keyOf(probePath),
      [NODE_STATUS_CLAIM_SECTION.AUDIT]: auditSlug,
      [NODE_STATUS_CLAIM_SECTION.EVIDENCE]: NODE_STATUS_CLAIM_SECTION.TEST,
    };
    const read = [subject, lockfilePath];
    const store: JournalStore = { productDir, git, files: stateFiles };
    const keyPair = generateProbeKeyPair();
    const resolvers = createNodeStatusResolvers({
      productDir,
      registry: testingRegistry,
      git,
      files: env.files,
      fs: stateFiles,
      journalFs: stateFiles,
      processEnv: {},
      probeTrustedPublicKey: keyPair.publicKeyPem,
    });

    const recordRuns = async (): Promise<void> => {
      await recordSealedTestJournal(store, {
        headCommit: head,
        scopes: [testPath, evalPath].map((path) => ({ moduleId: join(productDir, path), readPaths: read })),
        findings: [],
        terminalStatus: PASSED_TERMINAL_STATUS,
        at: RUN_INSTANT,
      });
      await recordSealedProbeJournal({
        ...store,
        stateFiles,
        probePath,
        artifactPath: posix.join(posix.dirname(probePath), sampleVerifyTestValue(PROBE_TEST_GENERATOR.artifactName())),
        specPath: repository.specPath,
        assertionSlug: sampleVerifyTestValue(PROBE_TEST_GENERATOR.slug()),
        driveMode: VERIFY_DRIVE_MODE.SPX,
        headCommit: head,
        compositePin: sampleGeneratedValue(arbitraryProbeCompositePin({ commitSha: head })),
        judgedPaths: read,
        includeManifest: true,
        signingPrivateKeyPem: keyPair.privateKeyPem,
        terminalStatus: PASSED_TERMINAL_STATUS,
        keyPrefix: NODE_STATUS_CLAIM_SECTION.PROBE,
        at: RUN_INSTANT,
      });
      await recordSealedAssertionAuditJournal(store, {
        headCommit: head,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
        units: [{ slug: auditSlug, specPath: repository.specPath, judgedPaths: read, blocking: false }],
        at: RUN_INSTANT,
      });
      await recordSealedAuditJournal(store, {
        headCommit: head,
        subject: testPath,
        judgedPaths: read,
        at: RUN_INSTANT,
      });
    };
    const projectAndCommit = async (): Promise<void> => {
      await statusCommand({
        cwd: productDir,
        ...target,
        update: true,
        resolveOutcomeFor: () => resolvers.resolveOutcome,
        resolveReadPathsFor: () => resolvers.resolveReadPaths,
        resolveAttributedResultsFor: () => resolvers.resolveAttributedResults,
        resolveProbeResultsFor: () => resolvers.resolveProbeResults,
      });
      head = await repository.commitAll();
    };
    const commitLockfileOnlyChange = async (): Promise<void> => {
      await env.writeRaw(lockfilePath, contents.after);
      head = await repository.commitAll();
    };

    await callback({
      lockfilePath,
      projectAndCommit: async () => {
        await recordRuns();
        await projectAndCommit();
      },
      commitLockfileOnlyChange,
      projectAfterLockfileOnlyChange: async () => {
        await recordRuns();
        await commitLockfileOnlyChange();
        await projectAndCommit();
      },
      reportedResult: async (section) => {
        const node = await readStatusJsonNode(productDir, repository.nodeId, git, env.files);
        return node?.claim?.results.find((result) =>
          result.section === section && result.key === keyOfSection[section]
        );
      },
    });
  }, PINNED_SPEC_FIXTURE.ALL_EVIDENCE);
}
