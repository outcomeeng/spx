# Worktree Occupancy Claim

CONSTRAINS worktree occupancy tracking across `spx/38-worktree.domain`
TO a stateless two-state truth (`running` or `free`) decided on demand from the process table over a write-once holder-session claim file at `.spx/worktrees/<name>.claim`, serialized through a recoverable per-worktree admission lock with all filesystem, random-bytes, process-probe, and process-table boundaries dependency-injected, addressed through [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md), [spx/17-state.adr.md](spx/17-state.adr.md), and [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md)
SO THAT competing sessions never overwrite a live holder, crashed claimants never strand a worktree, and occupancy never relies on heartbeats, TTLs, or git cleanliness

## Audit: claim lock and atomic mutation

- injected-boundaries: ALWAYS: the filesystem, atomic-write random-bytes source, process-liveness probe, and process-table read are dependency-injected parameters, so occupancy classification, concurrent write behavior, and the PID-reuse guard verify over controlled inputs.
- acquire-holds-admission-lock: ALWAYS: claim acquisition holds a per-worktree admission lock while it reads the existing claim, classifies holder liveness, and publishes the replacement claim.
- release-holds-admission-lock: ALWAYS: claim release holds a per-worktree admission lock while it reads the existing claim, verifies holder ownership, and removes the claim.
- recoverable-admission-lock: ALWAYS: the per-worktree admission lock records the claimant process identity and can be cleared only when a same-host process-table read proves the recorded process absent or recycled.
- live-holder-blocks-replacement: ALWAYS: a live same-host holder prevents a replacement claim, so a second claimant cannot overwrite an occupied worktree.
- atomic-temp-rename-write: ALWAYS: a claim is written atomically — to a writer-unique temporary file then `rename()`d into place — so overlapping writes cannot remove another writer's temp file and concurrent reads observe either no claim or the complete record.
- write-once-claim-record: ALWAYS: a claim is written once at claim time and removed at release; occupancy reads never rewrite, refresh, or re-stamp it.
- release-ownership-contract: ALWAYS: release removes only a claim whose session id, host, controlling-process id, and start time match the releasing holder, or whose session id equals a session id the caller supplies explicitly; a release that resolves its session id from the environment keeps the full holder match, and a release by explicit session id compares the session id alone, so the claim's recorded host, process id, and start time do not participate and no controlling process is resolved.
- state-scope-addressing: ALWAYS: `.spx/worktrees/` is addressed through the state scope-addressing API and resolves to the shared Git common-dir product root, per [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md) and [spx/17-state.adr.md](spx/17-state.adr.md).

## Audit: liveness and isolation

- spx-owned-interface-access: ALWAYS: SPX-owned interfaces are the single owner of every `.spx/worktrees/` read, write, and removal; plugin hooks invoke them through `spx hook run ...`, never through plugin-side filesystem mutation.
- no-heartbeat-or-ttl: NEVER: a heartbeat, TTL, or refresh timer participates in the occupancy decision — process liveness is the only signal.
- no-running-claim-overwrite: NEVER: `claim` overwrites a claim whose holder classifies as `running`.
- unreadable-start-stays-running: NEVER: a live same-host process is classified `free` because its start time could not be read — a readable, differing start time is the only signal that marks a recycled pid `free`, so an unreadable start time leaves a live holder `running`.
- no-git-state-occupancy: NEVER: git working-tree state — cleanliness, detached HEAD, or branch tip — is read as an occupancy signal.
- no-module-mocking: NEVER: tests substitute module-level behavior for filesystem, process, or git boundaries; tests inject controlled filesystem, process-probe, process-table, and git implementations and exercise the real classification code paths.
- no-agent-named: NEVER: this decision record names a concrete coding agent, an agent-specific environment variable, or a host multiplexer.
