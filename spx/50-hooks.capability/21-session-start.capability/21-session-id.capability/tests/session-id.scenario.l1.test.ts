import { describe, expect, it } from "vitest";

import type { Result } from "@/config/types";
import { HOOK_ENV_FILE, HOOK_SESSION_START_ENV } from "@/domains/hooks/session-start";
import { normalizeAgentSessionToken } from "@/domains/session/agent-session";
import {
  withClaudePrecedenceSessionStartIdentityEvidence,
  withCodexSessionStartIdentityEvidence,
  withPayloadPrecedenceSessionStartIdentityEvidence,
  withPiSessionStartIdentityEvidence,
  withUnsafePayloadSessionStartIdentityEvidence,
  withWhitespaceClaudeSessionStartIdentityEvidence,
} from "@testing/harnesses/hooks/session-identity";

function expectClaimedExportedSession(
  evidence: {
    readonly result: Result<{ readonly sessionId?: string; readonly claimed: boolean }>;
    readonly envContent: string;
  },
  expectedSessionId: string | undefined,
): void {
  expect(expectedSessionId).toBeDefined();
  if (expectedSessionId === undefined) throw new Error("expected a defined session id");
  expect(evidence.result.ok).toBe(true);
  if (!evidence.result.ok) throw new Error(evidence.result.error);
  expect(evidence.result.value.sessionId).toBe(expectedSessionId);
  expect(evidence.result.value.claimed).toBe(true);
  expect(evidence.envContent).toContain(
    `${HOOK_ENV_FILE.EXPORT_PREFIX}${HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID}=${expectedSessionId}`,
  );
}

describe("hook session-start session identity", () => {
  it("uses CODEX_THREAD_ID when the hook payload has no session id", async () => {
    await withCodexSessionStartIdentityEvidence((evidence) => {
      expectClaimedExportedSession(evidence, evidence.codexSessionId);
    });
  });

  it("normalizes a path-unsafe payload session id before exporting it", async () => {
    await withUnsafePayloadSessionStartIdentityEvidence((evidence) => {
      expectClaimedExportedSession(evidence, normalizeAgentSessionToken(evidence.payloadSessionId));
    });
  });

  it("uses CLAUDE_SESSION_ID before CODEX_THREAD_ID when both env values exist", async () => {
    await withClaudePrecedenceSessionStartIdentityEvidence((evidence) => {
      expectClaimedExportedSession(evidence, evidence.claudeSessionId);
    });
  });

  it("uses CODEX_THREAD_ID when CLAUDE_SESSION_ID contains only whitespace", async () => {
    await withWhitespaceClaudeSessionStartIdentityEvidence((evidence) => {
      expectClaimedExportedSession(evidence, evidence.codexSessionId);
    });
  });

  it("uses the hook payload session id before CLAUDE_SESSION_ID when both exist", async () => {
    await withPayloadPrecedenceSessionStartIdentityEvidence((evidence) => {
      expectClaimedExportedSession(evidence, evidence.payloadSessionId);
    });
  });

  it("uses the exact Pi transcript header as the native session identity", async () => {
    await withPiSessionStartIdentityEvidence((evidence) => {
      expect(evidence.result.ok).toBe(true);
      if (!evidence.result.ok) throw new Error(evidence.result.error);
      expect(evidence.result.value.sessionId).toBe(evidence.sessionId);
      expect(evidence.result.value.sessionId).not.toBe(evidence.decoySessionId);
      expect(evidence.canonicalTranscriptPath).not.toBe(evidence.transcriptPath);
      expect(evidence.transcriptPathsRead).toEqual([evidence.canonicalTranscriptPath]);
      expect(evidence.result.value.claimed).toBe(true);
    });
  });
});
