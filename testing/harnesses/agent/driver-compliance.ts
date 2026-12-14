/**
 * Driver-contract compliance evaluator and pure transcript builders for the agent domain.
 * Exercises every registered coding-agent harness driver declaring resume or search support
 * without skipping any declared harness.
 *
 * @module harnesses/agent/driver-compliance
 */

import { join, resolve } from "node:path";

import {
  AGENT_HOME_ENV,
  type AgentHomeDirs,
  agentHomeDirsFromHomeDir,
  resolveAgentHomeDirs,
} from "@/domains/agent/home";
import {
  AGENT_RESUME_SCOPE,
  AGENT_SEARCH_SESSION_KINDS,
  AGENT_SESSION_JSON_FIELDS,
  AGENT_SESSION_KIND,
  AGENT_SESSION_ROW_TYPE,
  AGENT_SESSION_STORE,
  type AgentSearchSessionKind,
  type AgentSessionKind,
  CODEX_SESSION_ORIGINATOR,
  compareAgentSessionText,
} from "@/domains/agent/protocol";
import {
  AGENT_RESUME_ADAPTER_REGISTRY,
  type AgentResumeCandidate,
  type AgentResumeLaunchCommand,
  type AgentResumeSessionFileSystem,
  agentSessionJsonlName,
  branchResumeScope,
  buildAgentResumeLaunchCommand,
  claudeCodeSessionStoreDir,
  claudeProjectDirName,
  codexSessionStoreDir,
  discoverAgentResumeCandidates,
  piSessionStoreDir,
  worktreeResumeScope,
} from "@/domains/agent/resume";
import {
  type AgentSearchFileSystem,
  agentSearchQueryFromOptions,
  type AgentSearchResult,
  pickupIdSearchLiteral,
  searchAgentSessions,
  type TranscriptLocator,
} from "@/domains/agent/search";
import { AGENT_REGISTRY, type AgentModule } from "@/lib/agent-environment";

const CODEX_SESSION_DATE_PARTS = ["2026", "06", "27"] as const;

export const AGENT_DOMAIN_COMPLIANCE_VIOLATION = {
  MISSING_REGISTRY_HOME_ENV: "missing-registry-home-env",
  MISSING_REGISTRY_DEFAULT_DIR: "missing-registry-default-dir",
  MISSING_RESUME_ADAPTER: "missing-resume-adapter",
  MISSING_SEARCH_ADAPTER: "missing-search-adapter",
  RESUME_WORKTREE_MISSING: "resume-worktree-missing",
  RESUME_OUTSIDE_LEAKED: "resume-outside-leaked",
  RESUME_LAUNCH_INVALID: "resume-launch-invalid",
  RESUME_BRANCH_MISMATCH: "resume-branch-mismatch",
  SEARCH_DEFAULT_MISSING: "search-default-missing",
  SEARCH_AGENT_FILTER_MISSING: "search-agent-filter-missing",
  SEARCH_PICKUP_MISSING: "search-pickup-missing",
  SEARCH_CONTAINS_MISSING: "search-contains-missing",
  SEARCH_SESSION_ID_MISSING: "search-session-id-missing",
  SEARCH_BRANCH_WORKTREE_MISSING: "search-branch-worktree-missing",
} as const;

export type AgentDomainComplianceViolation =
  (typeof AGENT_DOMAIN_COMPLIANCE_VIOLATION)[keyof typeof AGENT_DOMAIN_COMPLIANCE_VIOLATION];

export interface AgentDomainComplianceFinding {
  readonly driver: string;
  readonly violation: AgentDomainComplianceViolation;
}

export interface AgentDomainDriverExerciseInput {
  readonly nowMs: number;
  readonly defaultHome: string;
  readonly configuredHomeDirs: AgentHomeDirs;
  readonly worktreeRoot: string;
  readonly insideCwd: string;
  readonly outsideCwd: string;
  readonly branch: string;
  readonly pickupId: string;
  readonly contentNeedle: string;
  readonly insideSessionIds: Readonly<Record<AgentSessionKind, string>>;
  readonly outsideSessionIds: Readonly<Record<AgentSessionKind, string>>;
}

export interface AgentDomainDriverObservation {
  readonly kind: AgentSessionKind;
  readonly supportsBranchResume: boolean;
  readonly worktreeCandidates: readonly AgentResumeCandidate[];
  readonly branchCandidates: readonly AgentResumeCandidate[];
  readonly launchCommand: AgentResumeLaunchCommand | undefined;
  readonly defaultSearchResults: readonly AgentSearchResult[];
  readonly agentSearchResults: readonly AgentSearchResult[];
  readonly pickupSearchResults: readonly AgentSearchResult[];
  readonly containsSearchResults: readonly AgentSearchResult[];
  readonly sessionIdSearchResults: readonly AgentSearchResult[];
  readonly branchWorktreeSearchResults: readonly AgentSearchResult[];
}

export interface AgentDomainComplianceReport {
  readonly declaredResumeKinds: readonly AgentSessionKind[];
  readonly verifiedResumeKinds: readonly AgentSessionKind[];
  readonly skippedResumeKinds: readonly AgentSessionKind[];
  readonly declaredSearchKinds: readonly AgentSearchSessionKind[];
  readonly verifiedSearchKinds: readonly AgentSearchSessionKind[];
  readonly skippedSearchKinds: readonly AgentSearchSessionKind[];
  readonly registryStoreAgentIds: readonly string[];
  readonly verifiedRegistryStoreAgentIds: readonly string[];
  readonly skippedRegistryStoreAgentIds: readonly string[];
  readonly findings: readonly AgentDomainComplianceFinding[];
  readonly observations: readonly AgentDomainDriverObservation[];
}

export interface PureTranscriptInput {
  readonly kind: AgentSessionKind;
  readonly sessionId: string;
  readonly cwd: string;
  readonly timestamp: string;
  readonly branch?: string;
  readonly extraLines?: readonly string[];
}

/** Builds a minimal valid JSONL transcript for the given agent session kind without test-runner imports. */
export function buildAgentDriverTranscript(input: PureTranscriptInput): string {
  const rows: string[] = [];
  switch (input.kind) {
    case AGENT_SESSION_KIND.CODEX: {
      const payload: Record<string, unknown> = {
        [AGENT_SESSION_JSON_FIELDS.ID]: input.sessionId,
        [AGENT_SESSION_JSON_FIELDS.CWD]: input.cwd,
        [AGENT_SESSION_JSON_FIELDS.ORIGINATOR]: CODEX_SESSION_ORIGINATOR.CLI,
        ...(input.branch === undefined ? {} : { [AGENT_SESSION_JSON_FIELDS.GIT]: { branch: input.branch } }),
      };
      rows.push(
        JSON.stringify({
          [AGENT_SESSION_JSON_FIELDS.TIMESTAMP]: input.timestamp,
          [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_SESSION_ROW_TYPE.CODEX_SESSION_META,
          [AGENT_SESSION_JSON_FIELDS.PAYLOAD]: payload,
        }),
      );
      break;
    }
    case AGENT_SESSION_KIND.CLAUDE_CODE: {
      rows.push(
        JSON.stringify({
          [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_SESSION_ROW_TYPE.CLAUDE_USER,
          [AGENT_SESSION_JSON_FIELDS.SESSION_ID_CAMEL]: input.sessionId,
          [AGENT_SESSION_JSON_FIELDS.CWD]: input.cwd,
          [AGENT_SESSION_JSON_FIELDS.TIMESTAMP]: input.timestamp,
          ...(input.branch === undefined ? {} : { [AGENT_SESSION_JSON_FIELDS.GIT_BRANCH]: input.branch }),
        }),
      );
      break;
    }
    case AGENT_SESSION_KIND.PI: {
      rows.push(
        JSON.stringify({
          [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_SESSION_ROW_TYPE.PI_SESSION,
          [AGENT_SESSION_JSON_FIELDS.VERSION]: AGENT_SESSION_STORE.PI_SESSION_VERSION,
          [AGENT_SESSION_JSON_FIELDS.ID]: input.sessionId,
          [AGENT_SESSION_JSON_FIELDS.TIMESTAMP]: input.timestamp,
          [AGENT_SESSION_JSON_FIELDS.CWD]: input.cwd,
        }),
      );
      break;
    }
  }
  for (const line of input.extraLines ?? []) {
    rows.push(line);
  }
  return `${rows.join("\n")}\n`;
}

/** Resolves the native transcript path for one driver inside the provided resolved home directories. */
export function agentDriverTranscriptPath(
  homes: AgentHomeDirs,
  kind: AgentSessionKind,
  cwd: string,
  sessionId: string,
): string {
  const fileName = agentSessionJsonlName(sessionId);
  switch (kind) {
    case AGENT_SESSION_KIND.CODEX:
      return resolve(codexSessionStoreDir(homes.codex), ...CODEX_SESSION_DATE_PARTS, fileName);
    case AGENT_SESSION_KIND.CLAUDE_CODE:
      return resolve(claudeCodeSessionStoreDir(homes.claudeCode), claudeProjectDirName(cwd), fileName);
    case AGENT_SESSION_KIND.PI:
      return resolve(piSessionStoreDir(homes.piAgent, homes.piSessions), fileName);
  }
}

/** Formats a marker JSONL row carrying both a pickup marker and a content needle. */
export function agentMarkerTranscriptLine(timestamp: string, pickupId: string, contentNeedle: string): string {
  return JSON.stringify({
    [AGENT_SESSION_JSON_FIELDS.TIMESTAMP]: timestamp,
    [AGENT_SESSION_JSON_FIELDS.TYPE]: AGENT_SESSION_ROW_TYPE.CLAUDE_ASSISTANT,
    [AGENT_SESSION_JSON_FIELDS.MESSAGE]: `${pickupIdSearchLiteral(pickupId)} ${contentNeedle}`,
  });
}

/** All resume-capable driver kinds declared by the static resume adapter registry. */
export function declaredResumeDriverKinds(): readonly AgentSessionKind[] {
  return Object.keys(AGENT_RESUME_ADAPTER_REGISTRY) as AgentSessionKind[];
}

/** All coding-agent registry modules that declare a native session store. */
export function declaredRegistryStoreAgents(registry: readonly AgentModule[] = AGENT_REGISTRY): readonly AgentModule[] {
  return registry.filter((agent) => agent.sessionStore !== undefined);
}

interface StoredFileEntry {
  readonly content: string;
  readonly mtimeMs: number;
}

class PureInMemoryAgentStore implements AgentResumeSessionFileSystem, AgentSearchFileSystem, TranscriptLocator {
  private readonly files = new Map<string, StoredFileEntry>();

  write(path: string, content: string, mtimeMs: number): void {
    this.files.set(resolve(path), { content, mtimeMs });
  }

  async readDir(dirPath: string) {
    const normalizedRoot = resolve(dirPath);
    const prefix = normalizedRoot.endsWith("/") ? normalizedRoot : `${normalizedRoot}/`;
    const children = new Map<string, { isDirectory: boolean; isFile: boolean }>();
    for (const filePath of this.files.keys()) {
      if (!filePath.startsWith(prefix)) continue;
      const remainder = filePath.slice(prefix.length);
      const slashIndex = remainder.indexOf("/");
      if (slashIndex === -1) {
        children.set(remainder, { isDirectory: false, isFile: true });
      } else {
        const dirName = remainder.slice(0, slashIndex);
        children.set(dirName, { isDirectory: true, isFile: false });
      }
    }
    return [...children.entries()]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([name, flags]) => ({ name, ...flags }));
  }

  async readHead(filePath: string, maxBytes: number): Promise<string> {
    const entry = this.requireFile(filePath);
    return Buffer.from(entry.content, AGENT_SESSION_STORE.TEXT_ENCODING)
      .subarray(0, maxBytes)
      .toString(AGENT_SESSION_STORE.TEXT_ENCODING);
  }

  async readTail(filePath: string, maxBytes: number): Promise<string> {
    const entry = this.requireFile(filePath);
    const buf = Buffer.from(entry.content, AGENT_SESSION_STORE.TEXT_ENCODING);
    const start = Math.max(0, buf.length - maxBytes);
    return buf.subarray(start).toString(AGENT_SESSION_STORE.TEXT_ENCODING);
  }

  async readText(filePath: string): Promise<string> {
    return this.requireFile(filePath).content;
  }

  async stat(filePath: string) {
    return { mtimeMs: this.requireFile(filePath).mtimeMs };
  }

  async locate(roots: readonly string[], needle: string): Promise<readonly string[]> {
    const resolvedRoots = roots.map((root) => {
      const normalized = resolve(root);
      return normalized.endsWith("/") ? normalized : `${normalized}/`;
    });
    const matched: string[] = [];
    for (const [filePath, entry] of this.files.entries()) {
      if (!filePath.endsWith(AGENT_SESSION_STORE.JSONL_EXTENSION)) continue;
      if (!resolvedRoots.some((root) => filePath.startsWith(root))) continue;
      if (entry.content.includes(needle)) {
        matched.push(filePath);
      }
    }
    return matched.sort(compareAgentSessionText);
  }

  private requireFile(filePath: string): StoredFileEntry {
    const entry = this.files.get(resolve(filePath));
    if (entry === undefined) {
      throw new Error(`missing in-memory transcript: ${filePath}`);
    }
    return entry;
  }
}

function checkRegistryStoreHomeAlignment(
  agent: AgentModule,
  defaultHome: string,
  configuredHome: string,
): AgentDomainComplianceFinding[] {
  const findings: AgentDomainComplianceFinding[] = [];
  if (agent.home === undefined) {
    findings.push({
      driver: agent.id,
      violation: AGENT_DOMAIN_COMPLIANCE_VIOLATION.MISSING_REGISTRY_HOME_ENV,
    });
    return findings;
  }
  const declaredHomeVars = new Set<string>(Object.values(AGENT_HOME_ENV));
  if (!declaredHomeVars.has(agent.home.variable)) {
    findings.push({
      driver: agent.id,
      violation: AGENT_DOMAIN_COMPLIANCE_VIOLATION.MISSING_REGISTRY_HOME_ENV,
    });
  }
  const resolvedOverride = resolveAgentHomeDirs(
    { [agent.home.variable]: configuredHome },
    { homeDir: () => defaultHome },
  );
  const overrideValues = new Set<string>(Object.values(resolvedOverride));
  if (!overrideValues.has(configuredHome)) {
    findings.push({
      driver: agent.id,
      violation: AGENT_DOMAIN_COMPLIANCE_VIOLATION.MISSING_REGISTRY_HOME_ENV,
    });
  }
  const defaults = agentHomeDirsFromHomeDir(defaultHome);
  const expectedDefaultDir = resolve(defaultHome, agent.home.userScopeDirectory);
  if (!Object.values(defaults).includes(expectedDefaultDir)) {
    findings.push({
      driver: agent.id,
      violation: AGENT_DOMAIN_COMPLIANCE_VIOLATION.MISSING_REGISTRY_DEFAULT_DIR,
    });
  }
  return findings;
}

export interface AgentDomainComplianceOptions {
  readonly exercisedResumeKinds?: readonly AgentSessionKind[];
  readonly exercisedSearchKinds?: readonly AgentSearchSessionKind[];
  readonly exercisedRegistryStoreAgentIds?: readonly string[];
}

function populateDriverComplianceStore(
  store: PureInMemoryAgentStore,
  input: AgentDomainDriverExerciseInput,
  declaredResumeKinds: readonly AgentSessionKind[],
): void {
  const timestamp = new Date(input.nowMs).toISOString();
  const markerLine = agentMarkerTranscriptLine(timestamp, input.pickupId, input.contentNeedle);

  for (const kind of declaredResumeKinds) {
    const insideId = input.insideSessionIds[kind];
    const outsideId = input.outsideSessionIds[kind];
    store.write(
      agentDriverTranscriptPath(input.configuredHomeDirs, kind, input.insideCwd, insideId),
      buildAgentDriverTranscript({
        kind,
        sessionId: insideId,
        cwd: input.insideCwd,
        timestamp,
        branch: input.branch,
        extraLines: [markerLine],
      }),
      input.nowMs,
    );
    store.write(
      agentDriverTranscriptPath(input.configuredHomeDirs, kind, input.outsideCwd, outsideId),
      buildAgentDriverTranscript({
        kind,
        sessionId: outsideId,
        cwd: input.outsideCwd,
        timestamp,
        extraLines: [markerLine],
      }),
      input.nowMs,
    );
  }
}

function collectResumeComplianceFindings(
  kind: AgentSessionKind,
  input: AgentDomainDriverExerciseInput,
  supportsBranchResume: boolean,
  worktreeCandidates: readonly AgentResumeCandidate[],
  branchCandidates: readonly AgentResumeCandidate[],
  launchCommand: AgentResumeLaunchCommand | undefined,
): AgentDomainComplianceFinding[] {
  const findings: AgentDomainComplianceFinding[] = [];
  const insideId = input.insideSessionIds[kind];
  const outsideId = input.outsideSessionIds[kind];

  if (!worktreeCandidates.some((candidate) => candidate.sessionId === insideId)) {
    findings.push({ driver: kind, violation: AGENT_DOMAIN_COMPLIANCE_VIOLATION.RESUME_WORKTREE_MISSING });
  }
  if (worktreeCandidates.some((candidate) => candidate.sessionId === outsideId)) {
    findings.push({ driver: kind, violation: AGENT_DOMAIN_COMPLIANCE_VIOLATION.RESUME_OUTSIDE_LEAKED });
  }
  if (!isValidLaunchCommand(launchCommand, input.insideCwd)) {
    findings.push({ driver: kind, violation: AGENT_DOMAIN_COMPLIANCE_VIOLATION.RESUME_LAUNCH_INVALID });
  }
  const hasBranchCandidate = branchCandidates.some((candidate) => candidate.sessionId === insideId);
  if (supportsBranchResume !== hasBranchCandidate) {
    findings.push({ driver: kind, violation: AGENT_DOMAIN_COMPLIANCE_VIOLATION.RESUME_BRANCH_MISMATCH });
  }
  return findings;
}

function isValidLaunchCommand(command: AgentResumeLaunchCommand | undefined, expectedCwd: string): boolean {
  return command !== undefined
    && command.command.trim().length > 0
    && command.args.length > 0
    && command.cwd === expectedCwd;
}

interface SearchObservationInputs {
  readonly kind: AgentSessionKind;
  readonly insideId: string;
  readonly defaultSearchResults: readonly AgentSearchResult[];
  readonly agentSearchResults: readonly AgentSearchResult[];
  readonly pickupSearchResults: readonly AgentSearchResult[];
  readonly containsSearchResults: readonly AgentSearchResult[];
  readonly sessionIdSearchResults: readonly AgentSearchResult[];
  readonly branchWorktreeSearchResults: readonly AgentSearchResult[];
}

function collectSearchComplianceFindings(input: SearchObservationInputs): AgentDomainComplianceFinding[] {
  const checks: readonly (readonly [boolean, AgentDomainComplianceViolation])[] = [
    [
      input.defaultSearchResults.some((result) => result.sessionId === input.insideId),
      AGENT_DOMAIN_COMPLIANCE_VIOLATION.SEARCH_DEFAULT_MISSING,
    ],
    [
      input.agentSearchResults.some((result) => result.agent === input.kind && result.sessionId === input.insideId),
      AGENT_DOMAIN_COMPLIANCE_VIOLATION.SEARCH_AGENT_FILTER_MISSING,
    ],
    [
      input.pickupSearchResults.some((result) => result.sessionId === input.insideId),
      AGENT_DOMAIN_COMPLIANCE_VIOLATION.SEARCH_PICKUP_MISSING,
    ],
    [
      input.containsSearchResults.some((result) => result.sessionId === input.insideId),
      AGENT_DOMAIN_COMPLIANCE_VIOLATION.SEARCH_CONTAINS_MISSING,
    ],
    [
      input.sessionIdSearchResults.some((result) => result.agent === input.kind && result.sessionId === input.insideId),
      AGENT_DOMAIN_COMPLIANCE_VIOLATION.SEARCH_SESSION_ID_MISSING,
    ],
    [
      input.branchWorktreeSearchResults.some((result) => result.sessionId === input.insideId),
      AGENT_DOMAIN_COMPLIANCE_VIOLATION.SEARCH_BRANCH_WORKTREE_MISSING,
    ],
  ];
  return checks
    .filter(([passed]) => !passed)
    .map(([, violation]) => ({ driver: input.kind, violation }));
}

function collectRegistryStoreFindings(
  agents: readonly AgentModule[],
  exercisedIds: ReadonlySet<string>,
  input: AgentDomainDriverExerciseInput,
): AgentDomainComplianceFinding[] {
  const findings: AgentDomainComplianceFinding[] = [];
  for (const agent of agents) {
    if (!exercisedIds.has(agent.id)) continue;
    const configuredProbeDir = join(input.configuredHomeDirs.codex, agent.id);
    findings.push(...checkRegistryStoreHomeAlignment(agent, input.defaultHome, configuredProbeDir));
  }
  return findings;
}

/**
 * Evaluates agent-domain compliance across every declared resume and search harness driver and
 * every `AGENT_REGISTRY` driver declaring a native session store, reporting any skipped harness
 * or contract finding.
 */
export async function evaluateAgentDomainHarnessCompliance(
  input: AgentDomainDriverExerciseInput,
  options: AgentDomainComplianceOptions = {},
): Promise<AgentDomainComplianceReport> {
  const declaredResumeKinds = declaredResumeDriverKinds();
  const declaredSearchKinds = [...AGENT_SEARCH_SESSION_KINDS];
  const registryStoreAgents = declaredRegistryStoreAgents();
  const registryStoreAgentIds = registryStoreAgents.map((agent) => agent.id);

  const exercisedResumeSet = new Set(options.exercisedResumeKinds ?? declaredResumeKinds);
  const exercisedSearchSet = new Set(options.exercisedSearchKinds ?? declaredSearchKinds);
  const exercisedRegistrySet = new Set(options.exercisedRegistryStoreAgentIds ?? registryStoreAgentIds);

  const findings: AgentDomainComplianceFinding[] = collectRegistryStoreFindings(
    registryStoreAgents,
    exercisedRegistrySet,
    input,
  );

  const store = new PureInMemoryAgentStore();
  populateDriverComplianceStore(store, input, declaredResumeKinds);

  const [allWorktreeResume, allBranchResume] = await Promise.all([
    discoverAgentResumeCandidates({
      invocationDir: input.insideCwd,
      agentHomeDirs: input.configuredHomeDirs,
      nowMs: input.nowMs,
      scope: worktreeResumeScope(),
      fs: store,
      resolveWorktreeRoot: async () => input.worktreeRoot,
    }),
    discoverAgentResumeCandidates({
      invocationDir: input.insideCwd,
      agentHomeDirs: input.configuredHomeDirs,
      nowMs: input.nowMs,
      scope: branchResumeScope(input.branch),
      fs: store,
      resolveWorktreeRoot: async () => input.worktreeRoot,
    }),
  ]);

  const baseSearchOptions = {
    agentHomeDirs: input.configuredHomeDirs,
    nowMs: input.nowMs,
    productScopeRoot: input.worktreeRoot,
    fs: store,
    locator: store,
  };
  const [allDefaultSearch, allPickupSearch, allContainsSearch, allBranchWorktreeSearch] = await Promise.all([
    searchAgentSessions({ ...baseSearchOptions, query: agentSearchQueryFromOptions({}) }),
    searchAgentSessions({ ...baseSearchOptions, query: agentSearchQueryFromOptions({ pickupId: input.pickupId }) }),
    searchAgentSessions({
      ...baseSearchOptions,
      query: agentSearchQueryFromOptions({ contains: input.contentNeedle }),
    }),
    searchAgentSessions({
      ...baseSearchOptions,
      branchAssociatedWorktreeRoots: [input.worktreeRoot],
      query: agentSearchQueryFromOptions({ branch: input.branch }),
    }),
  ]);

  const observations: AgentDomainDriverObservation[] = [];
  for (const kind of declaredResumeKinds) {
    const supportsBranchResume = AGENT_RESUME_ADAPTER_REGISTRY[kind].scopes.includes(AGENT_RESUME_SCOPE.BRANCH);
    const insideId = input.insideSessionIds[kind];
    const worktreeCandidates = allWorktreeResume.filter((candidate) => candidate.agent === kind);
    const branchCandidates = allBranchResume.filter((candidate) => candidate.agent === kind);
    const matchingCandidate = worktreeCandidates.find((candidate) => candidate.sessionId === insideId);
    const launchCommand = matchingCandidate === undefined
      ? undefined
      : buildAgentResumeLaunchCommand(matchingCandidate);

    if (exercisedResumeSet.has(kind)) {
      findings.push(
        ...collectResumeComplianceFindings(
          kind,
          input,
          supportsBranchResume,
          worktreeCandidates,
          branchCandidates,
          launchCommand,
        ),
      );
    }

    const defaultSearchResults = allDefaultSearch.filter((result) => result.agent === kind);
    const [agentSearchResults, sessionIdSearchResults] = await Promise.all([
      searchAgentSessions({ ...baseSearchOptions, query: agentSearchQueryFromOptions({ agent: kind }) }),
      searchAgentSessions({ ...baseSearchOptions, query: agentSearchQueryFromOptions({ sessionId: insideId }) }),
    ]);
    const pickupSearchResults = allPickupSearch.filter((result) => result.agent === kind);
    const containsSearchResults = allContainsSearch.filter((result) => result.agent === kind);
    const branchWorktreeSearchResults = allBranchWorktreeSearch.filter((result) => result.agent === kind);

    if (exercisedSearchSet.has(kind)) {
      findings.push(
        ...collectSearchComplianceFindings({
          kind,
          insideId,
          defaultSearchResults,
          agentSearchResults,
          pickupSearchResults,
          containsSearchResults,
          sessionIdSearchResults,
          branchWorktreeSearchResults,
        }),
      );
    }

    observations.push({
      kind,
      supportsBranchResume,
      worktreeCandidates,
      branchCandidates,
      launchCommand,
      defaultSearchResults,
      agentSearchResults,
      pickupSearchResults,
      containsSearchResults,
      sessionIdSearchResults,
      branchWorktreeSearchResults,
    });
  }

  return {
    declaredResumeKinds,
    verifiedResumeKinds: declaredResumeKinds.filter((kind) => exercisedResumeSet.has(kind)),
    skippedResumeKinds: declaredResumeKinds.filter((kind) => !exercisedResumeSet.has(kind)),
    declaredSearchKinds,
    verifiedSearchKinds: declaredSearchKinds.filter((kind) => exercisedSearchSet.has(kind)),
    skippedSearchKinds: declaredSearchKinds.filter((kind) => !exercisedSearchSet.has(kind)),
    registryStoreAgentIds,
    verifiedRegistryStoreAgentIds: registryStoreAgentIds.filter((id) => exercisedRegistrySet.has(id)),
    skippedRegistryStoreAgentIds: registryStoreAgentIds.filter((id) => !exercisedRegistrySet.has(id)),
    findings,
    observations,
  };
}
