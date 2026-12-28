# Dependency Updates

PROVIDES a repository-root Renovate configuration that raises pull requests for outdated and vulnerable dependencies — routine updates held until a minimum release age and throttled by per-hour and concurrency limits, vulnerability fixes at any time
SO THAT the product's shipped artifacts and development toolchain
CAN stay on current, advisory-clear dependency versions without manual tracking

## Assertions

### Compliance

- ALWAYS: a repository-root Renovate configuration raises pull requests for outdated and vulnerable dependencies ([audit])
- ALWAYS: vulnerability-driven updates raise pull requests at any time, except those that wait for manual approval, and carry a security label ([audit])
- ALWAYS: routine updates across every manager are withheld until a release reaches a minimum age, with independently released updates each waiting on their own release rather than on a shared clock an unrelated release restarts, while packages published together from one source share a single wait and vulnerability fixes bypass the wait ([audit])
- ALWAYS: every non-major update merges automatically once its continuous-integration checks pass, whatever manager declares it and whatever dependency type it carries, except a routine update whose release date Renovate cannot read, such as a new digest behind the moving tag of a third-party action: the wait for the minimum age never ends for it, so the Maintainer checks its release and merges it by hand; every major-version update and every update of the pnpm package manager, a vulnerability fix included, waits for manual approval before its pull request opens ([audit])
- ALWAYS: automerges of routine updates and of vulnerability fixes alike execute at any hour ([audit])
- ALWAYS: Renovate rebases an update branch onto its base branch whenever the branch falls behind it, whether or not the two conflict, so an update merges on continuous-integration results from the current base branch and none stays open only because another merged first ([audit])
- ALWAYS: third-party GitHub Actions are referenced by a pinned commit digest, while the product's own outcomeeng/gh-actions reusable workflows are referenced at their development branch and excluded from digest pinning, so the product integrates changes to the actions it controls without a per-change pull request ([audit])
- NEVER: a second automated tool raises dependency pull requests alongside Renovate — Dependabot security updates stay disabled while Dependabot alerts remain the advisory source Renovate consumes ([audit])

### Test.Compliance: approval before the pull request

- approval-outside-security-settings: ALWAYS: `renovate.json` sets the mode `silent` for every major update and for every update of `pnpm`, in package rules outside `vulnerabilityAlerts`. The settings Renovate forces on a vulnerability fix switch the dashboard approval off and leave the mode as it is, so such a fix still waits for its checkbox.
