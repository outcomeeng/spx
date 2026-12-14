# Hook Interface Architecture

CONSTRAINS hook handling under `src/interfaces/hooks/` and its `spx hook run <event>` CLI transport
TO a peer interface layer keyed by an explicit lifecycle event registry, calling shared domain services directly without importing `src/commands/`, isolating all process and transcript I/O behind typed injected boundaries, and validating canonical native-transcript containment before reading bounded headers
SO THAT host-invoked lifecycle hooks remain decoupled from operator command surfaces and verify deterministically without module mocking or unsafe store scanning

## Audit: interface boundaries

- explicit-event-registry: ALWAYS: hook event adapters live under `src/interfaces/hooks/` and are registered through an explicit hook event registry.
- thin-cli-transport: ALWAYS: the `spx hook run <event>` CLI transport delegates to the hook event registry without embedding event behavior in the CLI command descriptor.
- shared-domain-services: ALWAYS: shared operations used by both `spx worktree claim` and `spx hook run session-start` live below the command and hook interface layers, so both surfaces call the same worktree occupancy logic without one depending on the other.
- adapter-owned-io: ALWAYS: hook adapters own hook process I/O — stdin payload, hook runtime env, stdout context, stderr diagnostics, and env-file writes — because those are hook interface concerns rather than domain concerns.
- injected-io-boundaries: ALWAYS: hook adapters isolate hook runtime reads, bounded transcript reads, output writes, and env-file writes behind typed boundary functions or injected dependencies so event logic verifies without replacing modules through a mocking framework.
- no-module-mocking: NEVER: hook tests use `vi.mock()` or `jest.mock()` to replace hook event modules, command handlers, or shared domain services; tests exercise real registry dispatch or typed injected boundary objects.
- no-command-imports: NEVER: a module under `src/interfaces/hooks/` imports from `src/commands/`.
- no-domain-lifecycle-subcommand: NEVER: a domain-specific command descriptor exposes an agent lifecycle event as a subcommand.
- lifecycle-event-organization: NEVER: hook event behavior is organized by the implementation package that first consumes it; hook behavior is organized by lifecycle event and delegates to consuming domains as needed.
- no-agent-named: NEVER: this decision record names a concrete coding agent or an agent-specific environment variable.

## Audit: session-start transcript and env boundaries

- explicit-payload-id-first: ALWAYS: `session-start` gives a non-empty explicit payload session id precedence over every inferred identity; when a registered harness driver payload omits that id and supplies an exact native transcript path, the adapter derives identity only from a valid bounded opening header whose `cwd` matches the resolved product directory.
- bounded-injected-transcript-reader: ALWAYS: native transcript metadata reads are bounded independently of transcript size and use a typed injected reader; canonical path resolution for the driver's configured store root and supplied transcript path is injected through the same boundary.
- canonical-containment-before-read: ALWAYS: a native transcript path is canonicalized and proven contained by the canonical configured session-store root before its opening metadata is read.
- no-lexical-containment-substitute: NEVER: lexical containment substitutes for canonical containment when a native transcript path can traverse a symlink.
- no-store-scan-or-untrusted-claim: NEVER: `session-start` scans a native session store, selects a latest transcript, reads a transcript outside the trusted session-store root, or records a worktree claim from untrusted, malformed, missing, or product-mismatched transcript metadata.
- session-start-owns-occupancy: ALWAYS: the `session-start` hook adapter owns worktree occupancy setup for the agent session, and the `PreToolUse` hook adapter does not perform a status-then-claim occupancy repair loop.
- driver-env-file-exports: ALWAYS: the `session-start` hook adapter writes hook env-file exports for the invoking harness driver's declared session and project variables plus `PROJECT_DIR` when the hook runtime supplies an env-file path and enough identity and project information to compute each value, writes an absolute `SPX_WORKTREE_CLAIM_PATH` export when the worktree claim succeeds, and writes `unset SPX_WORKTREE_CLAIM_PATH` when the worktree claim is unavailable.
