# Issues: GitHub CI

## A failed test shard names no failing test

**Evidence:** Test shard 3/4 of the Deterministic Verification workflow ran four times on two pull
requests that changed `ISSUES.md` files and status claims alone:

| Pull request | Commit      | Run                                                                     | Result |
| ------------ | ----------- | ----------------------------------------------------------------------- | ------ |
| #879         | `73ddb8b6f` | <https://github.com/outcomeeng/spx/actions/runs/51487296201>, attempt 1 | failed |
| #879         | `73ddb8b6f` | <https://github.com/outcomeeng/spx/actions/runs/51487296201>, attempt 2 | failed |
| #880         | `1dd97b131` | <https://github.com/outcomeeng/spx/actions/runs/51489230294>            | passed |
| #880         | `40e3cda5c` | <https://github.com/outcomeeng/spx/actions/runs/51492157947>            | passed |

The shard also passed on a local run at `73ddb8b6f`. The log of the first failed attempt holds the
run token, the terminal status `failed` and the list of selected test files, and names no failing
test. `spx verification test run --export-dir` exports the sealed journal of a failed run too, but
the step "Upload shard bundle" in `.github/workflows/deterministic-verification.yml` has no `if:`
condition, so GitHub skipped it in both failed attempts and the journal was lost with the runner.

**Impact:** the cause of a failure that does not repeat locally cannot be found from what CI keeps.
The cause of the two failures above is unknown.

**Settlement condition:** a failed shard names each failing test in its log, or CI keeps the shard's
journal, which records them, when the shard fails.
