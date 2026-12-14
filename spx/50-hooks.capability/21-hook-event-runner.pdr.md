# Hook Event Runner

GOVERNS the product-level agent lifecycle hook runner invoked as `spx hook run <event>` across `session-start` and future lifecycle events
SO THAT installed agent plugins and SPX domains
CAN RELY ON lowercase hyphenated lifecycle operands, single-pass execution-context resolution from registered harness drivers, nonblocking degraded completion, and model-visible stdout isolation

## Audit: event contract

- hooks-capability-ownership: ALWAYS: hook behavior that consumes agent lifecycle payloads is described as SPX hook event behavior, not as a command in the worktree, session, or Spec Tree domains.
- public-invocation-contract: ALWAYS: the public hook invocation contract is `spx hook run <event>`, and `session-start` is the first required event operand.
- session-start-slice: ALWAYS: `session-start` provides the first startup behavior slice: session identity, project identity, worktree occupancy state, and hook-environment exports.
- single-pass-context-resolution: ALWAYS: the hook CLI transport resolves hook execution context once before running a known hook event, including hook env-file selection and compact-source stdout policy.
- driver-compact-stdout-policy: ALWAYS: the hook CLI transport resolves compact-source stdout policy from `harnessEnvironment.agents.<agent>.hooks.sessionStart.compactStdout`, falling back to the invoking registered harness driver's declared default when unconfigured.
- payload-cwd-policy-resolution: ALWAYS: for `session-start`, the hook CLI transport resolves compact-source stdout policy from the product directory named by the hook payload `cwd` when the payload is readable, rather than from the process launch directory.
- driver-marker-precedence: ALWAYS: compact-source stdout driver selection resolves the invoking registered harness driver from its declared runtime environment markers in driver-declared precedence order, while session identity resolution remains an event-specific `session-start` responsibility.
- nonblocking-degradation: ALWAYS: a failed `session-start` responsibility degrades by recording an explicit marker or diagnostic while allowing the hook invocation to complete successfully.
- silent-compact-when-false: NEVER: `session-start` emits model-visible hook stdout for the compact lifecycle source when the invoking agent's compact stdout policy is false.
- stdout-reserved-for-context: NEVER: hook stdout carries diagnostics; stdout is reserved for hook-specific model-visible context.

## Audit: harness purity

- no-agent-named: NEVER: this decision record names a concrete coding agent or an agent-specific environment variable.
