---
id: 01a2034e-dbcc-7098-ad39-1af989f31f93
---

# Test Environment

PROVIDES a generic callback-scoped temp-directory primitive with guaranteed cleanup, a spec-tree test environment composed on it — a temp product directory pre-materialized from an explicit Config, with helpers for writing nodes, decision records, and raw fixture files — and the injected in-memory collaborators that stand in for the file system, git, subprocesses and time at level 1, with the lint rule that keeps every level-1 test inside them
SO THAT every level-2 test harness that needs a temp directory, every level-2 test that needs a spec-tree fixture, and every level-1 test that needs any of those boundaries,
CAN construct real filesystem fixtures without hand-written directory trees, manual temp-directory lifecycle, or filesystem mocking, or run against an in-memory boundary without touching the real one

## Test.Scenario: environment lifecycle

- [temp-dir-callback](tests/test-environment.scenario.l2.test.ts):
  - Given the temp-directory primitive is invoked with a callback
  - When the callback returns or throws
  - Then a fresh directory under `os.tmpdir()` is created for the callback and removed before the primitive returns, and the callback's result is returned unchanged
- [config-materialized](tests/test-environment.scenario.l2.test.ts):
  - Given a test passes a Config and a callback
  - When the environment starts
  - Then a fresh temp directory is created, the config module's default product config file is materialized from the Config, and the callback receives an env object with `productDir` and write helpers
- [removed-on-return](tests/test-environment.scenario.l2.test.ts):
  - Given the callback returns normally
  - When the environment completes
  - Then the temp directory and all its contents are removed before the outer test continues
- [removed-on-throw](tests/test-environment.scenario.l2.test.ts):
  - Given the callback throws
  - When the environment completes
  - Then the temp directory is removed and the original error is rethrown unchanged
- [nested-environments](tests/test-environment.scenario.l2.test.ts):
  - Given a `withTestEnv` call nested inside another
  - When the inner callback returns
  - Then only the inner temp directory is removed, and the outer environment remains intact for the outer callback
- [helper-writes](tests/test-environment.scenario.l2.test.ts):
  - Given a callback destructures a helper, such as `writeNode`
  - When the helper is invoked
  - Then the corresponding file is written under the temp product directory, and subsequent reads see the change

## Test.Property: environment invariants

- [generators-valid](tests/generators.property.l1.test.ts): generator output is valid by construction: every path or tree the environment's generators produce parses cleanly through the corresponding spec-tree read operation
- [generated-trees-materialize](tests/env-generators.property.l1.test.ts): every generated node and tree, written to the in-memory file tree, reads back through the spec-tree read operation as recognized nodes, each node's spec file resolving to the directory that holds it

## Test.Scenario: environment invariants

- [always-removed](tests/test-environment.scenario.l2.test.ts):
  - Given three callbacks, of which one returns at once, one throws at once and one suspends several times before it returns
  - When each runs in its own environment and that environment completes
  - Then none of the three temp directories exists any more
- [independent-environments](tests/test-environment.scenario.l2.test.ts):
  - Given two callbacks that run in parallel, each writing a file of its own name
  - When both have written
  - Then each has a temp directory of its own, and neither directory holds the other's file
- [generated-tree-on-disk](tests/test-environment.scenario.l2.test.ts):
  - Given one generated tree that holds a node of every kind the generators draw
  - When it is materialized inside a callback
  - Then the spec-tree read operation recognizes every node and resolves each node's spec file to the directory that holds it
- [outside-directory-kept](tests/test-environment.scenario.l2.test.ts):
  - Given a directory outside `os.tmpdir()` and an environment the primitive created
  - When the primitive is asked to remove each
  - Then it refuses the outside directory, which stays as it was, and removes the environment, whose path lay under `os.tmpdir()`

## Test.Compliance: temp root

- [removal-under-temp-root](tests/safety.compliance.l1.test.ts): ALWAYS: temp directories live under the OS temp directory (`os.tmpdir()`), and their removal is constrained to that root, so no path outside the OS temp root is ever deleted

## Test.Compliance: level 1

- [level-one-in-memory](tests/level-one-in-memory.compliance.l1.test.ts): NEVER: a test file whose name carries level `l1` imports, directly or through a module under `testing/` it imports transitively, `node:fs`, `node:child_process`, `execa`, a git runner that starts a process, or the built CLI; the lint rule rejects one violating fixture for each of these and accepts a level-1 file that imports only in-memory collaborators.

## Audit: environment construction

- cleanup-in-finally: ALWAYS: cleanup runs exactly once per invocation, from a `finally` block wrapping the callback, so no caller can opt out and no cleanup call appears in user test code
- shared-temp-primitive: ALWAYS: every test harness that needs a temp directory composes on the shared temp-directory primitive, which owns directory creation under `os.tmpdir()` and validated removal — no harness creates or removes a temp directory directly
- caller-config: ALWAYS: `withTestEnv` and `withSpecTreeEnv` accept a `Config` from the caller and expose `productDir` through the callback environment — neither composes configs from the production registry
- callback-scoped-only: NEVER: `withTestEnv` or `withSpecTreeEnv` returns a handle that requires manual cleanup — both entrypoints are callback-scoped
- no-filesystem-mocking: NEVER: `vi.mock()`, `jest.mock()`, `memfs`, or any filesystem-mocking mechanism within the temp-directory primitive, `withTestEnv`, `withSpecTreeEnv`, or their tests — each constructs real directories on the real filesystem under a temp root; the in-memory collaborators this Node's children own enter through injection and replace no filesystem module
- no-production-registry: NEVER: read from the production `src/config/registry.ts` — the environment operates on Configs supplied by the test, isolating it from production descriptor changes
