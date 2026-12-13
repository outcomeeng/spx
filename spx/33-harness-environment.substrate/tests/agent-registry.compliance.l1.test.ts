import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  AGENT_DECLARED_VARIABLES,
  AGENT_IDENTITY_KIND,
  AGENT_REGISTRY,
  type AgentModule,
  DEFAULT_METHODOLOGY_BUNDLE,
  defaultMethodologyBundleOf,
  REGISTERED_AGENT_IDS,
  REGISTERED_IDENTITY_VARIABLES,
  resolveAgentIdentity,
  selectMethodologyBundle,
} from "@/lib/agent-environment";
import {
  arbitrarySkippedHarnessCase,
  arbitraryViolatingAgentModule,
  arbitraryViolatingHarnessDriver,
  registryWithDefaultMarks,
} from "@testing/generators/agent-environment/agent-registry";
import {
  arbitraryIdentityEnvironmentCase,
  IDENTITY_CASE,
  IDENTITY_NON_MEMBER_STATES,
  identityVariableSubsets,
} from "@testing/generators/agent-environment/identity";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import {
  AGENT_REGISTRY_VIOLATION,
  agentRegistryFindings,
  evaluateDeclaredHarnessCompliance,
  HARNESS_CONTRACT_VIOLATION,
} from "@testing/harnesses/agent-environment/agent-registry";

describe("registry-lists-agents", () => {
  it("rejects an agent module the registry does not list", () => {
    fc.assert(
      fc.property(fc.constantFrom(...AGENT_REGISTRY), (agent) => {
        const unlisted: AgentModule = { ...agent };
        const findings = agentRegistryFindings(AGENT_REGISTRY, [...AGENT_REGISTRY, unlisted]);

        expect(findings).toEqual([{ agentModule: unlisted, violation: AGENT_REGISTRY_VIOLATION.UNLISTED }]);
      }),
    );
  });

  it("rejects each agent module that gets a declaration wrong", () => {
    fc.assert(
      fc.property(arbitraryViolatingAgentModule(), ({ registered, violating, violation }) => {
        const registry = AGENT_REGISTRY.map((entry) => (entry === registered ? violating : entry));

        expect(agentRegistryFindings(registry, registry)).toEqual([{ agentModule: violating, violation }]);
      }),
    );
  });
});

describe("one-default-bundle", () => {
  it("marks exactly one agent module's methodology bundle as the default", () => {
    const marked = AGENT_REGISTRY.filter((agent) => agent.defaultMethodologyBundle);

    expect(marked).toHaveLength(1);
    expect(marked[0].methodologyBundle).toBeDefined();
    expect(DEFAULT_METHODOLOGY_BUNDLE).toBe(marked[0].methodologyBundle);
  });

  it("yields no default methodology bundle for a registry that marks none or several", () => {
    const bundled = AGENT_REGISTRY.filter((agent) => agent.methodologyBundle !== undefined);

    expect(defaultMethodologyBundleOf(registryWithDefaultMarks([]))).toBeUndefined();
    expect(defaultMethodologyBundleOf(registryWithDefaultMarks(bundled))).toBeUndefined();
  });

  it("selects the default methodology bundle when two or more registered identity variables are non-empty", () => {
    const several = identityVariableSubsets().filter((members) => members.length > 1);

    fc.assert(
      fc.property(
        fc.constantFrom(...several).chain((members) =>
          fc.constantFrom(...IDENTITY_NON_MEMBER_STATES).chain((state) =>
            arbitraryIdentityEnvironmentCase(members, state)
          )
        ),
        (testCase) => {
          expect(testCase.identityCase).toBe(IDENTITY_CASE.SEVERAL);
          expect(selectMethodologyBundle(testCase.environment)).toBe(DEFAULT_METHODOLOGY_BUNDLE);
        },
      ),
    );
  });
});

describe("declared-harness-compliance", () => {
  it("verifies every registered coding-agent driver module in the registry with zero skipped harnesses", () => {
    expect(AGENT_REGISTRY.length).toBeGreaterThan(0);

    const report = evaluateDeclaredHarnessCompliance(AGENT_REGISTRY);

    expect(report.findings).toEqual([]);
    expect(report.skippedIds).toEqual([]);
    expect(report.declaredIds).toEqual(REGISTERED_AGENT_IDS);
    expect(report.verifiedIds).toEqual(REGISTERED_AGENT_IDS);
    expect(REGISTERED_IDENTITY_VARIABLES).toEqual(AGENT_REGISTRY.map((agent) => agent.identityVariable));

    for (const agent of AGENT_REGISTRY) {
      expect(AGENT_DECLARED_VARIABLES).toContain(agent.identityVariable);
      if (agent.home !== undefined) {
        expect(AGENT_DECLARED_VARIABLES).toContain(agent.home.variable);
      }
    }
  });

  it("resolves identity and methodology bundle for every registered coding-agent driver module", () => {
    fc.assert(
      fc.property(arbitraryDomainLiteral(), (sessionToken) => {
        const verifiedIds: string[] = [];

        for (const agent of AGENT_REGISTRY) {
          const env = { [agent.identityVariable]: sessionToken };
          const identity = resolveAgentIdentity(env);

          expect(identity).toEqual({
            kind: AGENT_IDENTITY_KIND.IDENTIFIED,
            agent,
            sessionId: sessionToken,
          });
          expect(selectMethodologyBundle(env)).toBe(agent.methodologyBundle);
          verifiedIds.push(agent.id);
        }

        expect(verifiedIds).toEqual(REGISTERED_AGENT_IDS);
      }),
    );
  });

  it("reports any registered harness that is skipped or violates its driver contract", () => {
    fc.assert(
      fc.property(arbitrarySkippedHarnessCase(), ({ omitted, remaining }) => {
        const report = evaluateDeclaredHarnessCompliance(AGENT_REGISTRY, remaining);

        expect(report.skippedIds).toEqual([omitted.id]);
        expect(report.verifiedIds).not.toContain(omitted.id);
      }),
    );

    fc.assert(
      fc.property(arbitraryViolatingHarnessDriver(), ({ registered, violating, violation }) => {
        const registry = AGENT_REGISTRY.map((entry) => (entry === registered ? violating : entry));
        const report = evaluateDeclaredHarnessCompliance(registry);

        expect(report.findings).toContainEqual({ agentId: violating.id, violation });
      }),
    );

    fc.assert(
      fc.property(fc.constantFrom(...AGENT_REGISTRY), (agent) => {
        const duplicate: AgentModule = { ...agent };
        const report = evaluateDeclaredHarnessCompliance([...AGENT_REGISTRY, duplicate]);

        expect(report.findings).toContainEqual({
          agentId: agent.id,
          violation: HARNESS_CONTRACT_VIOLATION.DUPLICATE_AGENT_ID,
        });
        expect(report.findings).toContainEqual({
          agentId: agent.id,
          violation: HARNESS_CONTRACT_VIOLATION.DUPLICATE_IDENTITY_VARIABLE,
        });
      }),
    );
  });
});
