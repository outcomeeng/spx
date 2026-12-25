# Scope Resolver Test Harness

PROVIDES scope-resolver fixtures — an empty resolver config, generator-sampled git-worktree paths for tracked, untracked, ignored, domain-excluded, domain-included, and include-miss roles, a `makeResolverState` builder, an in-memory fixture over the in-memory file tree and the recording git runner, and a `writeScopeResolverFixture` git-worktree writer
SO THAT the scope-resolver enabler's tests
CAN assemble layered scope decisions, in memory at level 1 and over a real git worktree at level 2, without hardcoded path examples or reimplemented layer-state setup

## Assertions

### Scenarios

- Given the curated fixture set, when `writeScopeResolverFixture` runs against a git-worktree env, then the tracked exemplar paths are materialized in git's cached file set ([test](tests/test-harness.scenario.l2.test.ts))
- Given the curated fixture set, when `writeInMemoryScopeResolverFixture` runs against the in-memory file tree, then the tracked exemplar paths are materialized for in-memory scope resolution ([test](tests/test-harness.scenario.l1.test.ts))

### Compliance

- ALWAYS: every path, ignore pattern, and file-content fixture comes from `testing/generators/` through the harness, never from hardcoded literals in tests ([audit])

### Audit: test fixtures

- fixture-writing: ALWAYS: level-1 fixture writing goes to the in-memory file tree, and level-2 fixture writing goes through the git-worktree env, which owns temp-directory lifecycle, git initialization, and `GIT_*` isolation
- no-module-substitution: NEVER: use `vi.mock()`, `jest.mock()`, `memfs`, or any mechanism that replaces a filesystem module — level-1 tests inject the recording git runner and the in-memory file tree, and a level-2 test builds a real git worktree under a temp directory, per [spx/12-test-levels.adr.md](spx/12-test-levels.adr.md)
