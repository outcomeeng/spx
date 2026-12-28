# Issues — Property Test Harness

## FOLLOW-UP [consistency]: migrating existing property tests onto the harness shifts run-count budgets

**Reference:** `testing/harnesses/property/property.ts` defines `PROPERTY_RUN_COUNTS` as `standard: 100`, `small: 25`. Pre-existing property tests pass test-owned run counts through `fc.assert` — `testing/generators/literal/literal.ts` declares `LITERAL_PROPERTY_RUN_COUNT = 32` and `LITERAL_SMALL_PROPERTY_RUN_COUNT = 5`, consumed across `spx/41-test.enabler/**` and `spx/41-validation.enabler/**` property tests.

**Issue:** Those callers already violate `spx/no-test-owned-domain-constants` and should migrate to `assertProperty`. On migration they adopt the harness tiers (100 / 25) in place of their current counts (32 / 5), changing each test's run-count budget. The migration is not scoped or tracked anywhere.

**Resolution condition:** When migrating a node's property tests onto `assertProperty`, confirm the harness `standard`/`small` tiers are acceptable for that node's runtime budget, or extend the classification with a tier the node needs, and remove the node's test-owned run-count constants. Track each migration with the owning node; this harness node only provides the runner.

## A property failure message names the seed and omits the shrunk counterexample

`PropertyFailureError` in `testing/harnesses/property/property.ts` stores the shrunk counterexample on its `counterexample` field and builds its message from the run count and the seed alone: "Property failed after N runs (seed S). Replay the failing case with SPX_PROPERTY_SEED=S." A test runner prints a thrown error's message and its cause, and prints none of its custom fields. The runner output of a failing property therefore names the seed and the assertion that failed on the shrunk input, and never the input itself. The scenario "throws carrying the shrunk counterexample and the seed of the run" in [`spx/22-test-environment.enabler/32-property-harness.enabler/property-harness.md`](property-harness.md) holds, because the field is set; the field is not part of what a reader of the runner output sees.

The failing run of `tests/verifier.compliance.l1.test.ts` under `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler` shows the gap. Its recorded output reads "Property failed after 17 runs (seed 728871692). Replay the failing case with SPX_PROPERTY_SEED=728871692." followed by "expected [] to strictly equal [ 1 ]", with no generated value. Finding the failing input took a separate `fc.sample` of the same arbitrary shape at that seed, whose 17th draw was `{"kind":"-C","id":"I9HE7"}`.

**Impact:** a failure reproduced from a seed shows the failed expectation without the input that broke it, so each diagnosis repeats the replay and the sampling by hand, and a failure recorded in a verification run journal carries the seed alone.

**Settlement condition:** the message of a thrown `PropertyFailureError` names the shrunk counterexample in a bounded, escaped form beside the seed, and a scenario in `tests/property-harness.scenario.l1.test.ts` proves that the message of a failing property contains the counterexample the failure carries.

**Evidence:** `testing/harnesses/property/property.ts` `PropertyFailureError` and `failureFrom`; `spx/22-test-environment.enabler/32-property-harness.enabler/tests/property-harness.scenario.l1.test.ts`; the recorded failure of seed 728871692 in verification run `run-2026-10-25_18-26-30-799-aef9d27204a3.jsonl`.

## No linked test fails when a run ignores the seed it reports

`assertProperty` in `testing/harnesses/property/property.ts` resolves a seed and reports it on failure, and no linked test checks that fast-check runs under that seed. Passing a fixed seed of 42 to both `fc.check` calls leaves all 19 tests of the four linked test files passing. The replay test compares counterexamples of an always-false predicate over `fc.integer()`, which shrink to `[0]` under every seed. The fixed-seed property compares two runs that share the mutated constant. The reported seed field carries the value `resolveSeed` returns, not the seed fast-check used.

**Evidence:** the SPX Advisor's Evidence Audit run `2026-11-21_07-22-12-704-9fec7ec3d21a`, sealed at `4e763f0fbfc4c56fc9c1ea9a9f4f721b0f75497c`, with the fixed-seed mutation above.

**Impact:** the Scenario "Given `SPX_PROPERTY_SEED` holds an integer, when the harness runs, then the run uses that seed" and the invariant of [spx/22-test-environment.enabler/32-property-harness.enabler/21-property-runner.adr.md](spx/22-test-environment.enabler/32-property-harness.enabler/21-property-runner.adr.md) that the seed passed to a run is the seed reported when it fails stand without falsifying evidence, so a run that ignores its seed would reproduce no failure while every test passes.

**Settlement condition:** a linked test fails when the run ignores the resolved seed, for example by showing that the case sequence under `SPX_PROPERTY_SEED=s` equals fast-check's own sequence for seed `s`.

## A needless type assertion stops the update of fast-check to 4.11.1

**Evidence:** with fast-check 4.11.1, `spx validation lint` reports an error at `testing/harnesses/property/property.ts` line 166, on the type assertion around `predicate` in the call of `fc.asyncProperty`: <https://github.com/outcomeeng/spx/actions/runs/52110084533/job/161130814939>. The version on `main` reports none. The commit `03829358e` on the branch `work/change-2122-fast-check-4.11.1` removes it; its tests have not run.

**Impact:** the update cannot merge. Removing the assertion changes no behavior, but recorded audits of 36 nodes read the file, and all of them have to be made again.

**Settlement condition:** the assertion is gone, and `spx validation lint` reports no error on the file with fast-check 4.11.1 or later. The removal goes along with the next change that renews those audits.
