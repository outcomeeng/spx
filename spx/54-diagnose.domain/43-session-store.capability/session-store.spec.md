---
id: 01a27480-1101-7a41-8b3d-2c9e5a7f0101
---

# Session Store Check

PROVIDES the `session-store` diagnose behavior — reporting the informational count of doing sessions without a matching live worktree claim, classifying every successful `.spx/` session-store gather as healthy, and pairing gather errors with an unknown verdict and safe remediation for both the whole-product diagnose report and the domain-owned session-store diagnostic provider
SO THAT the `spx diagnose` engine in [spx/54-diagnose.domain/diagnose.spec.md](spx/54-diagnose.domain/diagnose.spec.md)
CAN fold session-store health into the overall environment verdict

## Test.Mapping: [session-store-classification](tests/session-store.mapping.l1.test.ts)

The `session-store` check maps each session-store gather reading to a fixed verdict, bucket, and safe remediation hint that never recommends releasing a session.

| Case       | Observed session-store reading                               | Verdict and bucket             |
| ---------- | ------------------------------------------------------------ | ------------------------------ |
| consistent | successful gather regardless of orphaned doing-session count | `consistent`, bucket `healthy` |
| unknown    | session-store gather error                                   | `unknown`, bucket `unknown`    |

## Test.Mapping: [session-store-snapshot](tests/session-store-snapshot.mapping.l1.test.ts)

The `session-store` snapshot reading joins doing sessions to the shared worktree pool snapshot's normalized live claim set and classifies the derived reading.

| Case            | Snapshot and doing-session inputs                                                 | Derived reading and verdict                                                                     |
| --------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| live-claim-join | non-errored snapshot with normalized live claims (including exported live claims) | preserves unmatched doing-session count as informational output; `consistent`, bucket `healthy` |

## Audit: session store boundaries

- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
