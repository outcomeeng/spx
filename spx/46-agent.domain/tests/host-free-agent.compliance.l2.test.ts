import { describe, expect, it } from "vitest";

import { AGENT_SEARCH_SESSION_KINDS, AGENT_SESSION_KIND, type AgentSessionKind } from "@/domains/agent/protocol";
import {
  arbitraryAgentBranch,
  arbitraryAgentSessionId,
  sampleAgentResumeValue,
} from "@testing/generators/agent/resume";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { declaredResumeDriverKinds } from "@testing/harnesses/agent/driver-compliance";
import { type AgentHostFreeScenarioInput, runAgentInHostFreeEnvironment } from "@testing/harnesses/agent/host-free-env";

function sampleHostFreeScenario(): AgentHostFreeScenarioInput {
  const sampleIds = (baseSeed: number): Record<AgentSessionKind, string> => ({
    [AGENT_SESSION_KIND.CODEX]: sampleAgentResumeValue(arbitraryAgentSessionId(), baseSeed),
    [AGENT_SESSION_KIND.CLAUDE_CODE]: sampleAgentResumeValue(arbitraryAgentSessionId(), baseSeed + 1),
    [AGENT_SESSION_KIND.PI]: sampleAgentResumeValue(arbitraryAgentSessionId(), baseSeed + 2),
  });
  return {
    branch: sampleAgentResumeValue(arbitraryAgentBranch(), 720),
    pickupId: sampleAgentResumeValue(arbitraryDomainLiteral(), 721),
    contentNeedle: sampleAgentResumeValue(arbitraryDomainLiteral(), 722),
    insideSessionIds: sampleIds(723),
    outsideSessionIds: sampleIds(726),
    defaultInsideSessionIds: sampleIds(729),
  };
}

describe("host-free-agent-execution", () => {
  it("executes resume and search coordination with empty PATH and no host multiplexer environment variables", async () => {
    const scenario = sampleHostFreeScenario();
    const execution = await runAgentInHostFreeEnvironment(scenario);

    expect(execution.exitCode).toBe(0);
    expect(execution.result).toBeDefined();
    if (execution.result === undefined) return;

    const declaredResumeKinds = declaredResumeDriverKinds();
    const expectedConfiguredIds = declaredResumeKinds.map((kind) => scenario.insideSessionIds[kind]);
    const expectedDefaultIds = declaredResumeKinds.map((kind) => scenario.defaultInsideSessionIds[kind]);
    const excludedOutsideIds = declaredResumeKinds.map((kind) => scenario.outsideSessionIds[kind]);

    expect(execution.result.pathEntries).toEqual([]);
    expect(execution.result.multiplexerBinariesOnPath).toEqual([]);
    expect(execution.result.multiplexerEnvVarsPresent).toEqual([]);

    for (const id of expectedConfiguredIds) {
      expect(execution.result.configuredResumeSessionIds).toContain(id);
      expect(execution.result.configuredDefaultSearchSessionIds).toContain(id);
      expect(execution.result.configuredPickupSearchSessionIds).toContain(id);
      expect(execution.result.configuredContainsSearchSessionIds).toContain(id);
      expect(execution.result.defaultResumeSessionIds).not.toContain(id);
    }
    for (const id of expectedDefaultIds) {
      expect(execution.result.defaultResumeSessionIds).toContain(id);
      expect(execution.result.configuredResumeSessionIds).not.toContain(id);
    }
    for (const id of excludedOutsideIds) {
      expect(execution.result.configuredResumeSessionIds).not.toContain(id);
      expect(execution.result.configuredDefaultSearchSessionIds).not.toContain(id);
      expect(execution.result.configuredPickupSearchSessionIds).not.toContain(id);
      expect(execution.result.configuredContainsSearchSessionIds).not.toContain(id);
    }
    for (const kind of AGENT_SEARCH_SESSION_KINDS) {
      expect(execution.result.configuredPerAgentSearchSessionIds[kind]).toEqual([scenario.insideSessionIds[kind]]);
    }

    expect(execution.result.complianceSummary.findingCount).toBe(0);
    expect(execution.result.complianceSummary.skippedResumeKinds).toEqual([]);
    expect(execution.result.complianceSummary.skippedSearchKinds).toEqual([]);
    expect(execution.result.complianceSummary.verifiedResumeKinds).toEqual([...declaredResumeKinds]);
    expect(execution.result.complianceSummary.verifiedSearchKinds).toEqual([...AGENT_SEARCH_SESSION_KINDS]);
  });
});
