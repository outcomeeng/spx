import { REGISTERED_IDENTITY_VARIABLES } from "@/lib/agent-environment";
import { ANTIGRAVITY_AGENT } from "@/lib/agent-environment/agents/antigravity";
import { CLAUDE_CODE_AGENT } from "@/lib/agent-environment/agents/claude-code";
import { CODEX_AGENT } from "@/lib/agent-environment/agents/codex";
import {
  AGENT_SESSION_TOKEN_PATTERN,
  nonEmptyEnvValue,
  normalizeAgentSessionToken,
} from "@/lib/agent-environment/session-token";

export { AGENT_SESSION_TOKEN_PATTERN, nonEmptyEnvValue, normalizeAgentSessionToken };

export const AGENT_SESSION_ENV = {
  CLAUDE_SESSION_ID: CLAUDE_CODE_AGENT.identityVariable,
  CODEX_THREAD_ID: CODEX_AGENT.identityVariable,
  ANTIGRAVITY_CONVERSATION_ID: ANTIGRAVITY_AGENT.identityVariable,
} as const;

export type AgentSessionEnvironment = Readonly<Record<string, string | undefined>>;

export function resolveAgentSessionId(env: AgentSessionEnvironment): string | undefined {
  for (const variable of REGISTERED_IDENTITY_VARIABLES) {
    const raw = nonEmptyEnvValue(env[variable]);
    if (raw !== undefined) {
      return normalizeAgentSessionToken(raw);
    }
  }
  return undefined;
}
