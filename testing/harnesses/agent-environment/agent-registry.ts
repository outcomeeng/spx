/**
 * Agent registry checks: every agent module under the registry's `agents/` directory is listed by
 * the registry, and each declares its agent id, exactly one identity variable, its compact-stdout
 * default, and at most one methodology bundle.
 */
import { AGENT_LISTING_CONTAINER, type AgentModule } from "@/lib/agent-environment/agent-module";
import { METHODOLOGY_CODING_AGENTS } from "@/lib/methodology";

/** What a registry check finds wrong with one agent module. */
export const AGENT_REGISTRY_VIOLATION = {
  UNLISTED: "unlisted",
  AGENT_ID: "agent-id",
  IDENTITY_VARIABLE: "identity-variable",
  COMPACT_STDOUT_DEFAULT: "compact-stdout-default",
  METHODOLOGY_BUNDLE: "methodology-bundle",
} as const;

export type AgentRegistryViolation = (typeof AGENT_REGISTRY_VIOLATION)[keyof typeof AGENT_REGISTRY_VIOLATION];

export interface AgentRegistryFinding {
  readonly agentModule: unknown;
  readonly violation: AgentRegistryViolation;
}

/** What full driver-contract compliance finds wrong with a declared coding-agent module. */
export const HARNESS_CONTRACT_VIOLATION = {
  DUPLICATE_AGENT_ID: "duplicate-agent-id",
  DUPLICATE_IDENTITY_VARIABLE: "duplicate-identity-variable",
  PROCESS_NAME: "process-name",
  SCOPE_DECLARATION: "scope-declaration",
  INSTALLS_WITHOUT_HOME: "installs-without-home",
  PLUGIN_LISTING: "plugin-listing",
  MARKETPLACE_LISTING: "marketplace-listing",
} as const;

export type HarnessContractViolation = (typeof HARNESS_CONTRACT_VIOLATION)[keyof typeof HARNESS_CONTRACT_VIOLATION];

export interface HarnessContractFinding {
  readonly agentId: string;
  readonly violation: AgentRegistryViolation | HarnessContractViolation;
}

export interface DeclaredHarnessComplianceReport {
  readonly declaredIds: readonly string[];
  readonly verifiedIds: readonly string[];
  readonly skippedIds: readonly string[];
  readonly findings: readonly HarnessContractFinding[];
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonEmptyStringArray(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0 && value.every((entry) => isNonEmptyString(entry));
}

function field(agentModule: unknown, key: string): unknown {
  return typeof agentModule === "object" && agentModule !== null
    ? (agentModule as Record<string, unknown>)[key]
    : undefined;
}

function declarationViolations(agentModule: unknown): AgentRegistryViolation[] {
  const violations: AgentRegistryViolation[] = [];
  if (!isNonEmptyString(field(agentModule, "id"))) violations.push(AGENT_REGISTRY_VIOLATION.AGENT_ID);
  if (!isNonEmptyString(field(agentModule, "identityVariable"))) {
    violations.push(AGENT_REGISTRY_VIOLATION.IDENTITY_VARIABLE);
  }
  if (typeof field(agentModule, "compactStdoutDefault") !== "boolean") {
    violations.push(AGENT_REGISTRY_VIOLATION.COMPACT_STDOUT_DEFAULT);
  }
  const bundle = field(agentModule, "methodologyBundle");
  if (bundle !== undefined && !(METHODOLOGY_CODING_AGENTS as readonly unknown[]).includes(bundle)) {
    violations.push(AGENT_REGISTRY_VIOLATION.METHODOLOGY_BUNDLE);
  }
  return violations;
}

function isValidAgentListing(listing: unknown): boolean {
  const command = field(listing, "command");
  const container = field(listing, "container");
  if (!isNonEmptyString(field(command, "executable"))) return false;
  if (!isNonEmptyStringArray(field(command, "args"))) return false;
  if (!isNonEmptyStringArray(field(listing, "entryFields"))) return false;
  if (container === AGENT_LISTING_CONTAINER.ARRAY) return true;
  if (container === AGENT_LISTING_CONTAINER.PROPERTY) {
    return isNonEmptyString(field(listing, "property"));
  }
  return false;
}

function hasValidHome(agent: AgentModule): boolean {
  return agent.home !== undefined
    && isNonEmptyString(agent.home.variable)
    && isNonEmptyString(agent.home.userScopeDirectory);
}

function hasValidUserScope(agent: AgentModule): boolean {
  return agent.userScope !== undefined
    && isNonEmptyString(agent.userScope.configurationDirectory)
    && isNonEmptyString(agent.userScope.pluginDirectory);
}

function driverContractViolations(agent: AgentModule): HarnessContractViolation[] {
  const violations: HarnessContractViolation[] = [];
  if (!isNonEmptyString(agent.processName)) {
    violations.push(HARNESS_CONTRACT_VIOLATION.PROCESS_NAME);
  }
  const validHome = hasValidHome(agent);
  const validUserScope = hasValidUserScope(agent);
  if (!validHome && !validUserScope) {
    violations.push(HARNESS_CONTRACT_VIOLATION.SCOPE_DECLARATION);
  } else if (agent.installs && !validHome) {
    violations.push(HARNESS_CONTRACT_VIOLATION.INSTALLS_WITHOUT_HOME);
  }
  if (!isValidAgentListing(agent.pluginListing)) {
    violations.push(HARNESS_CONTRACT_VIOLATION.PLUGIN_LISTING);
  }
  if (agent.marketplaceListing !== undefined && !isValidAgentListing(agent.marketplaceListing)) {
    violations.push(HARNESS_CONTRACT_VIOLATION.MARKETPLACE_LISTING);
  }
  return violations;
}

function uniquenessViolations(registry: readonly AgentModule[]): HarnessContractFinding[] {
  const findings: HarnessContractFinding[] = [];
  const seenIds = new Set<string>();
  const seenVariables = new Set<string>();
  for (const agent of registry) {
    if (seenIds.has(agent.id)) {
      findings.push({ agentId: agent.id, violation: HARNESS_CONTRACT_VIOLATION.DUPLICATE_AGENT_ID });
    }
    seenIds.add(agent.id);
    if (seenVariables.has(agent.identityVariable)) {
      findings.push({ agentId: agent.id, violation: HARNESS_CONTRACT_VIOLATION.DUPLICATE_IDENTITY_VARIABLE });
    }
    seenVariables.add(agent.identityVariable);
  }
  return findings;
}

/**
 * Every violation among the agent modules: a module the registry does not list, and each
 * declaration a listed or unlisted module gets wrong.
 */
export function agentRegistryFindings(
  registry: readonly unknown[],
  agentModules: readonly unknown[],
): AgentRegistryFinding[] {
  const considered = [...new Set([...agentModules, ...registry])];
  return considered.flatMap((agentModule) => [
    ...(registry.includes(agentModule) ? [] : [{ agentModule, violation: AGENT_REGISTRY_VIOLATION.UNLISTED }]),
    ...declarationViolations(agentModule).map((violation) => ({ agentModule, violation })),
  ]);
}

/**
 * Evaluates driver-contract compliance across every declared coding-agent module in `registry`,
 * reporting which declared modules were verified, which were skipped, and any contract findings.
 */
export function evaluateDeclaredHarnessCompliance(
  registry: readonly AgentModule[],
  verifiedCandidates: readonly AgentModule[] = registry,
): DeclaredHarnessComplianceReport {
  const verifiedSet = new Set(verifiedCandidates);
  const declaredIds = registry.map((agent) => agent.id);
  const verifiedIds: string[] = [];
  const skippedIds: string[] = [];
  const findings: HarnessContractFinding[] = [...uniquenessViolations(registry)];

  for (const agent of registry) {
    if (!verifiedSet.has(agent)) {
      skippedIds.push(agent.id);
      continue;
    }
    verifiedIds.push(agent.id);
    for (const violation of declarationViolations(agent)) {
      findings.push({ agentId: agent.id, violation });
    }
    for (const violation of driverContractViolations(agent)) {
      findings.push({ agentId: agent.id, violation });
    }
  }

  return { declaredIds, verifiedIds, skippedIds, findings };
}
