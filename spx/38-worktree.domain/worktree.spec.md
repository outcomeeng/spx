---
id: 01a27337-e3ed-7c1b-90ea-ea4622fd9ee9
---

# Worktree Occupancy

OWNS the `spx worktree` command family and shared occupancy services — a write-once holder-session worktree claim and an on-demand process-liveness check over `.spx/worktrees/<name>.claim`
SO THAT the `session-start` hook, `/handoff`, `/pickup`, and any flow that enters a bare-repository pool worktree
CAN distinguish a worktree held by an active agent session from a free one instead of inferring occupancy from git cleanliness

## Audit: occupancy ownership

- spx-owned-claim-access: ALWAYS: every read, write, or removal of a `.spx/worktrees/` claim is performed by SPX worktree occupancy code; operator and skill command flows invoke it as `spx worktree`, while hook flows invoke it through the hook interface without direct filesystem access.
- liveness-decides-occupancy: ALWAYS: occupancy is decided by on-demand process liveness, not by git state and not by a refresh timer — a clean worktree detached at the default-branch tip is never inferred free without reading its claim, per [spx/38-worktree.domain/21-occupancy-claim.adr.md](21-occupancy-claim.adr.md).
- pool-scoped-claims-only: NEVER: a `spx worktree` operation reads, writes, or removes a claim outside the invoking worktree's own `.spx/` pool — the claim protocol coordinates only agents that share one pool, so a foreign pool's worktree is out of scope.
- no-agent-named: NEVER: this spec names a concrete coding agent, an agent-specific environment variable, or a host multiplexer.
