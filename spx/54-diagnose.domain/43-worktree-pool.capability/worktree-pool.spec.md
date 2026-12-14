---
id: 01a27480-1103-7c43-ad5f-4e1a7c9b0303
---

# Worktree Pool Check

PROVIDES the `worktree-pool` diagnose behavior — classifying the git worktree layout and canonical-checkout branch standing from the shared worktree pool snapshot, reporting how many worktrees are `running` versus `free` as information, and pairing each verdict with a remediation hint for both the whole-product diagnose report and the domain-owned worktree-pool diagnostic provider
SO THAT the `spx diagnose` engine in [spx/54-diagnose.domain/diagnose.spec.md](spx/54-diagnose.domain/diagnose.spec.md)
CAN fold worktree-pool health into the overall environment verdict

## Test.Mapping: [worktree-pool-classification](tests/worktree-pool.mapping.l1.test.ts)

The `worktree-pool` check maps worktree layout and canonical-checkout branch standing readings to a fixed verdict, bucket, and remediation hint.

| Case          | Observed worktree layout and canonical-checkout standing                                                                                           | Verdict and bucket               |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| compliant     | lone working tree, or bare-repository pool whose designated main checkout is attached to the resolved default branch                               | `compliant`, bucket `healthy`    |
| non-compliant | linked worktrees on a non-bare repository, missing designated main checkout, detached designated main checkout, or main checkout on another branch | `non-compliant`, bucket `broken` |
| unknown       | gathering, default-branch resolution, or canonical-branch observation errored                                                                      | `unknown`, bucket `unknown`      |

## Test.Mapping: [worktree-pool-snapshot](tests/worktree-pool-snapshot.mapping.l1.test.ts)

The shared worktree pool snapshot derives worktree layout reading fields and classifies them through the `worktree-pool` verdict and bucket mapping.

| Case                            | Shared worktree pool snapshot inputs                                                                              | Derived classification                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| snapshot-derived-classification | git facts, canonical-checkout designation, default-branch resolution, canonical-branch observation, and occupancy | populates layout reading fields and classifies with the same verdict/bucket |

## Test.Property: worktree pool occupancy

- [free-or-dead-claim-preserves-compliant](tests/worktree-pool-snapshot.property.l1.test.ts): Adding a free worktree or dead claim to an otherwise compliant layout never degrades the verdict and only changes the reported `running` and `free` occupancy counts.

## Audit: worktree pool boundaries

- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
