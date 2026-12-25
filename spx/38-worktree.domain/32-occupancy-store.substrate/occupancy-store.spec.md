---
id: 01a27337-e3f2-7858-9589-3c8cc746d7bb
---

# Occupancy Store

SUPPLIES serialized claim acquisition, atomic claim-record I/O at `.spx/worktrees/<name>.claim`, and an on-demand process-liveness check that classifies a worktree as the two-state `free` or `running`
SO THAT the worktree-cli capability
CAN answer `spx worktree status`, acquire a claim for `spx worktree claim`, and remove it for `spx worktree release` without re-deriving `.spx/worktrees/` layout or the liveness rule

## Test.Scenario: claim acquisition

- [claim-unclaimed-worktree](tests/occupancy-store.scenario.l1.test.ts):
  - Given an unclaimed worktree
  - When a claim is written
  - Then `.spx/worktrees/<name>.claim` holds the session id, host, controlling-process id, and start time
- [refuse-live-same-host-holder](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree whose existing claim holder is live on the same host
  - When another claimant attempts acquisition
  - Then the acquisition is refused and the existing claim remains unchanged
- [idempotent-same-live-holder](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree whose existing claim already belongs to the same live holder
  - When that holder attempts acquisition again
  - Then acquisition succeeds and the existing claim remains unchanged
- [replace-dead-holder](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree whose existing claim holder is dead
  - When another claimant attempts acquisition
  - Then the claim file holds the new claim
- [recover-dead-admission-marker](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree with a claim-acquisition marker whose owner process is dead
  - When another claimant attempts acquisition
  - Then the marker is recovered and the claim file holds the new claim
- [recover-dead-recovery-marker](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree with a claim-lock recovery marker whose owner process is dead
  - When another claimant attempts acquisition
  - Then the recovery marker is recovered and the claim file holds the new claim
- [preserve-live-requester-recovery-marker](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree with a claim-lock recovery marker whose owner matches the live acquisition requester
  - When that requester attempts acquisition again
  - Then acquisition reports an in-progress claim and leaves the recovery marker unchanged
- [respect-live-admission-marker](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree whose claim-acquisition marker names a live operation process
  - When another acquisition attempts to mutate the claim
  - Then acquisition reports an in-progress claim and leaves the claim and marker unchanged
- [respect-unreadable-start-time-marker](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree with a claim-acquisition marker whose owner is alive on the same host with an unreadable start time
  - When another claimant attempts acquisition
  - Then acquisition reports an in-progress claim and leaves the marker unchanged
- [respect-foreign-host-marker](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree with a claim-acquisition marker whose owner is recorded on another host
  - When another claimant attempts acquisition
  - Then acquisition reports an in-progress claim and leaves the marker unchanged

## Test.Scenario: claim release and recovery

- [release-own-claim](tests/occupancy-store.scenario.l1.test.ts):
  - Given the running worktree holds a claim
  - When the claim is released
  - Then `.spx/worktrees/<name>.claim` is absent
- [refuse-other-holder-release](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree claim belongs to another holder
  - When a different holder releases
  - Then the current claim remains unchanged and release reports an ownership failure
- [release-by-matching-session-id](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree claim records a session id and a live process other than the caller's
  - When release by that session id runs
  - Then `.spx/worktrees/<name>.claim` is absent
- [refuse-mismatched-session-id-release](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree claim records a session id other than the one a release by session id supplies
  - When that release runs
  - Then the claim remains unchanged and release reports an ownership failure
- [preserve-new-marker-owner-on-cleanup](tests/occupancy-store.scenario.l1.test.ts):
  - Given a claim-acquisition marker changes owners while a release cleans up
  - When the old owner releases
  - Then the new owner's marker remains unchanged
- [release-respects-live-marker](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree whose claim-acquisition marker names a live operation process
  - When the holder releases
  - Then release reports an in-progress claim and leaves the claim and marker unchanged
- [acquire-respects-post-release-live-marker](tests/occupancy-store.scenario.l1.test.ts):
  - Given a release removes the claim but leaves a claim-acquisition marker that names a live operation process
  - When acquisition attempts to claim the worktree
  - Then acquisition reports an in-progress claim and leaves the marker unchanged
- [release-recovers-dead-marker](tests/occupancy-store.scenario.l1.test.ts):
  - Given a worktree claim belongs to a live holder and a claim-acquisition marker names a dead operation process
  - When the holder releases through another operation
  - Then the marker is recovered and the claim is absent
- [probe-failure-releases-admission-marker](tests/occupancy-store.scenario.l1.test.ts):
  - Given a process-probe boundary throws while acquisition classifies an existing holder
  - When another claimant attempts acquisition afterward
  - Then the later claimant is not blocked by the failed acquisition marker
- [agrees-with-real-file-system](tests/occupancy-store.scenario.l2.test.ts):
  - Given a worktree with no claim, one with the claim of a dead holder, and one with the claim of a live holder, once in the in-memory claim store and once in a temporary directory, each with a controlled process probe
  - When another claimant attempts acquisition of every worktree
  - Then both give the first two to that claimant, refuse the third, and leave its claim unchanged

## Test.Mapping: [occupancy-classification](tests/occupancy-store.mapping.l1.test.ts)

Claim signals map to the two-state occupancy truth `running` or `free`.

| Case                | Claim signals                                                         | Occupancy |
| ------------------- | --------------------------------------------------------------------- | --------- |
| live-matching-start | same host, live process, readable start time matches recorded start   | `running` |
| live-unreadable     | same host, live process, process start time cannot be read            | `running` |
| absent-claim        | no claim file exists                                                  | `free`    |
| dead-process        | same host, recorded process is dead                                   | `free`    |
| foreign-host        | recorded host differs from current host                               | `free`    |
| recycled-pid        | same host, live process, readable start time differs from claim start | `free`    |

## Test.Mapping: [claim-name-validity](tests/occupancy-store.mapping.l1.test.ts)

Candidate claim names map either to a `<name>.claim` path under `.spx/worktrees/` or to `INVALID_NAME` rejection.

| Case         | Claim name                                                            | Outcome                |
| ------------ | --------------------------------------------------------------------- | ---------------------- |
| safe-token   | non-empty string using letters, digits, hyphen, and underscore only   | `<name>.claim` path    |
| empty-name   | empty string                                                          | `INVALID_NAME` refusal |
| unsafe-chars | carries any character outside letters, digits, hyphen, and underscore | `INVALID_NAME` refusal |

## Test.Property: atomicity and round-trip

- [claim-record-round-trip](tests/occupancy-store.property.l1.test.ts): ALWAYS: writing the session id, host, controlling-process id, and start time then reading the claim returns the same four fields.
- [atomic-claim-write](tests/occupancy-store.property.l1.test.ts): ALWAYS: a concurrent read observes either no claim or the complete four-field record, never a partial record.
- [atomic-claim-admission](tests/occupancy-store.property.l1.test.ts): ALWAYS: an overlapping claimant cannot overwrite a worktree claim while the first acquisition is in progress or while the current holder's release is in progress.

## Test.Compliance: store invariants

- [common-dir-worktrees-scope](tests/occupancy-store.compliance.l1.test.ts): ALWAYS: `.spx/worktrees/` resolves to the Git common-dir product root through the state scope-addressing API, so every worktree of the repository reads the same claims, per [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md).
- [no-occupancy-age-out](tests/occupancy-store.compliance.l1.test.ts): ALWAYS: a claim with an arbitrarily old start time whose process is alive on the same host reads `running` — occupancy never ages out, per [spx/38-worktree.domain/21-occupancy-claim.adr.md](spx/38-worktree.domain/21-occupancy-claim.adr.md).
- [escaped-filesystem-diagnostics](tests/occupancy-store.compliance.l1.test.ts): ALWAYS: a claim diagnostic reporting a failed filesystem operation escapes the caught error's message where the store joins it to the store's own error code, so the code survives verbatim and the message reaches no terminal as the bytes it carried.

## Audit: store boundaries

- state-api-path-addressing: NEVER: occupancy I/O composes `.spx/worktrees/` paths itself — addressing comes from the state scope-addressing API, per [spx/17-state.adr.md](spx/17-state.adr.md).
- no-agent-named: NEVER: this spec names a concrete coding agent, an agent-specific environment variable, or a host multiplexer.
