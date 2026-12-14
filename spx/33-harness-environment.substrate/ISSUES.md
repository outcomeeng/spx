# Known Issues: 33-harness-environment.substrate

## Unregistered agent ids are rejected only for instruction files and the agents map

**Evidence:** `tests/harness-environment-descriptor.compliance.l1.test.ts` line 149 states the rule that configured instruction files, marketplaces, plugins, and skills reference registered agent ids. Only the instruction-file `targetAgents` entry and the agents-map key are exercised with an unregistered agent id. No case supplies one to a marketplace, plugin, or skill entry.

**Impact:** a descriptor that skips agent validation for marketplace, plugin, and skill entries passes every linked test while the rule is unfulfilled.

**Settlement condition:** a violating case per entry kind (marketplace, plugin, skill) supplies an unregistered agent id and observes the rejection.

## The registry and the legacy session derivations disagree on the Claude variable and on precedence `src/lib/agent-environment/agents/claude-code.ts` `CLAUDE_CODE_AGENT identityVariable` `spx/33-harness-environment.substrate/21-claude-code.substrate/claude-code.spec.md identity-variable`

**Evidence:** the agent registry identifies Claude Code by `CLAUDE_CODE_SESSION_ID`, and identifies no agent and no session when two or more registered identity variables are non-empty. `resolveAgentSessionId` in `src/domains/session/agent-session.ts` reads `REGISTERED_IDENTITY_VARIABLES` in registered-driver precedence order (`CLAUDE_CODE_SESSION_ID`, `CODEX_THREAD_ID`, `ANTIGRAVITY_CONVERSATION_ID`), while the remaining legacy derivations still read `CLAUDE_SESSION_ID`:

- `resolveInvokingAgent` in `src/interfaces/cli/coding-agent.ts` reads `CODEX_THREAD_ID`, then `CLAUDE_SESSION_ID`;
- the session-start hook in `src/domains/hooks/session-start.ts` exports `CLAUDE_SESSION_ID`.

The specs under `spx/36-session.domain` declare registered-driver precedence (first non-empty), differing from `21-harness-environment-descriptor.adr.md`'s no-precedence rule.

**Impact:** with only `CLAUDE_CODE_SESSION_ID` set, the registry and `resolveAgentSessionId` identify Claude Code while the remaining legacy derivations find no session. With only `CLAUDE_SESSION_ID` set, the reverse holds. With several identity variables set, `resolveAgentSessionId` and the legacy derivations pick one where the registry identifies none.

**Settlement condition:** the session derivations, the session-start hook, and the invoking-agent detection identify the agent and its session through the agent registry's resolver, with their specs and tests, and their files leave the agent-names rule's transitional allowlist.
