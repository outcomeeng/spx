---
id: 01a2b33f-f0d5-76ce-bfb0-b242c0b26938
malleability: spec
---

# Release Data

PROVIDES deterministic release data, computed from git without network access or LLM inference
SO THAT release-notes authoring, documentation sync, and publish dispatch
CAN operate on one accurate, reproducible description of what a release contains

## Assertions

### Test.Scenario: version and commits

- commit-body-kept:
  - Given a commit message with a multiline explanation
  - When release data is computed
  - Then the commit retains its subject and complete body
- package-version-carried:
  - Given a package version
  - When release data is computed
  - Then the release data carries that package version
- endpoint-commit-carried:
  - Given a symbolic or tagged release ref
  - When release data is computed
  - Then the release data carries the full commit identity of that release endpoint

### Test.Scenario: release range

- since-previous-tag:
  - Given a previous release tag exists
  - When release data is computed for a release at HEAD
  - Then it lists the commits between the most recent release tag preceding the release and HEAD
- tagged-release-commit:
  - Given the release commit is itself tagged
  - When release data is computed
  - Then the delta anchors on the prior release tag, so the release is not empty
- several-tags-on-release-commit:
  - Given the release commit carries more than one release tag
  - When release data is computed
  - Then the delta anchors on the prior release tag and on none of the tags at the release commit
- ends-at-tagged-ref:
  - Given a tagged release ref and later repository commits
  - When release data is computed for that ref
  - Then its commits and changed paths end at the tagged release commit
- no-previous-tag:
  - Given no previous release tag exists
  - When release data is computed
  - Then it reports the full commit history as the release contents, and the changed paths are the paths those commits touch

### Test.Scenario: changed paths

- paths-since-tag:
  - Given commits change paths since the previous release tag
  - When release data is computed
  - Then the changed paths are the paths those commits touch between that tag and HEAD
- merge-commit-path:
  - Given a merge commit introduces a path beyond either parent commit
  - When release data is computed
  - Then the changed paths include that path
- repeated-path-once:
  - Given a path is touched by more than one commit since the previous release tag
  - When release data is computed
  - Then it appears exactly once in the changed paths

### Test.Property: computation

- advancing-version-delta: The package version and the previous release tag determine the version delta, major, minor, or patch, for every release whose version advances beyond the previous tag
- same-state-same-data: The same repository state always produces the same release data

### Test.Compliance: offline computation

- local-git-only: NEVER: computing release data performs network access or invokes an LLM; every requested external operation outside the required local git operations is rejected before execution

### Audit: composition

- pure-composition: ALWAYS: release data is composed by a function in `src/domains/release/` from the product directory, the package version, the release ref and an injected git runner; a read of another input, such as the environment or a file, fails.
- operations-through-boundary: ALWAYS: every external operation of the computation passes the release-data boundary before it reaches the injected runner; a call of the runner around that boundary fails.
- caller-supplied-version: ALWAYS: the package version comes from the caller, who reads it from `package.json` of the product working tree; a use of the version compiled into spx fails.
- single-release-data-contract: ALWAYS: `ReleaseData` is the one type that carries release data to its readers; a reader that receives the commits, the range, the version delta or the changed paths in another type fails.
- no-client-in-computation: ALWAYS: the computation imports, builds and receives no network or model client; each such import or parameter fails.

### Audit: git queries

- git-queries: ALWAYS: the git queries of the computation stand in `src/lib/git/` and take the injected runner; a query that starts git another way fails, and so does one that lets the environment choose the repository.
- queries-report-git: ALWAYS: a git query reports what git reports for the refs it is given; a query that chooses the previous release tag or classifies the version delta fails.
- no-net-diff: NEVER: changed paths come from a net diff of the range; each use of one in their place fails.
- git-query-tests: ALWAYS: the level-1 tests of the queries use a controlled runner and start no process, and one level-2 case runs the injected runner on a temporary repository; a level-1 test that starts git fails.

### Test.Scenario: real boundary

- agrees-with-real-git:
  - Given a repository with two release tags, a merge commit between them that introduces a path beyond either parent, and commits after the later tag, once as scripted git answers and once as a temporary git repository
  - When release data is computed for the later tag of each
  - Then both computations return the same release data
