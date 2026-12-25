---
id: 01a25a8c-6dbe-73d3-9776-1cd598fedf94
kind: product
---

# spx

## Why this product exists

Outcome Engineering requires agents that follow the methodology — ingesting spec-tree context, respecting truth hierarchy, executing quality gates, journaling agentic verification runs, managing harness environment configuration, and preserving session continuity. spx is the deterministic harness that turns those methodology operations into configured local commands.

## Surfaces

- CLI — practitioners, coding agents, CI, and release automation invoke deterministic methodology operations.
- MCP, web API, and UI — integration-facing and user-facing interaction boundaries expose SPX capabilities through protocol or visual contracts.

## Delivery Targets

- Local output targets — terminal output and local files deliver deterministic command results to practitioners, agents, and automation.
- GitHub pull-request comments, checks, and release workflow outputs — deliver verification, review, validation, and package-publication results.
- GitLab merge-request notes and observability sinks — deliver verification, review, validation, and package-publication results to non-GitHub integration environments.

## Agent Adapters

- Coding-agent adapters — launch each coding agent the agent registry lists, and resume each that declares a session store, with observation and communication capabilities supplied by each adapter's declared contract.

## Agent Harness Inputs

- Methodology context source/version, agent configuration, instruction files, plugin marketplaces, plugins, skills, invocation policy, and isolated execution state equip supported coding agents through typed product configuration.

## Durable Product Artifacts

- Repository files — product specs, configuration files, and instruction files carry durable map artifacts.
- Local `.spx/` files — session records, run journals, and derived snapshots carry workflow persistence.
- GitHub artifacts and release records — hosted artifacts carry verification, review, validation, and package-publication evidence.

## Scope

### What's included

- Code validation — configured source, formatting, test, dependency, documentation, and unused-code quality gates across product languages
- Deterministic context ingestion — spec-tree context loading from product root, ancestor specs, decisions, lower-index siblings, tests, and escape hatches without LLM inference
- Spec-tree execution — config-driven execution of deterministic testing and validation governed by `spx.config.{toml,json,yaml}`, with execution persistence for fast status reporting, and a typed `spx verification run` lifecycle agents and launchers drive to record, stream, validate, resume, and render verification runs through the journal substrate
- Result delivery — kind-agnostic, idempotent publication of a rendered verification, validation, or test result to the environment-bound backend (a local output target, a GitHub pull-request comment, a GitLab merge-request note, or an observability sink), so consumers deliver results without holding backend-specific I/O
- Harness environment management — deterministic management of `AGENTS.md`, each registered agent's native configuration, configured plugin marketplaces, plugins, and skills for agents
- Agent session coordination — native resume discovery, launch, and transcript-content search for the sessions of each registered agent that declares a session store, from the SPX CLI, distinct from SPX handoff session files
- Session management — work handoffs between agent contexts with priority ordering
- Release — per-release generation of release notes and documentation updates from the product git history, plus governed, provenance-bearing publication

### What's excluded

| Excluded                         | Rationale                                                                                                                  |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Hosted product-management system | SPX is the local deterministic harness; hosted planning or portfolio management belongs elsewhere.                         |
| General-purpose package manager  | SPX may drive package-manager scripts, but package resolution and dependency installation stay with package-manager tools. |
| General-purpose agent runtime    | SPX configures and invokes supported coding agents; it does not implement the agents themselves.                           |

## Product-level assertions

### Compliance

- ALWAYS: complete any CLI command that reads repository state in <100ms once the CLI process is running — agents depend on deterministic response times; this excludes Node.js process startup, and a command that scans an agent-native transcript store is bounded by the native locator's time over that store rather than by this limit ([audit])
- ALWAYS: govern spec-tree deterministic testing and validation through `spx.config.{toml,json,yaml}` rather than ad hoc files or command-local policy ([audit])
- ALWAYS: deliver a rendered verification, validation, or test result to the environment-bound backend, upserting one backend target per marker and naming no result kind, so consumers publish results without holding backend-specific I/O ([audit])
- ALWAYS: manage methodology context source/version, harness environment configuration, `AGENTS.md`, each registered agent's native configuration, configured plugin marketplaces, plugins, and skills deterministically through typed product configuration ([audit])
- ALWAYS: a command that resolves a product root resolves it via `git rev-parse` with fallback to `$PWD` — consistent behavior across worktrees and subdirectories ([audit])
- NEVER: require network access for core operations — offline-first for development environments ([audit])
- NEVER: use LLM inference for operations that can be computed deterministically — tokens are for decisions, not file scanning ([audit])

## Open decisions

| Decision topic | Key question | Options | Triggers ADR/PDR? |
| -------------- | ------------ | ------- | ----------------- |
| None           | None         | None    | No                |
