import { isAbsolute, posix, relative, sep } from "node:path";

import { listJournalRuns, readJournalEvents } from "@/commands/journal/runtime";
import { JOURNAL_RUN_SEALED_FILTER } from "@/domains/journal/run-scope";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { buildEvidenceResults, foldEvidenceVerdict } from "@/domains/test";
import {
  assertionAuditEntries,
  type AssertionAuditEntry,
  AUDIT_CLAIM_ENTRY_SECTION,
  auditClaimEntries,
  type AuditClaimEntry,
  CLAIM_EVIDENCE_KIND,
  type ClaimEvidenceKind,
  scopeJudgedPathsByUnitOf,
} from "@/domains/verify/audit-claim-entry";
import { resolveProbeTrustedPublicKey } from "@/domains/verify/probe-close-gate";
import { PROBE_DRIVE_MODE, verifyProbeManifestSignature } from "@/domains/verify/probe-manifest";
import {
  AUDIT_PAYLOAD_FIELD,
  driveModeOf,
  headCommitOf,
  PROBE_UNIT_KIND,
  probeManifestUnitFromEvents,
  probeScopeUnitsFromEvents,
  projectVerifyRun,
  runJudgedPathsOf,
  validateTestFinding,
  validateTestScope,
  VERIFY_APPEND_EVENT_FIELD,
  VERIFY_APPEND_EVENT_TYPE,
  VERIFY_DRIVE_MODE,
  VERIFY_FINDING_DISPOSITION,
  VERIFY_VERIFICATION_TYPE,
  type VerifyRunProjection,
  type VerifyVerificationType,
} from "@/domains/verify/verify";
import { JOURNAL_SEQ_BASE, type JournalEvent, type JsonValue } from "@/lib/agent-run-journal";
import { nodeFileTree } from "@/lib/file-system/file-tree";
import { defaultGitDependencies, detectGitCommonDirProductRoot, type GitDependencies } from "@/lib/git/root";
import { createTrackedPathInclusion, listTrackedPaths } from "@/lib/git/tracked-paths";
import {
  createNodeStatusTreeSource,
  createPinChangeReader,
  NODE_STATUS_ACTOR_KIND,
  NODE_STATUS_EVIDENCE_OUTCOME,
  NODE_STATUS_MALLEABILITY,
  type NodeAttributedRequest,
  type NodeAttributedResult,
  type NodeAttributedResultResolver,
  type NodeAttributedResults,
  type NodeOutcomeResolver,
  type NodeProbeResult,
  type NodeProbeResultResolver,
  type NodeReadPathResolver,
  type NodeStatusEvidenceOutcome,
  type PinChangeReader,
  readNodeSpecDeclaration,
  withoutLockfile,
} from "@/lib/node-status";
import { readSpecTree, SPEC_TREE_CONFIG, SPEC_TREE_GRAMMAR } from "@/lib/spec-tree";
import { resolveVerificationBranchSlug, type StateStoreFileSystem } from "@/lib/state-store";
import { SPX_VERIFY_ENV } from "@/lib/verification-env";
import { type TestingLanguageDescriptor } from "@/test/languages/types";
import { lockfileNamesOf } from "@/test/registry";
import { TEST_PATH_VERDICT, type TestPathVerdictValue } from "@/test/run-state";

import { createNodeOutcomeResolver, type NodeOutcomeResolverDependencies } from "./node-outcome-resolver";

const PATH_SEPARATOR = "/";

/** Dependencies the production status resolvers compose over the testing domain and the verification journals. */
export interface NodeStatusResolverDependencies extends NodeOutcomeResolverDependencies {
  /** Git runner for the journals' product root and for freshness against a run's head commit. */
  readonly git?: GitDependencies;
  readonly journalFs?: StateStoreFileSystem;
  /** Environment the verification runs were recorded under; its branch override scopes the sealed runs read. */
  readonly processEnv?: NodeJS.ProcessEnv;
  /** Configured trusted-runner Ed25519 public key (PEM) for verifying signed `driveMode: spx` probe manifests. */
  readonly probeTrustedPublicKey?: string;
}

/** The resolvers `spx spec status --update` injects into the node-status orchestration. */
export interface NodeStatusResolvers {
  readonly resolveOutcome: NodeOutcomeResolver;
  readonly resolveReadPaths: NodeReadPathResolver;
  readonly resolveAttributedResults: NodeAttributedResultResolver;
  readonly resolveProbeResults: NodeProbeResultResolver;
}

/** One sealed verification run read from its journal. */
interface SealedRun {
  readonly runToken: string;
  readonly events: readonly JournalEvent[];
  /** The head commit the run judged; a run that recorded none cannot be checked for freshness. */
  readonly headCommit: string | undefined;
  /** The terminal status the run sealed with. */
  readonly terminalStatus: string | undefined;
  /** The modules a recorded finding names. */
  readonly failedModules: ReadonlySet<string>;
}

/** A module's verdict and read paths, both taken from the one sealed run that covered it. */
interface JournaledModule {
  readonly moduleId: string;
  readonly verdict: TestPathVerdictValue;
  readonly readPaths: readonly string[];
  readonly headCommit: string | undefined;
}

function isJsonRecord(value: JsonValue | undefined): value is { readonly [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Builds the resolvers `--update` injects. For a language whose adapter supplies read paths, a covered
 * reference's verdict and the paths it read both come from the newest sealed `test` run journal that covers
 * it, so a verdict never takes the read paths of another run; every other reference takes its outcome from
 * recorded last-run evidence, which carries no read paths. `evidence` results come from sealed `audit` run
 * journals. Every journal read is memoized for the pass, a journal that records no head commit supplies no
 * evidence, a run whose judged paths changed since its head commit is stale, and no resolver executes
 * verification.
 */
export function createNodeStatusResolvers(deps: NodeStatusResolverDependencies): NodeStatusResolvers {
  const git = deps.git ?? defaultGitDependencies;
  const files = deps.files ?? nodeFileTree;
  const runsByType = new Map<VerifyVerificationType, Promise<readonly SealedRun[]>>();
  const sealedRuns = (type: VerifyVerificationType): Promise<readonly SealedRun[]> => {
    const cached = runsByType.get(type);
    if (cached !== undefined) return cached;
    const read = readSealedRuns(deps, git, type);
    runsByType.set(type, read);
    return read;
  };
  const pinChanges = createPinChangeReader({ productDir: deps.productDir, git, files });
  let journaledModules: Promise<readonly JournaledModule[]> | undefined;
  const modules = (): Promise<
    readonly JournaledModule[]
  > => (journaledModules ??= sealedRuns(VERIFY_VERIFICATION_TYPE.TEST).then(newestJournaledModules));
  const moduleOf = async (evidencePath: string): Promise<JournaledModule | undefined> =>
    (await modules()).find((candidate) => moduleCovers(deps.productDir, candidate.moduleId, evidencePath));
  let trackedInclusion: Promise<(path: string) => boolean> | undefined;
  const isTracked = async (path: string): Promise<boolean> => {
    trackedInclusion ??= listTrackedPaths(deps.productDir, git).then(createTrackedPathInclusion);
    return (await trackedInclusion)(path);
  };
  let treeNodeIds: Promise<readonly string[]> | undefined;
  const nodeIds = (): Promise<
    readonly string[]
  > => (treeNodeIds ??= readSpecTree({ source: createNodeStatusTreeSource(deps.productDir, files) }).then(
    (snapshot) => snapshot.allNodes.map((node) => node.id),
  ));
  const lastRunOutcomes = createNodeOutcomeResolver(deps);
  const journals = (evidencePath: string): boolean =>
    owningLanguages(deps, evidencePath).some((language) => language.suppliesReadPaths);

  const resolveOutcome: NodeOutcomeResolver = async (nodeId, evidencePaths) => {
    const journaled = evidencePaths.filter(journals);
    const lastRunPaths = evidencePaths.filter((path) => !journals(path));
    const outcomes: Record<string, NodeStatusEvidenceOutcome> = lastRunPaths.length === 0
      ? {}
      : { ...await lastRunOutcomes(nodeId, lastRunPaths) };
    if (journaled.length === 0) return outcomes;
    const { specPath } = await readNodeSpecDeclaration(deps.productDir, nodeId, files);
    for (const evidencePath of journaled) {
      const module = await moduleOf(evidencePath);
      // A path no journal covers, or a journal that records no head commit, supplies no evidence.
      if (module?.headCommit === undefined) {
        outcomes[evidencePath] = NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN;
        continue;
      }
      // Stale evidence stays unresolved, so the committed entry stands until a run replaces it.
      const read = [specPath, evidencePath, ...module.readPaths];
      if (!await unchangedSince(pinChanges, module.headCommit, read)) continue;
      outcomes[evidencePath] = journalEvidence(deps, evidencePath, module).verdict;
    }
    return outcomes;
  };

  return {
    resolveOutcome,
    resolveReadPaths: async (_nodeId, evidencePath) => {
      const module = await moduleOf(evidencePath);
      if (module === undefined) return undefined;
      if (!await unchangedSince(pinChanges, module.headCommit, module.readPaths)) return undefined;
      const readPaths = journalEvidence(deps, evidencePath, module).readPaths;
      if (readPaths === undefined) return undefined;
      // A pin Git cannot compare names only tracked files; a transient build artifact a test wrote and read is no pin.
      const admitted = await Promise.all(readPaths.map(isTracked));
      return readPaths.filter((_, index) => admitted[index]);
    },
    resolveAttributedResults: async (nodeId, request) =>
      attributedResults(
        await sealedRuns(VERIFY_VERIFICATION_TYPE.AUDIT),
        pinChanges,
        nodeId,
        request,
        (await nodeIds()).filter((candidate) => candidate.startsWith(`${nodeId}${PATH_SEPARATOR}`)),
        lockfileNamesOf(deps.registry),
      ),
    resolveProbeResults: async (nodeId, probeEvidencePaths) =>
      resolveSealedProbeResults({
        runs: await sealedRuns(VERIFY_VERIFICATION_TYPE.PROBE),
        pinChanges,
        specPath: (await readNodeSpecDeclaration(deps.productDir, nodeId, files)).specPath,
        probeEvidencePaths,
        isTracked,
        probeTrustedPublicKey: await resolveProbeTrustedPublicKey(deps.productDir, {
          ...(deps.probeTrustedPublicKey === undefined ? {} : { probeTrustedPublicKey: deps.probeTrustedPublicKey }),
          ...(deps.processEnv === undefined ? {} : { processEnv: deps.processEnv }),
          files,
        }),
      }),
  };
}

/** The languages whose test-file patterns own the evidence path. */
function owningLanguages(
  deps: NodeStatusResolverDependencies,
  evidencePath: string,
): readonly TestingLanguageDescriptor[] {
  return deps.registry.languages.filter((language) => language.matchesTestFile(evidencePath));
}

/**
 * The evidence contract's result for one journaled module: its verdict and, for a language whose adapter
 * supplies them, the paths it read. Both fields come from the one module entry, so they describe one run.
 */
function journalEvidence(
  deps: NodeStatusResolverDependencies,
  evidencePath: string,
  module: JournaledModule,
): { readonly verdict: TestPathVerdictValue; readonly readPaths: readonly string[] | undefined } {
  const results = buildEvidenceResults(
    owningLanguages(deps, evidencePath).map((language) => ({
      runnerId: language.name,
      pathVerdicts: [{ testPath: evidencePath, verdict: module.verdict }],
    })),
    deps.registry.languages,
    new Map([[evidencePath, module.readPaths]]),
  );
  return {
    verdict: foldEvidenceVerdict(results),
    readPaths: results.find((result) => result.readPaths !== undefined)?.readPaths,
  };
}

/**
 * Whether a journaled module identity names the product-relative evidence path: the module's path relative to
 * the checkout the tests ran in is the evidence path itself, so a path that merely shares a trailing segment
 * sequence with the evidence path names another module.
 */
function moduleCovers(productDir: string, moduleId: string, evidencePath: string): boolean {
  const identity = isAbsolute(moduleId) ? relative(productDir, moduleId).split(sep).join(PATH_SEPARATOR) : moduleId;
  return identity === evidencePath;
}

/** Whether no judged path differs between the run's head commit and the checkout; a run with no head commit has no anchor. */
async function unchangedSince(
  pinChanges: PinChangeReader,
  headCommit: string | undefined,
  paths: readonly string[],
): Promise<boolean> {
  if (headCommit === undefined) return false;
  const changed = await pinChanges.changedPaths(headCommit);
  return changed !== undefined && paths.every((path) => !changed.has(path));
}

/** Every sealed run of the type in the current branch's scope of the Git common-dir store, newest first. */
async function readSealedRuns(
  deps: NodeStatusResolverDependencies,
  git: GitDependencies,
  type: VerifyVerificationType,
): Promise<readonly SealedRun[]> {
  const options = deps.journalFs === undefined ? {} : { fs: deps.journalFs };
  const { productDir, isGitRepo } = await detectGitCommonDirProductRoot(deps.productDir, git);
  const branchSlug = await resolveVerificationBranchSlug({
    cwd: deps.productDir,
    isGitRepo,
    git,
    branchOverride: (deps.processEnv ?? process.env)[SPX_VERIFY_ENV.BRANCH],
  });
  const listed = await listJournalRuns(
    { productDir, branchSlug, type, sealed: JOURNAL_RUN_SEALED_FILTER.SEALED, limit: Number.POSITIVE_INFINITY },
    options,
  );
  if (!listed.ok) return [];
  const runs: SealedRun[] = [];
  for (const run of listed.value) {
    const events = await readJournalEvents(
      { productDir, branchSlug: run.branchSlug, type, runToken: run.runToken },
      JOURNAL_SEQ_BASE,
      options,
    );
    if (events.ok) {
      runs.push({
        runToken: run.runToken,
        events: events.value,
        headCommit: headCommitOf(events.value),
        terminalStatus: projectVerifyRun(events.value).terminalStatus,
        failedModules: failedModulesOf(events.value),
      });
    }
  }
  return runs;
}

/**
 * The verdict a sealed run's journal supplies for a module it records a scope event for: `failed` when a
 * finding names the module; otherwise `passed` only when the run sealed `passed`, which means every module
 * whose scope the journal records ran; otherwise `not-run`, because a run that did not pass cannot tell a
 * module that failed to load from one that passed.
 */
function journalVerdict(run: SealedRun, moduleId: string): TestPathVerdictValue {
  if (run.failedModules.has(moduleId)) return TEST_PATH_VERDICT.FAILED;
  return run.terminalStatus === JOURNAL_RUN_STATE_STATUS.PASSED ? TEST_PATH_VERDICT.PASSED : TEST_PATH_VERDICT.NOT_RUN;
}

/** The modules of the sealed runs, each taken whole from the newest run that covered it. */
function newestJournaledModules(runs: readonly SealedRun[]): readonly JournaledModule[] {
  const newest = new Map<string, JournaledModule>();
  for (const run of runs) {
    for (const event of run.events) {
      if (event.type !== VERIFY_APPEND_EVENT_TYPE.SCOPE || !isJsonRecord(event.data)) continue;
      const scope = validateTestScope(event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD]);
      if (!scope.ok || newest.has(scope.value.moduleId)) continue;
      newest.set(scope.value.moduleId, {
        moduleId: scope.value.moduleId,
        verdict: journalVerdict(run, scope.value.moduleId),
        readPaths: scope.value.readPaths ?? [],
        headCommit: run.headCommit,
      });
    }
  }
  return [...newest.values()];
}

/** The modules the run's recorded `test` findings name. */
function failedModulesOf(events: readonly JournalEvent[]): ReadonlySet<string> {
  const failed = new Set<string>();
  for (const event of events) {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.FINDING || !isJsonRecord(event.data)) continue;
    const finding = validateTestFinding(event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD]);
    if (finding.ok) failed.add(finding.value.moduleId);
  }
  return failed;
}

const LINKED_EVIDENCE_KINDS: ReadonlySet<string> = new Set(Object.values(CLAIM_EVIDENCE_KIND));

/** Whether a unit's subject lies in the directory of the node at `nodeId`. */
function subjectInNode(subject: string, nodeId: string): boolean {
  const nodePath = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}${PATH_SEPARATOR}${nodeId}`;
  return subject === nodePath || subject.startsWith(`${nodePath}${PATH_SEPARATOR}`);
}

/** The ids of the audit scope units a blocking finding of the run names. */
function blockingUnitIdsOf(projection: VerifyRunProjection): ReadonlySet<string> {
  const unitIds = new Set<string>();
  for (const finding of projection.findings[VERIFY_FINDING_DISPOSITION.BLOCKING]) {
    if (!isJsonRecord(finding.payload)) continue;
    const unitId = finding.payload[AUDIT_PAYLOAD_FIELD.UNIT_ID];
    if (typeof unitId === "string") unitIds.add(unitId);
  }
  return unitIds;
}

/**
 * The `audit` and `evidence` results the node's request takes from sealed audit runs, newest first. A unit backs
 * the node only when its subject lies in the node's directory and in no descendant node's directory. Each
 * requested evidence kind takes the newest run that yields it with a current pin; each requested Audit rule slug
 * takes the newest run whose `assertion:<slug>:<spec>` unit yields it with a current pin, and a unit that records
 * no judged path yields `not-run` with no pin.
 */
async function attributedResults(
  runs: readonly SealedRun[],
  pinChanges: PinChangeReader,
  nodeId: string,
  request: NodeAttributedRequest,
  descendantIds: readonly string[],
  lockfileNames: readonly string[],
): Promise<NodeAttributedResults> {
  const linkedEvidenceKinds = request.evidenceKinds.filter((kind): kind is ClaimEvidenceKind =>
    LINKED_EVIDENCE_KINDS.has(kind)
  );
  const requestedSlugs = new Set(request.auditRuleSlugs);
  const evidence: Record<string, NodeAttributedResult> = {};
  const audit: Record<string, NodeAttributedResult> = {};
  // A unit that judged no path proves nothing a pin holds: it stands only when no run yields its slug with a pin.
  const unpinned: Record<string, NodeAttributedResult> = {};
  const fold: RunFoldContext = { pinChanges, lockfileNames };
  for (const run of runs) {
    const projection = projectVerifyRun(run.events);
    const runFacts = {
      runId: run.runToken,
      sealed: projection.sealed,
      auditScopeUnits: projection.auditScopeUnits.filter((unit) =>
        subjectInNode(unit.subject, nodeId) && !descendantIds.some((id) => subjectInNode(unit.subject, id))
      ),
      ...(projection.terminalStatus === undefined ? {} : { terminalStatus: projection.terminalStatus }),
      ...(projection.verifier === undefined ? {} : { verifier: projection.verifier }),
    };
    const evidenceEntries = auditClaimEntries(
      runFacts,
      { malleability: NODE_STATUS_MALLEABILITY.IMPLEMENTATION, linkedEvidenceKinds },
    ).filter((entry) => entry.section === AUDIT_CLAIM_ENTRY_SECTION.EVIDENCE && !(entry.key in evidence));
    Object.assign(evidence, await foldEvidenceEntries(fold, run, evidenceEntries));
    const assertionEntries = assertionAuditEntries({
      ...runFacts,
      blockingUnitIds: blockingUnitIdsOf(projection),
      judgedPathsByUnit: scopeJudgedPathsByUnitOf(run.events),
    }).filter((entry) => requestedSlugs.has(entry.slug) && !(entry.slug in audit));
    for (const entry of assertionEntries.filter((candidate) => candidate.judgedPaths.length === 0)) {
      unpinned[entry.slug] ??= { verdict: entry.verdict, read: [], actor: entry.actor, run: entry.run };
    }
    Object.assign(
      audit,
      await foldAssertionEntries(fold, run, assertionEntries.filter((entry) => entry.judgedPaths.length > 0)),
    );
  }
  for (const [slug, result] of Object.entries(unpinned)) audit[slug] ??= result;
  return { audit, evidence };
}

/** What folding one run's entries reads besides the run: the pin-change reader and the lockfile names a pin drops. */
interface RunFoldContext {
  readonly pinChanges: PinChangeReader;
  readonly lockfileNames: readonly string[];
}

/** The `evidence` results a run's entries take, all pinned to the run's judged paths, or none when that pin is stale. */
async function foldEvidenceEntries(
  fold: RunFoldContext,
  run: SealedRun,
  entries: readonly AuditClaimEntry[],
): Promise<Readonly<Record<string, NodeAttributedResult>>> {
  if (entries.length === 0) return {};
  const read = withoutLockfile(runJudgedPathsOf(run.events), fold.lockfileNames);
  if (!(await unchangedSince(fold.pinChanges, run.headCommit, read))) return {};
  return Object.fromEntries(
    entries.map((entry) => [entry.key, { verdict: entry.verdict, read, actor: entry.actor, run: entry.run }]),
  );
}

/** The `audit` results a run's judged Assertion entries take: each pinned to its spec and its unit's judged paths, none from a unit whose pin is stale. */
async function foldAssertionEntries(
  fold: RunFoldContext,
  run: SealedRun,
  entries: readonly AssertionAuditEntry[],
): Promise<Readonly<Record<string, NodeAttributedResult>>> {
  const results: Record<string, NodeAttributedResult> = {};
  for (const entry of entries) {
    const read = withoutLockfile([entry.specPath, ...entry.judgedPaths], fold.lockfileNames);
    if (!(await unchangedSince(fold.pinChanges, run.headCommit, read))) continue;
    results[entry.slug] = { verdict: entry.verdict, read, actor: entry.actor, run: entry.run };
  }
  return results;
}

const PROBE_PROTOCOL_SUFFIX = `${PATH_SEPARATOR}${SPEC_TREE_GRAMMAR.PROBE.PROTOCOL_FILENAME}`;
const DEFAULT_SPX_PROBE_ACTOR = { kind: NODE_STATUS_ACTOR_KIND.AGENT, id: VERIFY_DRIVE_MODE.SPX } as const;

interface ResolveSealedProbeResultsInput {
  readonly runs: readonly SealedRun[];
  readonly pinChanges: PinChangeReader;
  readonly specPath: string;
  readonly probeEvidencePaths: readonly string[];
  readonly isTracked: (path: string) => Promise<boolean>;
  readonly probeTrustedPublicKey: string | undefined;
}

function sealedProbeCovers(events: readonly JournalEvent[], probeEvidencePath: string): boolean {
  const protocol = probeScopeUnitsFromEvents(events).find((unit) => unit.unitKind === PROBE_UNIT_KIND.PROTOCOL);
  if (protocol === undefined) return false;
  if (protocol.subject === probeEvidencePath) return true;
  const dir = protocol.subject.endsWith(PROBE_PROTOCOL_SUFFIX)
    ? posix.dirname(protocol.subject)
    : protocol.subject;
  return dir === probeEvidencePath;
}

/**
 * Resolve recorded `probe` run results for each linked probe evidence path. Only a sealed
 * `driveMode: spx` run with a verified signed `manifest` matching its head commit and unchanged
 * judged paths yields a passing/failing verified result; `driveMode: caller` and unverified runs
 * report `manifestVerified: false` so `foldNodeClaim` never promotes them to merge proof.
 */
async function resolveSealedProbeResults(
  input: ResolveSealedProbeResultsInput,
): Promise<Readonly<Partial<Record<string, NodeProbeResult>>>> {
  const results: Record<string, NodeProbeResult> = {};
  for (const probePath of input.probeEvidencePaths) {
    const matching = input.runs.filter((candidate) => sealedProbeCovers(candidate.events, probePath));
    const run = matching.find((candidate) => driveModeOf(candidate.events) === VERIFY_DRIVE_MODE.SPX) ?? matching.at(0);
    if (run === undefined) continue;
    const projection = projectVerifyRun(run.events);
    const mode = driveModeOf(run.events);
    const actor = projection.verifier ?? DEFAULT_SPX_PROBE_ACTOR;
    if (mode !== VERIFY_DRIVE_MODE.SPX) {
      results[probePath] = {
        verdict: NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN,
        driveMode: PROBE_DRIVE_MODE.CALLER,
        manifestVerified: false,
        read: [],
        actor,
        run: run.runToken,
      };
      continue;
    }
    const manifestUnit = probeManifestUnitFromEvents(run.events);
    const manifestVerified = manifestUnit !== undefined
      && verifyProbeManifestSignature(manifestUnit.manifest, manifestUnit.signature, input.probeTrustedPublicKey);
    if (manifestUnit === undefined || !manifestVerified || run.headCommit === undefined) {
      results[probePath] = {
        verdict: NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN,
        driveMode: PROBE_DRIVE_MODE.SPX,
        manifestVerified: false,
        read: [],
        actor,
        run: run.runToken,
      };
      continue;
    }
    const judged = runJudgedPathsOf(run.events);
    const admitted = await Promise.all(judged.map(input.isTracked));
    const trackedJudged = judged.filter((_, index) => admitted[index]);
    if (!await unchangedSince(input.pinChanges, run.headCommit, [input.specPath, probePath, ...trackedJudged])) {
      continue;
    }
    let verdict: NodeStatusEvidenceOutcome = NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN;
    if (run.terminalStatus === JOURNAL_RUN_STATE_STATUS.PASSED) verdict = NODE_STATUS_EVIDENCE_OUTCOME.PASSED;
    else if (run.terminalStatus === JOURNAL_RUN_STATE_STATUS.FAILED) verdict = NODE_STATUS_EVIDENCE_OUTCOME.FAILED;
    results[probePath] = {
      verdict,
      driveMode: PROBE_DRIVE_MODE.SPX,
      manifestVerified: true,
      compositePin: manifestUnit.manifest,
      read: trackedJudged,
      actor,
      run: run.runToken,
    };
  }
  return results;
}
