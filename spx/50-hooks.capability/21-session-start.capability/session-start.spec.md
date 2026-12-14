---
id: 01a27253-5de3-7f62-9099-eb3f1ca38a9c
---

# Session Start

PROVIDES the `session-start` hook event orchestration — resolving the agent session identity, writing hook-runtime exports, establishing worktree occupancy, and routing compact lifecycle stdout policy
SO THAT installed agent plugins
CAN establish session continuity through one lifecycle hook invocation

## Test.Scenario: session-start orchestration

- [exports-and-worktree-claim](tests/session-start.scenario.l2.test.ts):
  - Given `spx hook run session-start` receives a payload with a product directory and session identity and the hook runtime supplies an env-file path, worktree scope, and controlling process context
  - When the hook runs
  - Then SPX exits successfully, appends the session and project exports, exports `SPX_WORKTREE_CLAIM_PATH`, and writes a readable worktree claim record carrying the session id, pid, host, and start time
- [native-transcript-worktree-claim](tests/session-start-cli.scenario.l1.test.ts):
  - Given `spx hook run session-start` receives a registered harness driver payload with a product directory and exact native transcript path whose opening header identifies that directory and session, and the hook runtime supplies worktree scope and controlling process context
  - When the hook runs
  - Then SPX exits successfully, claims the linked worktree under that native session id, and `spx worktree status --format json` reports that running holder identity
- [linked-native-transcript-rejected](tests/session-start.scenario.l2.test.ts):
  - Given a registered harness driver payload whose transcript path is a symbolic link inside that driver's configured session store to a file outside it
  - When `spx hook run session-start` runs through the packaged CLI in a git worktree
  - Then it exits zero with the outside-store diagnostic, exports no session identity, and leaves the worktree reading `free`
- [session-start-event-operand](tests/session-start-cli.scenario.l1.test.ts):
  - Given a plugin invokes `spx hook run` with the lowercase hyphenated `session-start` event operand matching established hook-runner naming
  - When the hook CLI transport dispatches the event
  - Then SPX resolves the registered `session-start` event handler and executes the startup orchestration

## Test.Mapping: [native-transcript-rejections](tests/session-start-rejection.mapping.l1.test.ts)

Each native transcript the hook cannot trust maps to degraded successful completion with the matching source-owned diagnostic, no exported session identity, and a worktree that reads `free`.

| Case               | Native transcript                                                   |
| ------------------ | ------------------------------------------------------------------- |
| absent-path        | the payload names none                                              |
| outside-store      | its path lies outside the harness driver's configured session store |
| unreadable         | its path lies inside the store and cannot be read                   |
| malformed-header   | its opening header is malformed                                     |
| directory-mismatch | its header names a directory other than the product directory       |

## Audit: orchestration boundaries

- domain-rules-stay-owned: ALWAYS: `session-start` coordinates session identity, worktree claiming, hook env-file writes, and compact lifecycle stdout policy without moving the underlying domain rules out of their owning domains.
- degraded-responsibility-nonblocking: ALWAYS: a failed `session-start` responsibility records a diagnostic or omits only the unavailable export while allowing the hook invocation to complete successfully.
- no-agent-named: NEVER: this spec names a concrete coding agent or an agent-specific environment variable.
