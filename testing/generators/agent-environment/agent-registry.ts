/**
 * Agent registry fixtures.
 *
 * Construct agent modules that break one registry declaration each, from a registered agent
 * module, together with the violation the registry check reports for it.
 */
import * as fc from "fast-check";

import { AGENT_REGISTRY, type AgentModule, DEFAULT_METHODOLOGY_BUNDLE } from "@/lib/agent-environment";
import { AGENT_LISTING_CONTAINER } from "@/lib/agent-environment/agent-module";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import {
  AGENT_REGISTRY_VIOLATION,
  type AgentRegistryViolation,
  HARNESS_CONTRACT_VIOLATION,
  type HarnessContractViolation,
} from "@testing/harnesses/agent-environment/agent-registry";

export interface ViolatingAgentModule {
  readonly registered: AgentModule;
  readonly violating: unknown;
  readonly violation: AgentRegistryViolation;
}

export interface ViolatingHarnessDriver {
  readonly registered: AgentModule;
  readonly violating: AgentModule;
  readonly violation: HarnessContractViolation;
}

export interface SkippedHarnessCase {
  readonly omitted: AgentModule;
  readonly remaining: readonly AgentModule[];
}

const BLANK_VALUES = ["", " ", "\t"] as const;

function violatingModules(agent: AgentModule, word: string): readonly Omit<ViolatingAgentModule, "registered">[] {
  return [
    { violation: AGENT_REGISTRY_VIOLATION.AGENT_ID, violating: { ...agent, id: BLANK_VALUES[0] } },
    {
      violation: AGENT_REGISTRY_VIOLATION.IDENTITY_VARIABLE,
      violating: { ...agent, identityVariable: [agent.identityVariable, word] },
    },
    {
      violation: AGENT_REGISTRY_VIOLATION.IDENTITY_VARIABLE,
      violating: { ...agent, identityVariable: BLANK_VALUES[1] },
    },
    {
      violation: AGENT_REGISTRY_VIOLATION.COMPACT_STDOUT_DEFAULT,
      violating: { ...agent, compactStdoutDefault: String(agent.compactStdoutDefault) },
    },
    { violation: AGENT_REGISTRY_VIOLATION.METHODOLOGY_BUNDLE, violating: { ...agent, methodologyBundle: word } },
    {
      violation: AGENT_REGISTRY_VIOLATION.METHODOLOGY_BUNDLE,
      violating: { ...agent, methodologyBundle: [DEFAULT_METHODOLOGY_BUNDLE, DEFAULT_METHODOLOGY_BUNDLE] },
    },
  ];
}

function violatingDrivers(agent: AgentModule, word: string): readonly Omit<ViolatingHarnessDriver, "registered">[] {
  return [
    {
      violation: HARNESS_CONTRACT_VIOLATION.PROCESS_NAME,
      violating: { ...agent, processName: BLANK_VALUES[1] },
    },
    {
      violation: HARNESS_CONTRACT_VIOLATION.SCOPE_DECLARATION,
      violating: { ...agent, home: undefined, userScope: undefined },
    },
    {
      violation: HARNESS_CONTRACT_VIOLATION.INSTALLS_WITHOUT_HOME,
      violating: {
        ...agent,
        home: undefined,
        userScope: { configurationDirectory: word, pluginDirectory: word },
        installs: true,
      },
    },
    {
      violation: HARNESS_CONTRACT_VIOLATION.PLUGIN_LISTING,
      violating: {
        ...agent,
        pluginListing: { ...agent.pluginListing, entryFields: [] },
      },
    },
    {
      violation: HARNESS_CONTRACT_VIOLATION.PLUGIN_LISTING,
      violating: {
        ...agent,
        pluginListing: {
          ...agent.pluginListing,
          container: AGENT_LISTING_CONTAINER.PROPERTY,
          property: BLANK_VALUES[0],
        },
      },
    },
    {
      violation: HARNESS_CONTRACT_VIOLATION.MARKETPLACE_LISTING,
      violating: {
        ...agent,
        marketplaceListing: {
          command: { executable: BLANK_VALUES[0], args: [word] },
          container: AGENT_LISTING_CONTAINER.ARRAY,
          entryFields: [word],
        },
      },
    },
  ];
}

/** A registered agent module and a copy of it that breaks exactly one registry declaration. */
export function arbitraryViolatingAgentModule(): fc.Arbitrary<ViolatingAgentModule> {
  return fc
    .tuple(fc.constantFrom(...AGENT_REGISTRY), arbitraryDomainLiteral())
    .chain(([registered, word]) =>
      fc.constantFrom(...violatingModules(registered, word)).map((built) => ({ registered, ...built }))
    );
}

/** A registered agent module and a copy of it that breaks exactly one harness driver contract rule. */
export function arbitraryViolatingHarnessDriver(): fc.Arbitrary<ViolatingHarnessDriver> {
  return fc
    .tuple(fc.constantFrom(...AGENT_REGISTRY), arbitraryDomainLiteral())
    .chain(([registered, word]) =>
      fc.constantFrom(...violatingDrivers(registered, word)).map((built) => ({ registered, ...built }))
    );
}

/** A registered agent module omitted from the verified candidate set, and the remaining registered modules. */
export function arbitrarySkippedHarnessCase(): fc.Arbitrary<SkippedHarnessCase> {
  return fc.constantFrom(...AGENT_REGISTRY).map((omitted) => ({
    omitted,
    remaining: AGENT_REGISTRY.filter((entry) => entry !== omitted),
  }));
}

/** The registry with the default-bundle mark carried by exactly the given agent modules. */
export function registryWithDefaultMarks(marked: readonly AgentModule[]): AgentModule[] {
  return AGENT_REGISTRY.map((agent) => ({ ...agent, defaultMethodologyBundle: marked.includes(agent) }));
}
