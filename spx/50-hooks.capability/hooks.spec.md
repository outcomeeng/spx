---
id: 01a27253-5ddf-70ab-912c-4153dcb66af7
---

# Hooks

PROVIDES the SPX hook event interface — a `spx hook run <event>` runner that consumes agent lifecycle payloads, dispatches registered hook events, and coordinates shared domain services
SO THAT installed agent plugins
CAN delegate lifecycle behavior to SPX without reimplementing it in plugin scripts or forcing cross-domain hook work through one domain's command surface

## Test.Scenario: hook runner

- [unreadable-stdin-degrades](tests/hook-cli.scenario.l1.test.ts):
  - Given a plugin invokes `spx hook run session-start` and hook stdin cannot be read
  - When the hook runner handles the event
  - Then SPX records a diagnostic and does not fail the hook invocation

## Audit: hook governance

- hyphenated-event-operand: ALWAYS: hook event execution is invoked through `spx hook run <event>`, with the hook event registry's lowercase hyphenated operand derived from the upstream lifecycle event.
- cross-domain-ownership: ALWAYS: agent lifecycle hook behavior that serves multiple product domains is governed under the hooks capability node, not under the first domain that consumes the event.
- domain-state-preserved: ALWAYS: hook events may coordinate multiple SPX domains in one invocation while preserving each domain's ownership of its underlying state and rules.
- no-domain-hook-command: NEVER: expose an agent lifecycle hook as a domain-specific command such as `spx worktree session-start`.
- no-agent-named: NEVER: this spec names a concrete coding agent or an agent-specific environment variable.
