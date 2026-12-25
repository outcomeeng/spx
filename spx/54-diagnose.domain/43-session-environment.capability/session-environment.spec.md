---
id: 01a27378-bd88-771d-aee2-cd7d02adc0bd
---

# Session Environment Check

PROVIDES the `session-environment` diagnose behavior — classifying the agent session the spec-tree `SessionStart` hook establishes from the agent session identity, claim-path signal, and the shared worktree pool snapshot's occupancy of the current worktree, pairing each verdict with a remediation hint for both the whole-product diagnose report and the domain-owned session-environment diagnostic provider
SO THAT the `spx diagnose` engine in [spx/54-diagnose.domain/diagnose.spec.md](spx/54-diagnose.domain/diagnose.spec.md)
CAN fold session-environment health into the overall environment verdict

## Test.Mapping: [session-environment-classification](tests/session-environment.mapping.l1.test.ts)

The `session-environment` check maps observed session identity, claim-path signal, and current-worktree occupancy readings to a fixed verdict, bucket, and remediation hint.

| Case           | Observed session identity, claim-path signal, and worktree state                                                            | Verdict and bucket                        |
| -------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| working        | identity present in shell environment or live claim session id and current worktree reads `running` (any claim-path signal) | `working`, bucket `healthy`               |
| identity-only  | identity present while current worktree does not read `running` (any claim-path signal)                                     | `identity-only`, bucket `degraded`        |
| silent-no-op   | claim-path signal is present but establishes neither identity nor a `running` worktree                                      | `silent-no-op`, bucket `broken`           |
| not-applicable | no claim-path signal, no identity, and no `running` worktree                                                                | `not-applicable`, bucket `not-applicable` |
| unknown        | observation command errors, or current worktree reads `running` while identity is absent from both shell env and live claim | `unknown`, bucket `unknown`               |

## Test.Mapping: [session-environment-snapshot](tests/session-environment-snapshot.mapping.l1.test.ts)

The session-environment reading derives the current worktree's claimed state and claim-carried session identity from the shared worktree pool snapshot, then classifies the derived reading with the same verdict and bucket mapping.

| Case             | Worktree pool snapshot entry for current worktree | Derived reading and classification                           |
| ---------------- | ------------------------------------------------- | ------------------------------------------------------------ |
| claimed-entry    | current worktree entry is `running` with claim id | claimed state `running` and claim-carried session id applied |
| free-entry       | current worktree entry is `free`                  | unclaimed worktree state classified with shell identity      |
| snapshot-errored | worktree pool snapshot failed                     | classifies as `unknown`, bucket `unknown`                    |

## Test.Mapping: [session-environment-claim-merge](tests/session-environment-probe.mapping.l1.test.ts)

A live claim named by `SPX_WORKTREE_CLAIM_PATH` merges into the session-environment reading before classification only when its claim filename matches the current worktree.

| Case                 | Claim-path file state                                     | Merged reading effect                                             |
| -------------------- | --------------------------------------------------------- | ----------------------------------------------------------------- |
| matching-live-claim  | live claim whose filename matches the current worktree    | marks current worktree `running` and supplies live claim identity |
| mismatched-claim     | claim filename does not match the current worktree        | ignored without altering current worktree occupancy               |
| missing-or-dead-file | claim path absent, unreadable, or owned by a dead process | ignored without marking worktree `running`                        |

## Audit: session environment boundaries

- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer; concrete coding-agent session identity signals belong to child substrates under `spx/33-harness-environment.substrate/`.
