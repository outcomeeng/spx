---
id: 01a27480-1102-7b42-9c4e-3d0f6b8a0202
---

# Spx Reachability Check

PROVIDES the `spx-reachability` diagnose behavior — classifying the `spx` CLI against the resolved version floor from its `PATH` resolution and reported version, pairing each verdict with a remediation hint for both the whole-product diagnose report and the domain-owned spx-reachability diagnostic provider
SO THAT `spx diagnose`
CAN fold spx tool health into the overall environment verdict

## Test.Mapping: spx-reachability-classification

The `spx-reachability` check maps `PATH` resolution, reported version, probe outcome, and optional version floor to a fixed verdict, bucket, and non-empty remediation hint. Precedence runs in order: an errored probe wins over an absent `spx`, that over an absent floor, that over a version or floor that cannot be compared, and that over `reachable` and `below-floor`.

| Case                  | Observed `spx` probe and floor readings                                                                                                                                                                | Verdict and bucket               | Remediation hint                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- | ------------------------------------------------------------------------ |
| reachable             | resolved on `PATH` with a leading `MAJOR.MINOR.PATCH` (optional prerelease; trailing text ignored) at or above the resolved floor by Semantic Versioning precedence                                    | `reachable`, bucket `healthy`    | non-empty hint stating `spx` meets the floor and no action is needed     |
| below-floor           | resolved on `PATH` with a leading `MAJOR.MINOR.PATCH` (optional prerelease; trailing text ignored) below the resolved floor by Semantic Versioning precedence, a prerelease below its release included | `below-floor`, bucket `degraded` | non-empty hint directing update of `spx` to at least the required floor  |
| unreachable           | absent from `PATH` regardless of whether a floor is resolved                                                                                                                                           | `unreachable`, bucket `broken`   | non-empty hint directing installation of `spx` on `PATH`                 |
| present-without-floor | resolved on `PATH` when no version floor is resolved (any or unread version)                                                                                                                           | `present`, bucket `healthy`      | non-empty hint stating presence only with no floor configured            |
| errored-probe         | probe reading errored regardless of resolved floor                                                                                                                                                     | `unknown`, bucket `unknown`      | non-empty hint directing re-run and inspection of floor, `PATH`, version |
| uncomparable-version  | resolved on `PATH` with a floor resolved where the version is absent or has no leading `MAJOR.MINOR.PATCH`, or the floor has none (an empty floor included)                                            | `unknown`, bucket `unknown`      | non-empty hint directing re-run and inspection of floor, `PATH`, version |

## Test.Property: reachability readings

- verbatim-readings: Every verdict reports the resolved `spx` path, version, and floor verbatim in the check's readings, and a fixed sentinel for each one that is missing.

## Audit: spx reachability boundaries

- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
