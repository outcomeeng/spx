import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { agentHomeDirsFromHomeDir } from "@/domains/agent/home";
import { AGENT_SESSION_STORE } from "@/domains/agent/protocol";
import {
  withAgentHomeResolutionEvidence,
  withConfiguredAgentHomeDiscoveryEvidence,
  withPiAgentDirectoryEvidence,
  withPiSessionDirectoryEvidence,
} from "@testing/harnesses/agent/home";

function expectExclusiveSessionIds(
  output: string,
  included: readonly string[],
  excluded: readonly string[],
): void {
  for (const id of included) {
    expect(output).toContain(id);
  }
  for (const id of excluded) {
    expect(output).not.toContain(id);
  }
}

describe("agent home resolution compliance", () => {
  it("resolves configured Codex, Claude Code, and Pi homes before default homes", () => {
    withAgentHomeResolutionEvidence((evidence) => {
      expect(evidence.configured).toEqual(evidence.configuredInputs);
    });
  });

  it("resolves default Codex, Claude Code, and Pi homes when no configured homes exist", () => {
    withAgentHomeResolutionEvidence((evidence) => {
      expect(evidence.defaults).toEqual(agentHomeDirsFromHomeDir(evidence.defaultHome));
    });
  });

  it("resolves Pi sessions under PI_CODING_AGENT_DIR and carries that path into discovery", async () => {
    await withPiAgentDirectoryEvidence((evidence) => {
      expect(evidence.resolved).toEqual({
        ...agentHomeDirsFromHomeDir(evidence.defaultHome),
        piAgent: evidence.piAgentHome,
        piSessions: join(evidence.piAgentHome, AGENT_SESSION_STORE.PI_SESSIONS_DIR),
      });
      expectExclusiveSessionIds(evidence.resumeOutput, [evidence.configuredSessionId], [evidence.defaultSessionId]);
      expectExclusiveSessionIds(
        evidence.defaultResumeOutput,
        [evidence.defaultSessionId],
        [evidence.configuredSessionId],
      );
    });
  });

  it("searches PI_CODING_AGENT_DIR sessions when no session-directory override exists", async () => {
    await withPiAgentDirectoryEvidence((evidence) => {
      expectExclusiveSessionIds(evidence.searchOutput, [evidence.configuredSessionId], [evidence.defaultSessionId]);
      expectExclusiveSessionIds(
        evidence.defaultSearchOutput,
        [evidence.defaultSessionId],
        [evidence.configuredSessionId],
      );
    });
  });

  it("coordinates a standalone PI_CODING_AGENT_SESSION_DIR override", async () => {
    await withPiSessionDirectoryEvidence((evidence) => {
      expect(evidence.resolved).toEqual({
        ...agentHomeDirsFromHomeDir(evidence.defaultHome),
        piSessions: evidence.piSessionHome,
      });
      expect(evidence.resumeOutput).toContain(evidence.sessionId);
    });
  });

  it("uses configured Codex, Claude Code, and Pi homes for resume and search discovery", async () => {
    await withConfiguredAgentHomeDiscoveryEvidence((evidence) => {
      const configuredIds = [
        evidence.configuredCodexSessionId,
        evidence.configuredClaudeSessionId,
        evidence.configuredPiSessionId,
      ];
      const defaultIds = [
        evidence.defaultCodexSessionId,
        evidence.defaultClaudeSessionId,
        evidence.defaultPiSessionId,
      ];
      for (
        const [configuredOut, defaultOut] of [
          [evidence.resumeOutput, evidence.defaultResumeOutput],
          [evidence.configuredSearchOutput, evidence.defaultSearchOutput],
        ] as const
      ) {
        expectExclusiveSessionIds(configuredOut, configuredIds, defaultIds);
        expectExclusiveSessionIds(defaultOut, defaultIds, configuredIds);
      }
    });
  });
});
