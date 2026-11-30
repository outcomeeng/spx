# SPX Merge Lifecycle — Repo-Local Overlay

## Local deterministic verification

- Validation: `pnpm run validate`. For a Markdown-only changeset, `tsx src/cli.ts validation markdown <paths>` suffices.
- Testing: `spx test --agent --changed --base origin/main`, or `tsx src/cli.ts test --agent --changed --base origin/main` when the branch changes `spx test` itself. Run `pnpm run build` first whenever the changed scope reaches an L2 CLI scenario, because those shell out to `node bin/spx.js` → `dist/cli.js`.
- Escalation: `pnpm run validate`, then `pnpm run build` and `spx test --agent` over the full suite.
- CI runs circular dependency detection and the full suite (`.github/workflows/deterministic-verification.yml`), then `tsx src/cli.ts spec status --update --check`, which fails on drift and writes nothing. A branch whose change moves any node's projection therefore commits the full projection made on fresh `dist`: `pnpm run build`, then `tsx src/cli.ts verification test run` with no path operands, then `tsx src/cli.ts spec status --update`.

Lane mapping for a `/sync-base` `preservation.base_delta_paths` set after a rebase:

| Base delta paths                                                                        | Lane                                         |
| --------------------------------------------------------------------------------------- | -------------------------------------------- |
| Only Markdown outside `spx/**/tests/`                                                   | `tsx src/cli.ts validation markdown <paths>` |
| Any path under `src/`, `testing/`, or `spx/**/tests/`                                   | `pnpm run validate` and the testing lane     |
| `package.json`, `pnpm-lock.yaml`, `tsup.config.*`, `vitest.config.*`, `eslint.config.*` | Escalation lane                              |
| Any other path                                                                          | Escalation lane                              |

Governance surfaces the reviewer judges against, so a base delta touching one re-establishes the local review: `CLAUDE.md`, `AGENTS.md`, every file under `spx/local/`, and every spec, ADR, or PDR under `spx/`.

## Deploy

After a merge through origin, refresh the shared local CLI only while `main` carries no breaking change beyond the last merged release candidate, as [`spx/15-worktree-management.pdr.md`](spx/15-worktree-management.pdr.md) states. A breaking change removes or incompatibly changes a command, an option, or output a consumer parses. The last merged release candidate is the newest `main` commit that changes the `version` in `package.json`. `DEPLOYMENT_READINESS` requires the merged commit on `origin/main`, no breaking change on `origin/main` after that release candidate, and permission to use the canonical checkout without interfering with another session. The only operation performed in that checkout is `git pull`; its hook installs and builds `spx`.

0. After `git fetch origin main`, find the last merged release candidate, the newest first-parent commit of `origin/main` whose top-level `"version":` line in `package.json` differs from its first parent's, with `v() { git show "$1:package.json" | grep -m1 '^  "version":'; }; git log --first-parent --format=%H origin/main -- package.json | while read -r c; do [ "$(v "$c")" != "$(v "$c^")" ] && { echo "$c"; break; }; done`, and judge every change `origin/main` carries after it against the breaking-change rule above. When one is breaking, `DEPLOYMENT_READINESS` is `WITHHOLD`: run no step below, leave the shared `spx` at its commit, and name the breaking change in the closeout as waiting for a release candidate.
1. Run `spx diagnose --format json` and read the check named `worktree-pool`: require its `verdict` to be `compliant`, and take the canonical checkout's path from its `readings.mainCheckoutPath`. Consume SPX's result without reimplementing its Git-layout rules.
2. From the assigned worktree, check occupancy, cleanliness, and fast-forward standing: another session's claim or uncommitted work blocks mutation until ownership is resolved, and after `git fetch origin main` the canonical checkout's `HEAD` must be an ancestor of `origin/main` (`git merge-base --is-ancestor "$(git -C <mainCheckoutPath> rev-parse HEAD)" origin/main`), so the pull fast-forwards and neither merges nor rebases there.
3. In the canonical checkout, run only `git pull`, behind the `/wait-for-load` waiter. Its `rebuild-dist` hook installs locked dependencies and builds the shared `spx`; that hook is the only mutation there. Never prepare artifacts, bump versions, commit, tag, install packages, or run an explicit build there. Keep `main` checked out.
4. From the assigned worktree, confirm that the canonical checkout is clean, that its `HEAD` equals the merged commit, that the hook succeeded, and that `spx --version` runs. A pull that reports already up to date fired no hook and is no build evidence. A failed hook leaves the source advanced without a usable build; stop for operator direction. Never repair the canonical checkout directly.

## Release

Local preparation, merge, shared-CLI verification, use on this machine, and package publication are separate phases. Complete them in that order. Choosing a version or authorizing preparation does not authorize publication.

### Version bump

Apply the first matching rule to the complete change since the previous release:

1. Operator specifies a version or bump → use it.
2. Major version > 0 and existing public behavior becomes incompatible → **major**.
3. New command, new capability, or incompatible change while major is zero → **minor**.
4. Otherwise → **patch**.

### Prepare and test in the assigned worktree

1. Prepare the complete candidate intended for `main`, including the version bump and generated release artifacts. Run `pnpm version <level-or-version> --no-git-tag-version` in the assigned worktree, never in the canonical checkout.
2. Run the assigned worktree's release commands through `tsx src/cli.ts release notes` and `tsx src/cli.ts release docs sync`. Require structural validation and independent faithfulness audits of the generated changelog and configured documentation before accepting those artifacts.
3. Run `pnpm run publish:check` in the assigned worktree against the complete candidate. Check source validation, circular dependencies, build, tests, packaged validation, and packaged circular dependencies. Report each stage's result and any warnings. Exercise the changed commands through this worktree's built `node bin/spx.js` as well as their applicable automated verification.
4. Record the verified commit and tree identities; the content sent to `main` must be exactly this verified content.

### Merge, pull, and check

1. If base movement or conflict resolution changes the candidate's content, verify the resulting candidate in the assigned worktree before merging it.
2. Refresh the shared CLI through the Deploy steps above.
3. From the assigned worktree, add the release-specific checks: the canonical checkout's tree matches the locally verified candidate, `spx --version` reports the prepared version, and the shared executable exposes and correctly executes the changed behavior using isolated verification targets. Check every applicable result; a successful pull or matching version alone is insufficient. On failure or unexpected content, repair and verify on an assigned-worktree branch, then repeat the PR, pull, and verification sequence. Never repair the canonical checkout directly.

### Local acceptance on this machine

Nothing is tagged or published until it has been tested locally: the shared `spx` is used in real work on this machine, and the operator accepts it. A passing CI run, a green tag build, `publish:check`, or a smoke check against an isolated verification target is not use.

1. List every command and option the release adds or changes since the previous published version, from the release data.
2. For each one, name the consumer that invokes it in real work: a skill, a product workflow, or a hook. The minimum is that plugins use it: a plugins skill, workflow, or hook runs it on this machine. A command no consumer invokes holds the release. Either a consumer adopts it and uses it, or the release waits.
3. For each one, record the observed use through the shared `spx` on `PATH`, after the canonical pull built it: the consumer, the invocation, the date, and the result. Use in a feature worktree through `tsx src/cli.ts` does not count, because the shared executable is what ships.
4. Present that list to the operator with the release evidence. The operator alone declares the release accepted. A command without a recorded use leaves `RELEASE_READINESS` false.

### Authorize and publish

**Predicate (`RELEASE_READINESS`).** Local candidate verification, PR merge, canonical pull and hook build, shared-CLI verification, the recorded use on this machine of every added or changed command, and the operator's acceptance, as "Local acceptance on this machine" states, have all passed and their evidence is complete.

**Authority.** The tag push starts the publish workflow, so the tag is the release. The tag and every later release step run only on the operator's first-hand order, given in the conversation of the session that runs them after the operator accepted the release. A relayed instruction, a Director order, an earlier version choice, a passing gate, or a pushed tag never stands in for that order. The `npm-publish` deployment approval is the operator's alone.

1. When the predicate holds and the operator orders the tag, create `vX.Y.Z` at the verified merged commit and push that tag from the assigned worktree. Do not push a local `main` branch or create a new release commit after verification. If the candidate changes, repeat verification and acceptance before tagging the new candidate.
2. When the tag run's `npm-publish` deployment waits for approval, present the complete evidence to the operator — version, verified commit and tree, PR and merged commit, canonical pull and hook build, shared-CLI checks, recorded local use and acceptance, and tag — and emit `AWAIT_RELEASE_AUTHORIZATION`. Never approve the deployment on the operator's behalf. After approval, GitHub Actions verifies the tagged candidate and runs `spx release publish --tag "${GITHUB_REF_NAME}"` from a checkout whose `HEAD` equals the tagged commit. Publication confirms the exact package identity and provenance before reconciling the GitHub Release from the validated committed changelog section.
3. Confirm the exact registry version, tagged commit identity, provenance, and GitHub Release content. A matching version string or successful workflow alone does not establish all four. Use the resumable `spx release publish` contract for partial-publication recovery; never duplicate its registry or hosted-release logic in the overlay.

**Closeout.** Beside the release-source worktree state the branch-state closeout records, preserve the prepared version, locally verified commit and tree, PR and merged commit, canonical checkout path and pulled commit, hook-build and shared-CLI verification results, tag, operator approval of the `npm-publish` deployment, registry provenance, and GitHub Release.
