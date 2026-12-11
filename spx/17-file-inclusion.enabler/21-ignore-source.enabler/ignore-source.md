# Ignore Source

PROVIDES the git-tracking reader — invokes `git ls-files --cached --others --exclude-standard --full-name -z` at construction against the worktree resolved per [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md) and exposes membership and descendant-membership queries over the resulting typed set of included paths, plus override-aware construction that translates `--no-ignore`, `--no-ignore-vcs`, and `--ignore-file` into the equivalent git plumbing arguments
SO THAT the path-predicates child ([`spx/17-file-inclusion.enabler/32-path-predicates.enabler`](spx/17-file-inclusion.enabler/32-path-predicates.enabler/path-predicates.md)) evaluating the git-tracking layer and the scope-resolver child ([`spx/17-file-inclusion.enabler/43-scope-resolver.enabler`](spx/17-file-inclusion.enabler/43-scope-resolver.enabler/scope-resolver.md)) assembling decision trails
CAN consult the operator's effective scope through one typed surface without re-shelling out to git per path or re-implementing git's ignore-resolution logic

## Assertions

### Scenarios

- Given the reader is constructed against a worktree where `git ls-files --cached --others --exclude-standard --full-name -z` enumerates a path, when the reader is queried with that path, then the reader reports the path as tracked-or-untracked-not-ignored ([test](tests/ignore-source.scenario.l1.test.ts))
- Given the reader is constructed against a worktree containing a path whose filename ends with a space, when the reader is queried with that exact path, then the reader preserves the path spelling and reports it as in the included set ([test](tests/ignore-source.scenario.l1.test.ts))
- Given the reader is constructed against a worktree where a path matches `.gitignore`, when the reader is queried with that path, then the reader reports the path as not in the included set ([test](tests/ignore-source.scenario.l1.test.ts))
- Given the reader is constructed against a worktree where a path matches `.git/info/exclude` or the user's global gitignore, when the reader is queried with that path, then the reader reports the path as not in the included set ([test](tests/ignore-source.scenario.l1.test.ts))
- Given the reader is constructed with override flag `--no-ignore`, when the reader is queried with a path that any git ignore source would otherwise exclude, then the reader reports the path as in the included set ([test](tests/ignore-source.scenario.l1.test.ts))
- Given the reader is constructed with override flag `--no-ignore-vcs`, when the reader is queried with a path matched by `.gitignore` only, then the reader reports the path as in the included set; when the reader is queried with a path matched by `.git/info/exclude` or global gitignore, then the reader reports the path as not in the included set ([test](tests/ignore-source.scenario.l1.test.ts))
- Given `core.excludesFile` uses Git path syntax with `~`, when the reader is constructed with `--no-ignore-vcs`, then the global excludes file is resolved through Git's path semantics before it is supplied to `git ls-files` ([test](tests/ignore-source.mapping.l1.test.ts))
- Given the reader is constructed with override flag `--ignore-file <path>`, when the reader is queried with a path matching a pattern in the supplied file, then the reader reports the path as not in the included set ([test](tests/ignore-source.scenario.l1.test.ts))
- Given the reader is constructed against a directory that is not inside a git working tree, when construction runs, then construction fails with an actionable error naming the directory and the missing git context ([test](tests/ignore-source.scenario.l1.test.ts))

### Properties

- The reader is deterministic: the same worktree state and the same override flags always produce the same included set and the same membership-query results ([test](tests/ignore-source.property.l1.test.ts))
- Membership queries are O(1) lookups against an in-memory set: the reader performs no filesystem or subprocess I/O after construction ([test](tests/ignore-source.property.l1.test.ts))

### Mappings

- Override flag to git plumbing translation: `--no-ignore` translates to omitting `--exclude-standard`; `--ignore-file <path>` translates to adding `--exclude-from <path>` to the standard argument set; `--no-ignore-vcs` translates to the git plumbing argument shape required to honor `.git/info/exclude` and global gitignore while bypassing top-level and nested `.gitignore` files — the specific argument shape is governed by [spx/17-file-inclusion.enabler/21-ignore-source.enabler/21-reader-shape.adr.md](21-reader-shape.adr.md) ([test](tests/ignore-source.mapping.l1.test.ts))

### Compliance

- ALWAYS: the reader's git invocations all happen at construction — query methods are pure over the constructed set and perform no filesystem or subprocess I/O ([review])
- ALWAYS: the reader resolves its worktree root per [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md) and passes it as the `-C` argument or `cwd` of every git invocation ([review])
- ALWAYS: override-flag translation happens once at construction; the constructed reader records which overrides were applied so consumers can inspect the normalized override request ([review])
- ALWAYS: automatic directory walking can ask whether an included descendant exists under a directory without shelling out again or parsing ignore files ([review])
- NEVER: shell out to git from any module outside this enabler — git plumbing is invoked only here ([review])
- NEVER: parse `.gitignore`, `.git/info/exclude`, or `core.excludesFile` content directly — spx delegates the ignore-resolution semantics to git plumbing ([review])
- NEVER: emit tool-specific flag syntax from this enabler — tool-flag production lives in [`spx/17-file-inclusion.enabler/54-tool-adapters.enabler`](spx/17-file-inclusion.enabler/54-tool-adapters.enabler/tool-adapters.md) ([review])
- NEVER: write to any file in the worktree or the git repository — the reader is read-only ([review])

### Test.Scenario: real boundary

- [agrees-with-real-git](tests/ignore-source.scenario.l2.test.ts):
  - Given a git worktree holding a tracked path, an untracked path, a path `.gitignore` matches, a path `.git/info/exclude` matches, a path the global gitignore matches and an ignore file that matches one further untracked path, once as the recording git runner's scripted answers and once as a temporary git worktree
  - When the reader is constructed over each with no override, with `--no-ignore`, with `--no-ignore-vcs` and with `--ignore-file` naming that ignore file
  - Then for each of the four, both readers report the same membership for every path

### Audit: test fixtures

- no-module-substitution: NEVER: use `vi.mock()`, `jest.mock()`, `memfs`, or any mechanism that replaces a filesystem module — level-1 tests inject the recording git runner and the in-memory file tree, and a level-2 test builds a real git worktree under a temp directory, per [spx/12-test-levels.adr.md](spx/12-test-levels.adr.md)
