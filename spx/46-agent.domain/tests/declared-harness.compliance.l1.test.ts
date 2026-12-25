import { describe, expect, it } from "vitest";

import {
  AGENT_SEARCH_MATCH_REASON,
  AGENT_SEARCH_SESSION_KINDS,
  AGENT_SESSION_KIND,
  type AgentSessionKind,
} from "@/domains/agent/protocol";
import {
  arbitraryAgentBranch,
  arbitraryAgentResumeNowMs,
  arbitraryAgentSessionCwd,
  arbitraryAgentSessionId,
  arbitraryAgentWorktreeRoot,
  sampleAgentResumeValue,
} from "@testing/generators/agent/resume";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import {
  type AgentDomainDriverExerciseInput,
  declaredRegistryStoreAgents,
  declaredResumeDriverKinds,
  evaluateAgentDomainHarnessCompliance,
} from "@testing/harnesses/agent/driver-compliance";

function sampleDriverExerciseInput(seedBase: number): AgentDomainDriverExerciseInput {
  const worktreeRoot = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), seedBase);
  const insideCwd = sampleAgentResumeValue(arbitraryAgentSessionCwd(worktreeRoot), seedBase + 1);
  const outsideCwd = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), seedBase + 2);
  const defaultHome = sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), seedBase + 3);
  const configuredHomeDirs = {
    codex: sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), seedBase + 4),
    claudeCode: sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), seedBase + 5),
    piAgent: sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), seedBase + 6),
    piSessions: sampleAgentResumeValue(arbitraryAgentWorktreeRoot(), seedBase + 7),
  };
  const insideSessionIds: Record<AgentSessionKind, string> = {
    [AGENT_SESSION_KIND.CODEX]: sampleAgentResumeValue(arbitraryAgentSessionId(), seedBase + 8),
    [AGENT_SESSION_KIND.CLAUDE_CODE]: sampleAgentResumeValue(arbitraryAgentSessionId(), seedBase + 9),
    [AGENT_SESSION_KIND.PI]: sampleAgentResumeValue(arbitraryAgentSessionId(), seedBase + 10),
  };
  const outsideSessionIds: Record<AgentSessionKind, string> = {
    [AGENT_SESSION_KIND.CODEX]: sampleAgentResumeValue(arbitraryAgentSessionId(), seedBase + 11),
    [AGENT_SESSION_KIND.CLAUDE_CODE]: sampleAgentResumeValue(arbitraryAgentSessionId(), seedBase + 12),
    [AGENT_SESSION_KIND.PI]: sampleAgentResumeValue(arbitraryAgentSessionId(), seedBase + 13),
  };
  return {
    nowMs: sampleAgentResumeValue(arbitraryAgentResumeNowMs(), seedBase + 14),
    defaultHome,
    configuredHomeDirs,
    worktreeRoot,
    insideCwd,
    outsideCwd,
    branch: sampleAgentResumeValue(arbitraryAgentBranch(), seedBase + 15),
    pickupId: sampleAgentResumeValue(arbitraryDomainLiteral(), seedBase + 16),
    contentNeedle: sampleAgentResumeValue(arbitraryDomainLiteral(), seedBase + 17),
    insideSessionIds,
    outsideSessionIds,
  };
}

describe("agent-domain declared harness compliance", () => {
  it("exercises every registered resume and search harness driver with zero skipped harnesses", async () => {
    const input = sampleDriverExerciseInput(600);
    const report = await evaluateAgentDomainHarnessCompliance(input);
    const expectedResumeKinds = declaredResumeDriverKinds();
    const expectedRegistryStoreIds = declaredRegistryStoreAgents().map((agent) => agent.id);

    expect(expectedResumeKinds.length).toBeGreaterThan(0);
    expect(AGENT_SEARCH_SESSION_KINDS.length).toBeGreaterThan(0);
    expect(expectedRegistryStoreIds.length).toBeGreaterThan(0);

    expect(report.findings).toEqual([]);
    expect(report.skippedResumeKinds).toEqual([]);
    expect(report.skippedSearchKinds).toEqual([]);
    expect(report.skippedRegistryStoreAgentIds).toEqual([]);
    expect(report.verifiedResumeKinds).toEqual(expectedResumeKinds);
    expect(report.verifiedSearchKinds).toEqual([...AGENT_SEARCH_SESSION_KINDS]);
    expect(report.verifiedRegistryStoreAgentIds).toEqual(expectedRegistryStoreIds);

    for (const observation of report.observations) {
      const expectedInsideId = input.insideSessionIds[observation.kind];
      expect(observation.worktreeCandidates.map((candidate) => candidate.sessionId)).toEqual([expectedInsideId]);
      expect(observation.launchCommand?.cwd).toBe(input.insideCwd);
      expect(observation.launchCommand?.args.length).toBeGreaterThan(0);
      expect(observation.defaultSearchResults.map((result) => result.sessionId)).toEqual([expectedInsideId]);
      expect(observation.agentSearchResults.map((result) => [result.agent, result.sessionId])).toEqual([
        [observation.kind, expectedInsideId],
      ]);
      expect(observation.pickupSearchResults.map((result) => result.matches)).toEqual([
        [AGENT_SEARCH_MATCH_REASON.PICKUP_ID],
      ]);
      expect(observation.containsSearchResults.map((result) => result.matches)).toEqual([
        [AGENT_SEARCH_MATCH_REASON.CONTAINS],
      ]);
      expect(observation.sessionIdSearchResults.map((result) => result.sessionId)).toEqual([expectedInsideId]);
      expect(observation.branchWorktreeSearchResults.map((result) => result.matches)).toEqual([
        [AGENT_SEARCH_MATCH_REASON.BRANCH],
      ]);
    }
  });

  it("reports any declared resume, search, or registry session-store driver omitted from verification", async () => {
    const input = sampleDriverExerciseInput(640);
    const declaredResume = declaredResumeDriverKinds();
    const declaredRegistry = declaredRegistryStoreAgents().map((agent) => agent.id);

    for (const omitted of declaredResume) {
      const remaining = declaredResume.filter((kind) => kind !== omitted);
      const report = await evaluateAgentDomainHarnessCompliance(input, {
        exercisedResumeKinds: remaining,
        exercisedSearchKinds: remaining,
      });

      expect(report.skippedResumeKinds).toEqual([omitted]);
      expect(report.skippedSearchKinds).toEqual([omitted]);
      expect(report.verifiedResumeKinds).not.toContain(omitted);
      expect(report.verifiedSearchKinds).not.toContain(omitted);
    }

    for (const omittedId of declaredRegistry) {
      const remainingIds = declaredRegistry.filter((id) => id !== omittedId);
      const report = await evaluateAgentDomainHarnessCompliance(input, {
        exercisedRegistryStoreAgentIds: remainingIds,
      });

      expect(report.skippedRegistryStoreAgentIds).toEqual([omittedId]);
      expect(report.verifiedRegistryStoreAgentIds).not.toContain(omittedId);
    }
  });
});
