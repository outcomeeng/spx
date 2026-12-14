# Worktree Command Surface and Controlling-Process Resolution

CONSTRAINS `spx worktree` (`claim`, `status`, and `release`) under `spx/38-worktree.domain/43-worktree-cli.capability`
TO a Commander domain registered through the static descriptor registry per [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md), with every external boundary dependency-injected, silent stdout on `claim`, shared git worktree-root resolution across all subcommands, request-shape JSON status output, and lifecycle hooks isolated under [spx/50-hooks.capability/32-hook-interface-architecture.adr.md](spx/50-hooks.capability/32-hook-interface-architecture.adr.md)
SO THAT operator and skill command flows remain decoupled from hook lifecycle events, resolve identical worktree claim keys from any directory, and verify deterministically without ambient process state

## Audit: command surface boundaries

- injected-command-boundaries: ALWAYS: controlling-process resolution and every worktree command handler take each boundary it uses — process table, host provider, environment, claim filesystem, git resolver, path-info probe, or random-bytes source — as an injected parameter.
- static-descriptor-registration: ALWAYS: the worktree domain registers through the static descriptor registry via one explicit import, per [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md).
- unified-target-resolution: ALWAYS: status resolves each target argument — defaulting to the running directory when omitted, falling back from an unresolved bare basename to git's observed worktree roots, or using git's observed worktree roots when `--all` is present — to a worktree root through the same git worktree-root resolution claim and release use, derives both the claim name and the `.spx/worktrees` scope from each resolved worktree rather than the caller's directory, reports each first-seen resolved worktree under its derived claim name, ignores duplicate targets that resolve to an already-reported worktree root, and never reports an unresolved target as a `free` worktree.
- silent-claim-stdout: ALWAYS: a successful `spx worktree claim` writes no stdout bytes so callers can run it inside compatibility flows without injecting model-visible context.
- request-shape-json-status: ALWAYS: JSON status output emits one occupancy object for a single-target invocation (zero or one path argument) and an array of occupancy objects for a multi-target invocation (more than one path argument or `--all`), even when only one path resolves.
- hook-surface-separation: NEVER: the `spx worktree` command surface exposes an agent lifecycle event; hook lifecycle input stays governed by [spx/50-hooks.capability/32-hook-interface-architecture.adr.md](spx/50-hooks.capability/32-hook-interface-architecture.adr.md).
- no-agent-named: NEVER: this decision record names a concrete coding agent, an agent-specific environment variable, or a host multiplexer.
