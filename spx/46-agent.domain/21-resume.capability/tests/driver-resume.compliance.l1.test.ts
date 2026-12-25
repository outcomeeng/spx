import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { agentHomeDirsFromHomeDir } from "@/domains/agent/home";
import { AGENT_RESUME_COMMAND, AGENT_RESUME_LIMITS, AGENT_SESSION_STORE } from "@/domains/agent/protocol";
import {
  withConfiguredAgentHomeDiscoveryEvidence,
  withDefaultAgentSessionStoreEvidence,
  withPiAgentDirectoryEvidence,
  withPiSessionDirectoryEvidence,
} from "@testing/harnesses/agent/home";
import {
  withPiBranchScopeEvidence,
  withPiPerAgentCapEvidence,
  withPiSessionHeaderEvidence,
  withPiSinceEvidence,
  withPiUnknownActivityEvidence,
} from "@testing/harnesses/agent/pi-resume";

function assertOutputPartition(output: string, present: readonly string[], absent: readonly string[]): void {
  expect(present.every((id) => output.includes(id))).toBe(true);
  expect(absent.some((id) => output.includes(id))).toBe(false);
}

describe("Pi resume compliance", () => {
  it("applies the per-agent cap and total candidate bound to Pi sessions", async () => {
    await withPiPerAgentCapEvidence((evidence) => {
      const perAgentCap = AGENT_RESUME_LIMITS.PER_AGENT_DISPLAYED_CANDIDATES;
      expect(evidence.codexSessionIds).toEqual(evidence.codexInputSessionIds.slice(0, perAgentCap));
      expect(evidence.claudeSessionIds).toEqual(evidence.claudeInputSessionIds.slice(0, perAgentCap));
      expect(evidence.piSessionIds).toEqual(evidence.piInputSessionIds.slice(0, perAgentCap));
      expect(evidence.totalCandidateCount).toBe(AGENT_RESUME_LIMITS.TOTAL_DISPLAYED_CANDIDATES);
      expect(evidence.overTotalCapInputCount).toBeGreaterThan(AGENT_RESUME_LIMITS.TOTAL_DISPLAYED_CANDIDATES);
      expect(evidence.totalBoundedCandidateCount).toBe(AGENT_RESUME_LIMITS.TOTAL_DISPLAYED_CANDIDATES);
    });
  });

  it("fills default-window Pi slots with unknown activity after timestamped sessions", async () => {
    await withPiUnknownActivityEvidence((evidence) => {
      expect(evidence.actualRows).toEqual([
        [evidence.timestampedSessionId, expect.any(Number)],
        [evidence.unknownSessionId, null],
      ]);
    });
  });

  it("uses bounded Pi tail activity for explicit activity windows", async () => {
    await withPiSinceEvidence((evidence) => {
      expect(evidence.actualSessionIds).toContain(evidence.recentSessionId);
      expect(evidence.actualSessionIds).not.toContain(evidence.staleSessionId);
      expect(evidence.actualSessionIds).not.toContain(evidence.unknownSessionId);
      expect(evidence.actualActivityAtMs).toBe(evidence.recentActivityAtMs);
      expect(evidence.maxTailReadBytes).toBe(AGENT_RESUME_LIMITS.ACTIVITY_TAIL_BYTES);
    });
  });

  it("accepts a versioned opening session row and launches the exact source path", async () => {
    await withPiSessionHeaderEvidence((evidence) => {
      expect(evidence.discoveredSessionIds).toEqual([evidence.validSessionId]);
      const rejectedIds = [
        evidence.zeroVersionSessionId,
        evidence.negativeVersionSessionId,
        evidence.fractionalVersionSessionId,
        evidence.nonNumericVersionSessionId,
      ];
      for (const rejectedId of rejectedIds) {
        expect(evidence.discoveredSessionIds).not.toContain(rejectedId);
      }
      expect(evidence.launchCommand).toEqual({
        command: AGENT_RESUME_COMMAND.PI_BINARY,
        args: [AGENT_RESUME_COMMAND.PI_SESSION, evidence.sourcePath],
        cwd: evidence.cwd,
      });
    });
  });

  it("resolves the default stores and discovers all three agent kinds", async () => {
    await withDefaultAgentSessionStoreEvidence((evidence) => {
      expect(evidence.resolvedHomeDirs).toEqual(agentHomeDirsFromHomeDir(evidence.homeDir));
      assertOutputPartition(
        evidence.resumeOutput,
        [evidence.codexSessionId, evidence.claudeSessionId, evidence.piSessionId],
        [],
      );
    });
  });

  it("resolves PI_CODING_AGENT_DIR sessions before the default Pi store", async () => {
    await withPiAgentDirectoryEvidence((evidence) => {
      expect(evidence.resolved.piAgent).toBe(evidence.piAgentHome);
      expect(evidence.resolved.piSessions).toBe(join(evidence.piAgentHome, AGENT_SESSION_STORE.PI_SESSIONS_DIR));
      expect(evidence.resolved.codex).toBe(agentHomeDirsFromHomeDir(evidence.defaultHome).codex);
      expect(evidence.resolved.claudeCode).toBe(agentHomeDirsFromHomeDir(evidence.defaultHome).claudeCode);
      assertOutputPartition(evidence.resumeOutput, [evidence.configuredSessionId], [evidence.defaultSessionId]);
      assertOutputPartition(evidence.defaultResumeOutput, [evidence.defaultSessionId], [evidence.configuredSessionId]);
    });
  });

  it("discovers sessions from PI_CODING_AGENT_SESSION_DIR alone", async () => {
    await withPiSessionDirectoryEvidence((evidence) => {
      const defaults = agentHomeDirsFromHomeDir(evidence.defaultHome);
      expect(evidence.resolved).toEqual({ ...defaults, piSessions: evidence.piSessionHome });
      expect(evidence.resumeOutput).toContain(evidence.sessionId);
    });
  });

  it("skips the Pi store entirely for branch-scoped discovery", async () => {
    await withPiBranchScopeEvidence((evidence) => {
      expect(evidence.piStoreWasRead).toBe(false);
    });
  });

  it("uses configured stores for all three agent kinds and excludes their defaults", async () => {
    await withConfiguredAgentHomeDiscoveryEvidence((evidence) => {
      const configured = [
        evidence.configuredCodexSessionId,
        evidence.configuredClaudeSessionId,
        evidence.configuredPiSessionId,
      ];
      const defaults = [
        evidence.defaultCodexSessionId,
        evidence.defaultClaudeSessionId,
        evidence.defaultPiSessionId,
      ];
      assertOutputPartition(evidence.resumeOutput, configured, defaults);
      assertOutputPartition(evidence.defaultResumeOutput, defaults, configured);
    });
  });
});
