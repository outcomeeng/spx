# Test Levels

CONSTRAINS the execution level of every spx test file and the cases each level holds
TO level 1 for every test that runs in memory against injected in-memory collaborators, and level 2 for every test that reaches the file system, a subprocess, git, the built CLI or the network, in at most one level-2 file per Node, or per Assertion type of a Node that provides a real test environment, that builds its fixture once
SO THAT a full run of the suite passes on a host loaded to at least its CPU count, with no rerun and within the test timeout that `testing/vitest-policy.ts` fixes

## Test.Compliance: level 1

- level-one-in-memory: NEVER: a test file at level 1 imports, directly or through a module under `testing/`, `node:fs`, `node:child_process`, `execa`, a git runner that starts a process, or the built CLI.

## Audit: levels

- level-by-reach: ALWAYS: a test's level follows what it reaches and never its assertion type: a Mapping, Scenario, Property, Compliance or Conformance test that runs in memory is at level 1, and one that reaches the file system, a subprocess, git, the built CLI or the network is at level 2.
- level-two-boundary-cases: ALWAYS: a level-2 test holds, for each Assertion that needs a real boundary, the one case that shows the injected in-memory collaborator and the real boundary agree, and every other case of that Assertion runs at level 1; a Node whose output is a real test environment has no in-memory collaborator to agree with, so each case that builds that environment runs at level 2.
- one-level-two-file: ALWAYS: a Node holds at most one level-2 test file, which builds its product, repository or built-CLI fixture once and runs every case against it; a Node whose output is a real test environment, such as a temporary directory or a git worktree, holds at most one for each Assertion type, because the type in a test file's name matches the heading of the Assertions that link it.
- fixed-timeout: NEVER: a test, a test file or the runner configuration sets a test timeout above the 30 seconds that `testing/vitest-policy.ts` holds.
- real-systems-at-level-two: ALWAYS: a level-2 harness uses the real local system for each boundary its case proves; a level-1 test reaches the file system, git, a subprocess or time only through the injected in-memory collaborator a test-environment Node owns; each other controlled dependency maps to a named testing-methodology exception and enters through a typed dependency boundary.
- no-module-substitution: NEVER: `vi.mock()`, `jest.mock()`, `memfs`, or any mechanism that replaces a filesystem module stands in for the file system in a test or a harness; a level-1 test reaches the file system only through an injected in-memory file tree, and the temp-directory primitive, `withTestEnv`, `withSpecTreeEnv` and their tests construct real directories on the real file system under a temp root.
