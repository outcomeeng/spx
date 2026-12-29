---
id: 01a27480-1103-7c43-ad5f-4e1a7c9b0303
---

# Worktree Pool Check

PROVIDES the `worktree-pool` diagnose behavior — classifying the git worktree layout and canonical-checkout branch standing from the shared worktree pool snapshot, reporting how many worktrees are `running` versus `free` as information, and pairing each verdict with a remediation hint for both the whole-product diagnose report and the domain-owned worktree-pool diagnostic provider
SO THAT `spx diagnose`
CAN fold worktree-pool health into the overall environment verdict

## Test.Mapping: worktree-pool-classification

The `worktree-pool` check maps worktree layout and canonical-checkout branch standing readings to a fixed verdict, bucket, and non-empty remediation hint, keeping `running` and `free` occupancy counts informational. Precedence runs in order: errored snapshot; one or more linked worktrees on a non-bare repository; lone working tree, which is `compliant`; then for a bare-repository pool: missing designated main checkout, missing default branch or failed branch probe, detached designated main checkout, designated main checkout on the wrong branch, else `compliant`.

| Case                       | Observed worktree layout and canonical-checkout standing                                                                                                                  | Verdict and bucket                            | Remediation hint                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------- |
| compliant                  | lone working tree, or bare-repository pool whose designated main checkout is attached to the default branch                                                               | `compliant`, bucket `healthy`                 | non-empty hint stating worktree layout is compliant and no action is needed            |
| non-compliant              | one or more linked worktrees attached to a non-bare repository                                                                                                            | `non-compliant`, bucket `broken`              | non-empty hint directing conversion to a bare-repository pool or removing linked trees |
| main-checkout-missing      | bare-repository pool with no designated main checkout                                                                                                                     | `main-checkout-missing`, bucket `broken`      | non-empty hint directing creation of the main checkout attached to the default branch  |
| main-checkout-detached     | bare-repository pool whose designated main checkout has detached `HEAD`                                                                                                   | `main-checkout-detached`, bucket `broken`     | non-empty hint directing attaching the designated main checkout to the default branch  |
| main-checkout-wrong-branch | bare-repository pool whose designated main checkout is attached to a branch other than the default branch                                                                 | `main-checkout-wrong-branch`, bucket `broken` | non-empty hint directing switching the designated main checkout to the default branch  |
| unknown                    | snapshot gathering errored, or bare-repository pool with designated main checkout where default-branch resolution returned null or canonical-checkout branch probe failed | `unknown`, bucket `unknown`                   | non-empty hint directing re-run and inspection of `git worktree list` and claims       |

## Test.Mapping: worktree-pool-snapshot

The shared worktree pool snapshot derives worktree layout, canonical-standing, and `running`/`free` occupancy fields and classifies them through the `worktree-pool` verdict and bucket mapping. Every snapshot that did not error reports `running` as the number of worktrees with a live claim and `free` as the number with a missing or dead claim, whatever the verdict.

| Case                       | Shared worktree pool snapshot inputs                                                                            | Derived verdict, bucket, and occupancy                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| bare-compliant             | bare pool with designated main checkout on default branch, live claim on one worktree and dead claim on another | `compliant`, bucket `healthy`; `running` 1, `free` 1                                              |
| lone-working-tree          | non-bare repository with a single working tree and no linked worktrees                                          | `compliant`, bucket `healthy`; `running` 0, `free` 1 (or `running` 1, `free` 0 when live-claimed) |
| non-bare-linked            | non-bare repository with exactly one linked worktree and no live claims                                         | `non-compliant`, bucket `broken`; `running` 0, `free` 2                                           |
| main-checkout-missing      | bare pool whose active worktrees omit the designated main checkout                                              | `main-checkout-missing`, bucket `broken`                                                          |
| main-checkout-detached     | bare pool whose designated main checkout reports detached `HEAD`                                                | `main-checkout-detached`, bucket `broken`                                                         |
| main-checkout-wrong-branch | bare pool whose designated main checkout reports a branch other than the resolved default branch                | `main-checkout-wrong-branch`, bucket `broken`                                                     |
| default-branch-unavailable | bare pool with designated main checkout where default-branch resolution returns null                            | `unknown`, bucket `unknown`                                                                       |
| branch-probe-failed        | bare pool with designated main checkout where symbolic-HEAD observation fails                                   | `unknown`, bucket `unknown`                                                                       |
| snapshot-errored           | git worktree facts unreadable, or any occupancy claim file unreadable                                           | `unknown`, bucket `unknown`; `running` 0, `free` 0                                                |

## Test.Property: worktree pool occupancy

- occupancy-preserves-compliant: Adding a free worktree to a compliant bare-repository pool keeps it `compliant`, raises `free` by one and leaves `running` as it is; a dead claim on a free worktree changes nothing; a compliant pool in which every worktree is `running` stays `compliant`.

## Audit: worktree pool boundaries

- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
