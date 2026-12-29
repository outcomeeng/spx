---
id: 01a2bf60-9b47-7229-a544-8aac39731a24
---

# Dependency Updates

PROVIDES a repository-root Renovate configuration that raises pull requests for outdated and vulnerable dependencies — routine updates held until a minimum release age and throttled by per-hour and concurrency limits, vulnerability fixes at any time, and major and `pnpm` updates only after manual approval
SO THAT the product's shipped artifacts and development toolchain
CAN stay on current, advisory-clear dependency versions without manual tracking

## Assertions

### Test.Compliance: approval before the pull request

- approval-outside-security-settings: ALWAYS: `renovate.json` sets the mode `silent` for every major update and for every update of `pnpm`, in package rules outside `vulnerabilityAlerts`, and sets no mode at its top level.

### Audit: raising updates

- updates-raised: ALWAYS: a repository-root Renovate configuration raises pull requests for outdated and vulnerable dependencies; a manager Renovate detects in this repository that the configuration switches off fails.
- vulnerability-fixes-any-time: ALWAYS: vulnerability-driven updates raise pull requests at any time, except those that wait for manual approval, and carry a security label; a schedule that limits one of them, a minimum age above zero, or a missing label fails.
- minimum-release-age: ALWAYS: routine updates across every manager are withheld until a release reaches a minimum age, with independently released updates each waiting on their own release, while packages published together from one source share a single wait and vulnerability fixes bypass the wait; a routine update that can be raised before the minimum age fails, and so does a group, inherited presets included, that puts independently released updates on one shared clock.
- manual-approval: ALWAYS: every major-version update and every update of the pnpm package manager, a vulnerability fix included, waits for manual approval before its pull request opens; a setting that opens one of them without approval fails.
- single-update-tool: NEVER: a second automated tool raises dependency pull requests alongside Renovate, while Dependabot alerts stay enabled as the advisory source Renovate consumes; a second tool that raises such pull requests, Dependabot security updates included, fails, and so do Dependabot alerts that are switched off.

### Audit: merging updates

- automatic-merge: ALWAYS: every non-major update of a dependency other than `pnpm` merges automatically once its continuous-integration checks pass, whatever manager declares it and whatever dependency type it carries, except as `unreadable-release-date` states; a rule that withholds the merge from any other of them fails.
- unreadable-release-date: ALWAYS: a routine update whose release date Renovate cannot read, such as a new digest behind the moving tag of a third-party action, does not merge automatically: its wait for the minimum age never ends, so the Maintainer checks its release and merges it by hand; a setting that merges it without that check fails.
- merge-at-any-hour: ALWAYS: automerges of routine updates and of vulnerability fixes alike execute at any hour; a schedule that limits either of them fails.
- rebase-when-behind: ALWAYS: Renovate rebases an update branch onto its base branch whenever the branch falls behind it, whether or not the two conflict, so an update merges on continuous-integration results from the current base branch and none stays open only because another merged first; a setting that leaves a branch behind its base fails.

### Audit: action references

- actions-pinned-by-digest: ALWAYS: third-party GitHub Actions are referenced by a pinned commit digest, while the product's own outcomeeng/gh-actions reusable workflows are referenced at their development branch and excluded from digest pinning, so the product integrates changes to the actions it controls without a per-change pull request; a third-party action referenced by a tag or a branch, or a digest pin on outcomeeng/gh-actions, fails.
