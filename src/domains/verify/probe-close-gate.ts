/**
 * Mechanical Probe-existence close gate for audit runs.
 *
 * Reads every declared `Probe:` assertion from the specs of Nodes covered by a close-audit run
 * and verifies that each carries a current, passing, CI-signed `driveMode: spx` Probe result
 * (from either a sealed `probe` run journal or a committed `spx.status.json` entry carrying a
 * valid eight-digest `compositePin`).
 *
 * @module domains/verify/probe-close-gate
 */
import { join, posix } from "node:path";

import { readConfigSectionFromReadResult, readProductConfigFile } from "@/config";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  PROBE_MANIFEST_FIELD,
  PROBE_TRUSTED_PUBLIC_KEY_ENV,
  type ProbeCompositePin,
  sameProbeCompositePin,
  validateProbeManifest,
  verifyProbeManifestSignature,
} from "@/domains/verify/probe-manifest";
import {
  AUDIT_PROBE_STATUS,
  type AuditProbeStatus,
  type AuditRequiredProbeEvidence,
  type AuditScopeUnit,
  driveModeOf,
  headCommitOf,
  PROBE_UNIT_KIND,
  probeManifestUnitFromEvents,
  probeScopeUnitsFromEvents,
  projectVerifyRun,
  runJudgedPathsOf,
  VERIFY_DRIVE_MODE,
} from "@/domains/verify/verify";
import type { JournalEvent } from "@/lib/agent-run-journal";
import { type FileTree, nodeFileTree } from "@/lib/file-system/file-tree";
import { changedPathsForCommittedRange } from "@/lib/git/changed-paths";
import { classifyRevisionCommit, type GitDependencies, REVISION_COMMIT_OUTCOME } from "@/lib/git/root";
import {
  isSpecPath,
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  NODE_STATUS_CLAIM_SHAPE,
  NODE_STATUS_CURRENCY,
  NODE_STATUS_EVIDENCE_OUTCOME,
  type PinChangeReader,
  readNodeStatus,
  resultCurrency,
} from "@/lib/node-status";
import {
  KIND_REGISTRY,
  parseSpecTreeNodeDirectoryName,
  readSpecTreeLeadingSlugs,
  SPEC_TREE_CONFIG,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_LEADING_SLUG_FORM,
  SPEC_TREE_LEADING_SLUG_KIND,
} from "@/lib/spec-tree";
import { compareAsciiStrings } from "@/lib/state-store";

const PATH_SEPARATOR = SPEC_TREE_GRAMMAR.PATH_SEPARATOR;
const ROOT_PREFIX = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}${PATH_SEPARATOR}`;
const VERIFICATION_CONFIG_SECTION = "verification";
const PROBE_PUBLIC_KEY_CONFIG_FIELD = "probePublicKey";
const PROTOCOL_SUFFIX = `${PATH_SEPARATOR}${SPEC_TREE_GRAMMAR.PROBE.PROTOCOL_FILENAME}`;

/** One `Probe:` assertion declared in a Node's spec. */
export interface DeclaredSpecProbe {
  readonly specPath: string;
  readonly slug: string;
  /** Product-relative probe path resolved from the row's link target, or `undefined` when unlinked. */
  readonly probePath?: string;
}

/** One sealed `probe` run journal already read from the verification store. */
export interface SealedProbeRunEvents {
  readonly runToken: string;
  readonly events: readonly JournalEvent[];
}

export interface ResolveProbePublicKeyOptions {
  readonly probeTrustedPublicKey?: string;
  readonly processEnv?: NodeJS.ProcessEnv;
  readonly files?: FileTree;
}

/**
 * Resolve the trusted-runner Ed25519 public key (PEM) for verifying signed `driveMode: spx`
 * Probe manifests: explicit dependency override -> `SPX_VERIFY_PROBE_PUBLIC_KEY` env var ->
 * `verification.probePublicKey` in the product config file -> `undefined` (unconfigured).
 */
export async function resolveProbeTrustedPublicKey(
  productDir: string,
  options: ResolveProbePublicKeyOptions = {},
): Promise<string | undefined> {
  const direct = options.probeTrustedPublicKey?.trim();
  if (direct !== undefined && direct.length > 0) return direct;
  const fromEnv = (options.processEnv ?? process.env)[PROBE_TRUSTED_PUBLIC_KEY_ENV]?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0) return fromEnv;
  const detected = await readProductConfigFile(productDir, options.files ?? nodeFileTree);
  if (!detected.ok) return undefined;
  const section = readConfigSectionFromReadResult(detected.value, VERIFICATION_CONFIG_SECTION);
  if (!section.ok || typeof section.value !== "object" || section.value === null || Array.isArray(section.value)) {
    return undefined;
  }
  const configured = (section.value as Readonly<Record<string, unknown>>)[PROBE_PUBLIC_KEY_CONFIG_FIELD];
  return typeof configured === "string" && configured.trim().length > 0 ? configured.trim() : undefined;
}

const FENCE_LINE_PATTERN = /^ {0,3}(?<marker>`{3,}|~{3,})/u;
const HEADING_LINE_PATTERN = /^#{1,6}[ \t]+(?<text>.*?)[ \t]*#*[ \t]*$/u;
const PROBE_HEADING_PREFIX = "Probe";
const HEADING_COLON_PREFIX = `${PROBE_HEADING_PREFIX}: `;

/** Map each 1-based line number of `specText` to whether it stands inside a `Probe` / `Probe: <subject>` group. */
function probeGroupLines(specText: string): ReadonlySet<number> {
  const inProbe = new Set<number>();
  let openFence: string | undefined;
  let activeProbeGroup = false;
  for (const [index, raw] of specText.split(/\r?\n/u).entries()) {
    const marker = FENCE_LINE_PATTERN.exec(raw)?.groups?.marker;
    if (openFence === undefined && marker !== undefined) {
      openFence = marker;
      continue;
    }
    if (openFence !== undefined) {
      if (marker !== undefined && marker.startsWith(openFence.charAt(0)) && marker.length >= openFence.length) {
        openFence = undefined;
      }
      continue;
    }
    const heading = HEADING_LINE_PATTERN.exec(raw)?.groups?.text;
    if (heading !== undefined) {
      activeProbeGroup = heading === PROBE_HEADING_PREFIX || heading.startsWith(HEADING_COLON_PREFIX);
      continue;
    }
    if (activeProbeGroup) inProbe.add(index + 1);
  }
  return inProbe;
}

/** Read every `Probe:` assertion row declared under `Probe` / `Probe: <subject>` headings in a spec. */
export function readSpecDeclaredProbes(specPath: string, specText: string): readonly DeclaredSpecProbe[] {
  const nodeDir = posix.dirname(specPath);
  const probeLines = probeGroupLines(specText);
  const declared: DeclaredSpecProbe[] = [];
  for (const leading of readSpecTreeLeadingSlugs(specText)) {
    if (
      leading.kind !== SPEC_TREE_LEADING_SLUG_KIND.SLUG
      || leading.form !== SPEC_TREE_LEADING_SLUG_FORM.ROW
      || !probeLines.has(leading.line)
    ) {
      continue;
    }
    const probePath = leading.href === undefined ? undefined : resolveNodeLocalHref(nodeDir, leading.href);
    declared.push({
      specPath,
      slug: leading.token,
      ...(probePath === undefined ? {} : { probePath }),
    });
  }
  return declared;
}

function resolveNodeLocalHref(nodeDir: string, href: string): string | undefined {
  const cleaned = href.trim().replace(/^\.\//, "");
  if (cleaned.length === 0 || cleaned.startsWith(PATH_SEPARATOR) || cleaned.includes("://")) return undefined;
  const resolved = posix.normalize(`${nodeDir}${PATH_SEPARATOR}${cleaned}`);
  return resolved.startsWith(`${nodeDir}${PATH_SEPARATOR}`) ? resolved : undefined;
}

/** The owning output Node id of a product-relative path under `spx/`, or `undefined` when outside output Nodes. */
export function owningNodeIdOfPath(productRelativePath: string): string | undefined {
  if (!productRelativePath.startsWith(ROOT_PREFIX)) return undefined;
  const segments = productRelativePath.slice(ROOT_PREFIX.length).split(PATH_SEPARATOR);
  const nodeSegments: string[] = [];
  for (const segment of segments) {
    const parsed = parseSpecTreeNodeDirectoryName(segment);
    if (parsed === null) break;
    nodeSegments.push(segment);
  }
  const deepest = nodeSegments.at(-1);
  if (deepest === undefined) return undefined;
  const parsedDeepest = parseSpecTreeNodeDirectoryName(deepest);
  if (parsedDeepest === null || parsedDeepest.suffix === SPEC_TREE_CONFIG.PRODUCT.NODE_SUFFIX) return undefined;
  return nodeSegments.join(PATH_SEPARATOR);
}

/**
 * Resolve the merged Changeset's own changed paths (`headCommit^1..headCommit` for a merge commit
 * or `headCommit^..headCommit` for a single-parent commit, excluding intervening default-branch
 * merges since `Base`). Returns `undefined` when `headCommit` is absent.
 */
export async function resolveMergedChangesetPaths(
  productDir: string,
  headCommit: string | undefined,
  git: GitDependencies,
): Promise<readonly string[] | undefined> {
  if (headCommit === undefined) return undefined;
  const firstParent = `${headCommit}^1`;
  const parentOutcome = await classifyRevisionCommit(firstParent, productDir, git);
  if (parentOutcome.kind === REVISION_COMMIT_OUTCOME.UNRESOLVED) return [];
  if (parentOutcome.kind === REVISION_COMMIT_OUTCOME.FAILED) {
    throw new Error(parentOutcome.message);
  }
  return changedPathsForCommittedRange({ productDir, base: firstParent, head: headCommit, git });
}

/** Whether `productRelativePath` is a declaration/governance file directly under `spx/` or a Node directory chain. */
export function isDeclarationOrGovernancePath(productRelativePath: string): boolean {
  if (!productRelativePath.startsWith(ROOT_PREFIX)) return false;
  const relative = productRelativePath.slice(ROOT_PREFIX.length);
  const segments = relative.split(PATH_SEPARATOR);
  const file = segments.at(-1);
  if (file === undefined || file.length === 0) return false;
  const dirSegments = segments.slice(0, -1);
  if (dirSegments.some((segment) => parseSpecTreeNodeDirectoryName(segment) === null)) return false;
  if (isSpecPath(productRelativePath)) return true;
  if (file.endsWith(KIND_REGISTRY.adr.suffix) || file.endsWith(KIND_REGISTRY.pdr.suffix)) {
    return true;
  }
  return file === SPEC_TREE_GRAMMAR.COORDINATION_NOTE.ISSUES || file === SPEC_TREE_GRAMMAR.STATUS_FILENAME;
}

function isDeclarationOnlyChangeset(mergedChangesetPaths: readonly string[] | undefined): boolean {
  return mergedChangesetPaths !== undefined
    && mergedChangesetPaths.length > 0
    && mergedChangesetPaths.every(isDeclarationOrGovernancePath);
}

/** All output Node ids covered by an audit run's scope units, judged paths, and merged Changeset's own changed paths. */
export function coveredNodeIdsOfAuditRun(
  scopes: readonly AuditScopeUnit[],
  events: readonly JournalEvent[],
  mergedChangesetPaths?: readonly string[],
): readonly string[] {
  const candidates = new Set<string>();
  for (const scope of scopes) candidates.add(scope.subject);
  for (const judged of runJudgedPathsOf(events)) candidates.add(judged);
  if (mergedChangesetPaths !== undefined) {
    for (const changed of mergedChangesetPaths) candidates.add(changed);
  }
  const nodeIds = new Set<string>();
  for (const candidate of candidates) {
    const nodeId = owningNodeIdOfPath(candidate);
    if (nodeId !== undefined) nodeIds.add(nodeId);
  }
  return [...nodeIds].sort(compareAsciiStrings);
}

export interface EvaluateCloseAuditProbesInput {
  readonly productDir: string;
  readonly scopes: readonly AuditScopeUnit[];
  readonly events: readonly JournalEvent[];
  readonly sealedProbeRuns: readonly SealedProbeRunEvents[];
  readonly pinChanges: PinChangeReader;
  readonly probeTrustedPublicKey: string;
  readonly activeCompositePin?: ProbeCompositePin;
  readonly files?: FileTree;
  readonly mergedChangesetPaths?: readonly string[];
  readonly closeAuditHeadCommit?: string;
}

function probeRequiresFreshMergeRun(
  nodeId: string,
  probePath: string,
  mergedChangesetPaths: readonly string[] | undefined,
): boolean {
  if (mergedChangesetPaths === undefined) return false;
  return mergedChangesetPaths.some((changedPath) =>
    changedPath === probePath
    || (owningNodeIdOfPath(changedPath) === nodeId && !isDeclarationOrGovernancePath(changedPath))
  );
}

/**
 * Evaluate every declared `Probe:` assertion on Nodes covered by a close-audit run.
 * Returns one `AuditRequiredProbeEvidence` record per required declared Probe in deterministic order.
 */
export async function evaluateCloseAuditRequiredProbes(
  input: EvaluateCloseAuditProbesInput,
): Promise<readonly AuditRequiredProbeEvidence[]> {
  const trustedPublicKey = input.probeTrustedPublicKey === undefined ? "" : input.probeTrustedPublicKey.trim();
  if (trustedPublicKey.length === 0) return [];
  const files = input.files ?? nodeFileTree;
  const nodeIds = coveredNodeIdsOfAuditRun(input.scopes, input.events, input.mergedChangesetPaths);
  const declarationOnly = isDeclarationOnlyChangeset(input.mergedChangesetPaths);
  const closeAuditHeadCommit = input.closeAuditHeadCommit ?? headCommitOf(input.events);
  const results: AuditRequiredProbeEvidence[] = [];

  for (const nodeId of nodeIds) {
    const spec = await readNodeSpecText(input.productDir, nodeId, files);
    if (spec === undefined) continue;
    const declared = readSpecDeclaredProbes(spec.specPath, spec.text);
    for (const probe of declared) {
      if (probe.probePath === undefined) {
        if (declarationOnly) continue;
        results.push({ path: probe.specPath, slug: probe.slug, status: AUDIT_PROBE_STATUS.MISSING });
        continue;
      }
      const status = await evaluateDeclaredProbeStanding({
        productDir: input.productDir,
        nodeId,
        specPath: probe.specPath,
        probePath: probe.probePath,
        sealedProbeRuns: input.sealedProbeRuns,
        pinChanges: input.pinChanges,
        probeTrustedPublicKey: trustedPublicKey,
        activeCompositePin: input.activeCompositePin,
        closeAuditHeadCommit,
        requiresFreshMergeProbe: probeRequiresFreshMergeRun(nodeId, probe.probePath, input.mergedChangesetPaths),
        files,
      });
      results.push({ path: probe.probePath, slug: probe.slug, status });
    }
  }
  return results;
}

async function readNodeSpecText(
  productDir: string,
  nodeId: string,
  files: FileTree,
): Promise<{ readonly specPath: string; readonly text: string } | undefined> {
  const nodePath = `${ROOT_PREFIX}${nodeId}`;
  const dirName = nodeId.slice(nodeId.lastIndexOf(PATH_SEPARATOR) + 1);
  const slug = parseSpecTreeNodeDirectoryName(dirName)?.slug ?? dirName;
  const candidates = [
    `${nodePath}${PATH_SEPARATOR}${slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX}`,
    `${nodePath}${PATH_SEPARATOR}${slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX}`,
  ];
  for (const specPath of candidates) {
    try {
      const text = await files.readText(join(productDir, specPath));
      return { specPath, text };
    } catch {
      continue;
    }
  }
  return undefined;
}

interface ProbeStandingInput {
  readonly productDir: string;
  readonly nodeId: string;
  readonly specPath: string;
  readonly probePath: string;
  readonly sealedProbeRuns: readonly SealedProbeRunEvents[];
  readonly pinChanges: PinChangeReader;
  readonly probeTrustedPublicKey: string;
  readonly activeCompositePin: ProbeCompositePin | undefined;
  readonly closeAuditHeadCommit: string | undefined;
  readonly requiresFreshMergeProbe: boolean;
  readonly files: FileTree;
}

function probeRunCoversPath(events: readonly JournalEvent[], probePath: string): boolean {
  const protocol = probeScopeUnitsFromEvents(events).find((unit) => unit.unitKind === PROBE_UNIT_KIND.PROTOCOL);
  if (protocol === undefined) return false;
  if (protocol.subject === probePath) return true;
  const protocolDir = protocol.subject.endsWith(PROTOCOL_SUFFIX)
    ? posix.dirname(protocol.subject)
    : protocol.subject;
  return protocolDir === probePath;
}

async function evaluateDeclaredProbeStanding(input: ProbeStandingInput): Promise<AuditProbeStatus> {
  const matchingRuns = input.sealedProbeRuns.filter((run) => probeRunCoversPath(run.events, input.probePath));
  if (matchingRuns.length > 0) {
    return evaluateProbeJournalRuns(matchingRuns, input);
  }
  if (input.requiresFreshMergeProbe) return AUDIT_PROBE_STATUS.MISSING;
  return evaluateCommittedProbeClaim(input);
}

async function evaluateOneSpxProbeRun(
  run: SealedProbeRunEvents,
  input: ProbeStandingInput,
): Promise<AuditProbeStatus> {
  const projection = projectVerifyRun(run.events);
  if (projection.terminalStatus === JOURNAL_RUN_STATE_STATUS.FAILED) return AUDIT_PROBE_STATUS.FAILED;
  if (projection.terminalStatus !== JOURNAL_RUN_STATE_STATUS.PASSED) return AUDIT_PROBE_STATUS.NOT_RUN;
  const manifestUnit = probeManifestUnitFromEvents(run.events);
  if (
    manifestUnit === undefined
    || !verifyProbeManifestSignature(manifestUnit.manifest, manifestUnit.signature, input.probeTrustedPublicKey)
  ) {
    return AUDIT_PROBE_STATUS.MISSING;
  }
  const runHead = headCommitOf(run.events);
  const headMatches = runHead !== undefined && manifestUnit.manifest.commitSha === runHead;
  const closeHeadMatches = !input.requiresFreshMergeProbe
    || input.closeAuditHeadCommit === undefined
    || runHead === input.closeAuditHeadCommit;
  const compositeMatches = input.activeCompositePin === undefined
    || sameProbeCompositePin(manifestUnit.manifest, input.activeCompositePin);
  if (!headMatches || !closeHeadMatches || !compositeMatches) return AUDIT_PROBE_STATUS.STALE;
  const changed = await input.pinChanges.changedPaths(runHead);
  const judged = [input.specPath, input.probePath, ...runJudgedPathsOf(run.events)];
  return changed !== undefined && !judged.some((path) => changed.has(path))
    ? AUDIT_PROBE_STATUS.VERIFIED
    : AUDIT_PROBE_STATUS.STALE;
}

async function evaluateProbeJournalRuns(
  runs: readonly SealedProbeRunEvents[],
  input: ProbeStandingInput,
): Promise<AuditProbeStatus> {
  const spxRuns = runs.filter((run) => driveModeOf(run.events) === VERIFY_DRIVE_MODE.SPX);
  if (spxRuns.length === 0) return AUDIT_PROBE_STATUS.CALLER_ONLY;

  let firstFailure: AuditProbeStatus | undefined;
  for (const run of spxRuns) {
    const status = await evaluateOneSpxProbeRun(run, input);
    if (status === AUDIT_PROBE_STATUS.VERIFIED) return status;
    firstFailure ??= status;
  }
  return firstFailure ?? AUDIT_PROBE_STATUS.MISSING;
}

async function evaluateCommittedProbeClaim(input: ProbeStandingInput): Promise<AuditProbeStatus> {
  const nodePath = `${ROOT_PREFIX}${input.nodeId}`;
  const read = readNodeStatus(join(input.productDir, nodePath), input.files);
  if (read?.shape !== NODE_STATUS_CLAIM_SHAPE.CURRENT) return AUDIT_PROBE_STATUS.MISSING;
  const probeKey = posix.relative(nodePath, input.probePath);
  const entry = read.claim[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.PROBE]?.[probeKey];
  if (entry === undefined) return AUDIT_PROBE_STATUS.MISSING;
  const verdict = entry[NODE_STATUS_CLAIM_FIELD.VERDICT];
  if (verdict === NODE_STATUS_EVIDENCE_OUTCOME.NOT_RUN) return AUDIT_PROBE_STATUS.NOT_RUN;
  if (verdict === NODE_STATUS_EVIDENCE_OUTCOME.FAILED) return AUDIT_PROBE_STATUS.FAILED;
  const compositePin = entry[NODE_STATUS_CLAIM_FIELD.COMPOSITE_PIN];
  if (compositePin === undefined) return AUDIT_PROBE_STATUS.CALLER_ONLY;
  if (!validateProbeManifest(compositePin).ok) return AUDIT_PROBE_STATUS.STALE;
  const commit = entry[NODE_STATUS_CLAIM_FIELD.COMMIT];
  if (commit === undefined || compositePin[PROBE_MANIFEST_FIELD.COMMIT_SHA] !== commit) {
    return AUDIT_PROBE_STATUS.STALE;
  }
  const runProvenance = entry[NODE_STATUS_CLAIM_FIELD.RUN]?.trim();
  if (runProvenance === undefined || runProvenance.length === 0) return AUDIT_PROBE_STATUS.MISSING;
  const readPaths = entry[NODE_STATUS_CLAIM_FIELD.READ];
  if (readPaths === undefined || !readPaths.includes(input.specPath) || !readPaths.includes(input.probePath)) {
    return AUDIT_PROBE_STATUS.STALE;
  }
  if (
    input.activeCompositePin !== undefined
    && !sameProbeCompositePin(compositePin, input.activeCompositePin)
  ) {
    return AUDIT_PROBE_STATUS.STALE;
  }
  const currency = await resultCurrency(NODE_STATUS_CLAIM_SECTION.PROBE, entry, input.pinChanges, probeKey);
  return currency === NODE_STATUS_CURRENCY.CURRENT ? AUDIT_PROBE_STATUS.VERIFIED : AUDIT_PROBE_STATUS.STALE;
}
