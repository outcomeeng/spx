# Issues: Dependency Updates

## Updates behind main do not merge, because the rebase Assertion and main's ruleset contradict each other

**Evidence:** two rules in force on 2026-12-24 exclude each other:

- An Assertion of this Node says that an update branch is rebased onto its base branch only when it
  conflicts, so that merging one update leaves the results of every other open update intact.
  `renovate.json` carries it out with `"rebaseWhen": "conflicted"`.
- The ruleset "main: up-to-date deterministic verification", active since 2026-11-16, requires seven
  checks on a branch that is level with `main`. Renovate cannot merge a branch behind
  `main`, whatever its results.

So each merge into `main` stops every other open update, and Renovate does not rebase an update because
it is behind. It rebuilds the branch on the current `main` when the update conflicts, when a newer
version is released, or when somebody asks for it.

On 2026-12-24 all ten open pull requests of Renovate stood behind `main`:

| Pull requests                | Required checks at their heads | What holds them                                                 |
| ---------------------------- | ------------------------------ | --------------------------------------------------------------- |
| #457                         | all seven passed               | standing behind `main`, and a pending `renovate/stability-days` |
| #765, #768, #781, #808, #877 | all seven passed               | standing behind `main` alone                                    |
| #757, #762, #764, #809       | at least one failed            | standing behind `main`, and failures                            |

The ten fill `prConcurrentLimit`, which is 10. Renovate's dependency dashboard listed four further
updates as rate-limited: lefthook, markdownlint-cli2, vite and typescript-eslint.

**Impact:** the Assertion that every non-major update merges once its checks pass does not hold for an
update that falls behind `main`. Updates pile up, and new ones wait for a free place.

**Settlement condition:** the Assertion, `renovate.json` and the ruleset agree, and an update that has
fallen behind `main` merges once its checks pass, with nobody touching its branch. Two ways lead
there, each at a price:

- The Assertion and the setting change, so that Renovate rebases an update whenever it falls behind
  `main`. <https://github.com/outcomeeng/spx/pull/752> holds the setting. Each merge
  into `main` then starts the checks of every open update again.
- The ruleset stops requiring a branch that is level with `main`. An update can then merge on results
  from before the last merge. #750 and #746 did so on 2026-11-16, and the description of #752 names
  them as the cause of the failed "Test + status projection" job on `main` that followed.
