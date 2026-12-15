---
id: 01a27480-1102-7b42-9c4e-3d0f6b8a0202
---

# Spx Reachability Check

PROVIDES the `spx-reachability` diagnose behavior — classifying the `spx` CLI against the resolved version floor from its `PATH` resolution and reported version, pairing each verdict with a remediation hint for both the whole-product diagnose report and the domain-owned spx-reachability diagnostic provider
SO THAT the `spx diagnose` engine in [spx/54-diagnose.domain/diagnose.spec.md](spx/54-diagnose.domain/diagnose.spec.md)
CAN fold spx tool health into the overall environment verdict

## Test.Mapping: [spx-reachability-classification](tests/reachability.mapping.l1.test.ts)

The `spx-reachability` check maps `PATH` resolution, reported version, probe outcome, and optional version floor to a fixed verdict, bucket, and remediation hint.

| Case                  | Observed `spx` probe and floor readings                               | Verdict and bucket               |
| --------------------- | --------------------------------------------------------------------- | -------------------------------- |
| reachable             | resolved on `PATH` with semver version at or above resolved floor     | `reachable`, bucket `healthy`    |
| below-floor           | resolved on `PATH` with semver version below resolved floor           | `below-floor`, bucket `degraded` |
| unreachable           | absent from `PATH` regardless of whether a floor is resolved          | `unreachable`, bucket `broken`   |
| present-without-floor | resolved on `PATH` when no version floor is resolved                  | `present`, bucket `healthy`      |
| errored-probe         | probe reading errored regardless of resolved floor                    | `unknown`, bucket `unknown`      |
| uncomparable-version  | resolved on `PATH` with a present floor, version absent or non-semver | `unknown`, bucket `unknown`      |

## Test.Property: reachability readings

- [verbatim-path-and-version](tests/reachability-readings.property.l1.test.ts): A `reachable` or `below-floor` verdict reports the resolved `spx` path and version verbatim in the check's readings.

## Audit: spx reachability boundaries

- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
