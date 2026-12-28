# Issues: GitHub CI

## A failed test shard names no failing test

**Evidence:** Test shard 3/4 of the Deterministic Verification workflow ran 26 times on 2026-12-24 up to
10:11 UTC and failed four times. The commits it ran on differ from each other only in `ISSUES.md` files,
status claims, workflow files and `.claude/settings.json`. The four failures:

| Pull request | Commit      | Run                                                                     | Tests took |
| ------------ | ----------- | ----------------------------------------------------------------------- | ---------- |
| #879         | `73ddb8b6f` | <https://github.com/outcomeeng/spx/actions/runs/51487296201>, attempt 1 | 149 s      |
| #879         | `73ddb8b6f` | <https://github.com/outcomeeng/spx/actions/runs/51487296201>, attempt 2 | 146 s      |
| #882         | `d24ec95b9` | <https://github.com/outcomeeng/spx/actions/runs/51531892366>, attempt 1 | 175 s      |
| #885         | `127c168df` | <https://github.com/outcomeeng/spx/actions/runs/51562097590>, attempt 1 | 109 s      |

The shard also passed on a local run at `73ddb8b6f`. The log of a failed attempt holds the run token,
the terminal status `failed` and the list of selected test files, and names no failing test.
`spx verification test run --export-dir` exports the sealed journal of a failed run too, but the step
"Upload shard bundle" in `.github/workflows/deterministic-verification.yml` has no `if:` condition, so
GitHub skipped it in all four failed attempts and the journals were lost with the runners.

The 26 runs by the machine they ran on, as the package mirror in each log shows it:

| Machine | Failed | Passed | Tests took     |
| ------- | ------ | ------ | -------------- |
| Azure   | 3      | 10     | 122 s to 197 s |
| Amazon  | 1      | 12     | 102 s to 119 s |

Three leads were followed, and none explains the failures:

- **A slow machine.** The failure of #885 took 109 s on an Amazon machine. Two runs on Azure took 186 s and
  197 s, longer than any failure, and passed.
- **The pull request event.** A pull request selects the journal backend `github-pr` and a push `local`.
  All four failures ran with `github-pr`, and so did 13 of the runs that passed. All nine runs with
  `local` passed.
- **A test that fails by chance.** `no-overwrite-no-escape` of
  `spx/25-outcomeeng.enabler/31-changes.enabler/32-change-drafts.enabler` is in this shard. The
  `ISSUES.md` of that Node records its fault. Its generator drew a valid identifier as the
  invalid one for 213 of 20,000 seeds, which is about one run in a hundred, so it can explain one of
  the failures and hardly all four. The 67 test files of the shard that use the property harness passed 19
  local repetitions, each with new seeds.

Ten of the 26 runs searched for the failure on the branch `work/diagnose-shard-3`, where a failed shard
keeps its journal: five on a push, <https://github.com/outcomeeng/spx/actions/runs/51533446082>, and
five on the draft #883, <https://github.com/outcomeeng/spx/actions/runs/51537641227>. All ten passed.

**Impact:** the cause of a failure that does not repeat cannot be found from what CI keeps. The cause of
the four failures above is unknown.

**Settlement condition:** a failed shard names each failing test in its log, or CI keeps the shard's
journal, which records them, when the shard fails.

## An update of an action in the gate workflow makes three audits stale

`.github/workflows/deterministic-verification.yml` pins six third-party actions by digest, and Renovate raises a pull request for each new version. The audits `just-check-parity`, `light-run` and `sharded-test-and-projection-integrity` of this Node all read that file.

**Evidence:** the `read` lists of the three entries in `spx.status.json`. An update of `package.json` stops the same way today, because two audits of other Nodes read that file: the check "Test + status projection" of <https://github.com/outcomeeng/spx/pull/757> names those two entries and nothing else.

**Impact:** the next update of one of the six actions changes a file that the three audits read, so it cannot merge by itself, although it changes no step that they judge.

**Settlement condition:** an update that changes only the digest of a pinned action in that workflow leaves the three audits current, and a change of what the workflow runs still makes them stale.
