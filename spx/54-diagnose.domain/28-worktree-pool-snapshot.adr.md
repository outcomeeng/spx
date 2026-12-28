# Worktree Pool Snapshot

CONSTRAINS worktree-touching checks (`worktree-pool`, `session-environment`, and `session-store`) under `spx/54-diagnose.domain`
TO one shared in-process command-layer worktree pool snapshot gathered through explicit injected inputs over the state topology and occupancy boundaries per [`spx/15-worktree-management.pdr.md`](spx/15-worktree-management.pdr.md), [`spx/17-state.adr.md`](spx/17-state.adr.md), and [`spx/38-worktree.domain/21-occupancy-claim.adr.md`](spx/38-worktree.domain/21-occupancy-claim.adr.md)
SO THAT worktree-touching checks observe one consistent reality without invoking `spx worktree status` or altering canonical checkout designation

## Verification

### Test.Compliance: snapshot boundaries

- no-worktree-status-subprocess: NEVER: diagnose worktree-touching probes execute `spx worktree status` or parse its JSON output to classify occupancy.

### Audit: snapshot composition and boundaries

- shared-snapshot-dependencies: ALWAYS: the snapshot provider in `src/commands/diagnose/probes.ts` gathers one shared snapshot per invocation for `worktree-pool`, `session-environment`, and `session-store`; snapshot gathering receives git facts, default-branch resolution, canonical-checkout symbolic-HEAD observation, environment variables, occupancy storage, and process-liveness observations through explicit dependency parameters with production defaults wired at the command boundary, while `session-environment` and `session-store` receive their own environment and doing-session inputs at their snapshot-consumer boundaries.
- compose-state-topology-api: ALWAYS: the snapshot gatherer in `src/commands/diagnose/probes.ts` obtains canonical-checkout designation and default-branch resolution from `spx/18-state.enabler/32-worktree-topology.enabler` rather than deriving canonical checkout identity or the default branch inside diagnose.
- deterministic-snapshot: ALWAYS: identical git facts, default-branch resolution, canonical-checkout branch observation, occupancy claim reads, process-table observations, environment inputs, and doing-session records produce an identical snapshot and identical derived readings.
- worktree-entry-accounting: ALWAYS: a non-errored snapshot holds exactly one worktree entry per active worktree root reported by git facts with `running + free` equal to the entry count; each live claim contributes a normalized session token to the snapshot's live claim set, and missing or dead claims classify as `free`.
- exported-claim-merge: ALWAYS: a live claim named by `SPX_WORKTREE_CLAIM_PATH` marks the current worktree entry `running` and enters the snapshot's live claim set only when its claim filename matches the current worktree entry, while an unreadable claim file errors the snapshot.
- canonical-branch-standing-separate: ALWAYS: canonical-checkout health never alters the state topology API's branch-independent canonical-checkout designation; on a bare pool, diagnose observes symbolic-HEAD standing (`attached` with branch name, `detached`, or `unavailable` on probe failure) only after designation.
- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
