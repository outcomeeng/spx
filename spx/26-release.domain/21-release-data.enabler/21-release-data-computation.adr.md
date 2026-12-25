# Release Data Computation

CONSTRAINS how release data is assembled from a product's git history
TO a pure composition function in `src/domains/release/` over generic git-plumbing queries in `src/lib/git/`, which returns one typed `ReleaseData` record, under [spx/26-release.domain/18-release-architecture.adr.md](spx/26-release.domain/18-release-architecture.adr.md) and [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md)
SO THAT release notes, documentation sync, and publish dispatch read one version, one range, and one set of changed paths, and the queries stay free of release policy

## Verification

### Audit: composition

- pure-composition: ALWAYS: release-data composition is a pure function in `src/domains/release/` that takes the product directory, the package version, and an injected `GitDependencies` runner as inputs and returns a `ReleaseData` record
- same-state-same-record: ALWAYS: release data is a pure function of the product repository at a resolved ref: identical repository state, product directory, and package version yield an identical `ReleaseData` record carrying that exact endpoint
- boundary-around-runner: ALWAYS: release-data composition wraps the injected `GitDependencies` runner in its source-owned local-operation boundary before passing it to ref resolution or any release git-plumbing query
- queries-get-boundary: ALWAYS: every git-plumbing query used by release-data computation receives the release-data local-operation boundary rather than the caller's unrestricted runner
- caller-supplied-version: ALWAYS: the package version reaches release-data computation as a caller-supplied input resolved from the product working tree's `package.json`, never the spx executable's own compiled-in version
- single-release-data-contract: ALWAYS: `ReleaseData` is the single typed contract carrying the package version, the resolved release-endpoint commit, the previous release tag, the commits in that range, the version delta, and the changed paths that downstream release children read

### Audit: git queries

- git-queries: ALWAYS: release git-plumbing queries — release-tag listing, commit listing between two refs, and commit-history touched-path listing over the same ref range — live in `src/lib/git/` and reuse the `GitDependencies` runner, so they verify in isolation with no ambient git state
- queries-report-git: ALWAYS: a release git-plumbing query reports only the tags, commits, or commit-history touched paths that git reports for the refs it is given; it holds no release-tag selection or version-delta logic
- no-policy-in-queries: NEVER: a release git-plumbing query embeds release-tag selection or version-delta classification — previous-tag resolution and delta classification belong to the composition function
- no-net-diff: NEVER: release changed-path discovery substitutes a committed-range net diff for the paths touched by the release commit history
- git-query-tests: ALWAYS: level-1 git-plumbing scenarios and combinatorial properties use a controlled `GitDependencies` implementation and perform no process or filesystem operation, and one level-2 case exercises the injected runner against an isolated real repository, per [spx/12-test-levels.adr.md](spx/12-test-levels.adr.md)
- no-module-substitution: NEVER: `vi.mock()`, `jest.mock()`, or filesystem mocking replaces the injected `GitDependencies` boundary in release-data evidence
