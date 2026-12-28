---
id: 01a27480-1101-7a41-8b3d-2c9e5a7f0101
---

# Session Store Check

PROVIDES the `session-store` diagnose behavior — reporting the informational count of doing sessions without a matching live worktree claim, classifying every successful `.spx/` session-store gather as healthy, and pairing gather errors with an unknown verdict and safe remediation for both the whole-product diagnose report and the domain-owned session-store diagnostic provider
SO THAT `spx diagnose`
CAN fold session-store health into the overall environment verdict

## Test.Mapping: session-store-classification

The `session-store` check maps each session-store gather reading to a fixed verdict, bucket, informational orphaned count, and non-empty safe remediation hint that never recommends releasing a session.

| Case       | Observed session-store reading                               | Verdict and bucket             | Readings and remediation                                                                  |
| ---------- | ------------------------------------------------------------ | ------------------------------ | ----------------------------------------------------------------------------------------- |
| consistent | successful gather regardless of orphaned doing-session count | `consistent`, bucket `healthy` | `orphaned` equals the count; non-empty remediation stating no action needed, no release   |
| unknown    | session-store gather error                                   | `unknown`, bucket `unknown`    | `orphaned` reported; non-empty remediation to re-run and inspect session list, no release |

## Test.Mapping: session-store-snapshot

The `session-store` snapshot reading joins doing sessions (by normalized session id or normalized agent session id) to the shared worktree pool snapshot's normalized live claim set and classifies the derived reading.

| Case             | Snapshot and doing-session inputs                                                  | Derived reading, verdict, and bucket                                                           |
| ---------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| live-claim-join  | non-errored snapshot with normalized live claims (including matching live exports) | unmatched doing-session count preserved in `orphaned`; `consistent`, bucket `healthy`          |
| snapshot-errored | errored worktree pool snapshot                                                     | `errored` reading with `orphaned` zero; `unknown`, bucket `unknown` with safe remediation hint |

## Audit: session store boundaries

- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
