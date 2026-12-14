---
id: 01a27253-5de4-7afe-9206-cbe6328ca151
---

# Session ID

PROVIDES session identity resolution for the `session-start` hook event — using the hook payload, registered harness driver environment markers, and bounded native transcript headers to select the agent session id written to hook exports and worktree occupancy state
SO THAT session-start dependents
CAN share one session identity across hook runtime state and SPX state

## Test.Scenario: identity precedence

- [driver-env-identity-fallback](tests/session-id.scenario.l1.test.ts):
  - Given the `session-start` payload has no session id and the hook environment carries a registered harness driver's identity variable
  - When the hook runs
  - Then SPX uses that driver's declared identity variable value as the session id and writes it to the hook env file
- [multi-driver-env-precedence](tests/session-id.scenario.l1.test.ts):
  - Given the `session-start` payload has no session id and the hook environment carries identity variables from multiple registered harness drivers
  - When the hook runs
  - Then SPX selects the session id according to the hook adapter's declared driver-precedence order and writes it to the hook env file
- [explicit-payload-session-precedence](tests/session-id.scenario.l1.test.ts):
  - Given the `session-start` payload contains a session id and the hook environment also carries a registered harness driver's identity variable
  - When the hook runs
  - Then SPX uses the explicit payload session id and writes it to the hook env file
- [native-transcript-header-identity](tests/session-id.scenario.l1.test.ts):
  - Given a registered harness driver's `session-start` payload supplies an exact native transcript path with no session id, and that transcript opens with a valid header whose `cwd` matches the payload product directory
  - When the hook runs
  - Then SPX uses the header session id as the hook session identity

## Test.Mapping: [native-session-evidence-rejections](tests/session-id.mapping.l1.test.ts)

Untrusted native-session transcript evidence maps to no session identity, no worktree claim, and the matching source-owned diagnostic.

| Case               | Native transcript evidence                                       |
| ------------------ | ---------------------------------------------------------------- |
| absent-path        | the exact transcript path is absent                              |
| outside-store      | the path resolves outside the driver's configured session store  |
| unreadable         | the path inside the store cannot be read                         |
| malformed-header   | the opening header is malformed                                  |
| directory-mismatch | the header identifies a `cwd` different from the payload product |

## Test.Compliance: containment boundary

- [canonical-store-containment-before-read](tests/session-id.compliance.l1.test.ts): NEVER: `session-start` reads native transcript opening metadata when the exact payload path resolves outside the canonical configured session-store root; the hook rejects that path before the bounded read and produces no session identity or worktree claim.

## Audit: identity boundaries

- no-agent-named: NEVER: this spec names a concrete coding agent or an agent-specific environment variable.
