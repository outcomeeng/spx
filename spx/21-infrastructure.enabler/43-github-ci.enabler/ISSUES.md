# Issues: GitHub CI

## A failed test shard names no failing test

**Evidence:** Test shard 3/4 of the Deterministic Verification workflow ran 23 times on 2026-12-24 and
failed three times. The commits it ran on differ from each other only in `ISSUES.md` files, status
claims and workflow files. The three failures:

| Pull request | Commit      | Run                                                                     | Tests took |
| ------------ | ----------- | ----------------------------------------------------------------------- | ---------- |
| #879         | `73ddb8b6f` | <https://github.com/outcomeeng/spx/actions/runs/51487296201>, attempt 1 | 149 s      |
| #879         | `73ddb8b6f` | <https://github.com/outcomeeng/spx/actions/runs/51487296201>, attempt 2 | 146 s      |
| #882         | `d24ec95b9` | <https://github.com/outcomeeng/spx/actions/runs/51531892366>, attempt 1 | 175 s      |

The shard also passed on a local run at `73ddb8b6f`. The log of a failed attempt holds the run token,
the terminal status `failed` and the list of selected test files, and names no failing test.
`spx verification test run --export-dir` exports the sealed journal of a failed run too, but the step
"Upload shard bundle" in `.github/workflows/deterministic-verification.yml` has no `if:` condition, so
GitHub skipped it in all three failed attempts and the journals were lost with the runners.

The 23 runs by the machine they ran on, as the package mirror in each log shows it:

| Machine | Failed | Passed | Tests took     |
| ------- | ------ | ------ | -------------- |
| Azure   | 3      | 8      | 143 s to 197 s |
| Amazon  | 0      | 12     | 102 s to 119 s |

Three leads were followed, and none explains the failures:

- **A slow machine.** Two runs on Azure took 186 s and 197 s, longer than any failure, and passed. If
  chance alone picked the machines, all three failures would land on Azure in about 9 of 100 cases.
- **The pull request event.** A pull request selects the journal backend `github-pr` and a push
  `local`. All three failures ran with `github-pr`, and so did four of the runs that passed on Azure.
- **A test that fails by chance.** `no-overwrite-no-escape` of
  `spx/25-outcomeeng.enabler/31-changes.enabler/32-change-drafts.enabler` is in this shard. The
  `ISSUES.md` of that Node records its fault. Its generator drew a valid identifier as the
  invalid one for 213 of 20,000 seeds, which is about one run in a hundred, so it can explain one of
  the failures and hardly all three.

Ten of the 23 runs searched for the failure on the branch `work/diagnose-shard-3`, where a failed shard
keeps its journal: five on a push, <https://github.com/outcomeeng/spx/actions/runs/51533446082>, and
five on the draft #883, <https://github.com/outcomeeng/spx/actions/runs/51537641227>. All ten passed.

**Impact:** the cause of a failure that does not repeat cannot be found from what CI keeps. The cause of
the three failures above is unknown.

**Settlement condition:** a failed shard names each failing test in its log, or CI keeps the shard's
journal, which records them, when the shard fails.
