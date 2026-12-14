---
id: 01a27337-e3f3-7cd9-b857-27fd800b5313
---

# Occupancy Store Test Harness

SUPPLIES a recording `OccupancyFileSystem` double that wraps a backing filesystem and records each operation — `mkdir`, `writeFile`, `rename`, `symlink`, `readlink`, `readFile`, and `rm` — as an ordered call carrying its operation tag and paths, while delegating the effect to the backing filesystem
SO THAT the occupancy-store substrate's level-1 tests
CAN assert which filesystem operations the claim I/O performs, in order, without reimplementing call capture or losing the real backing effect

## Test.Scenario: recording double

- [records-ordered-operations](tests/test-harness.scenario.l1.test.ts):
  - Given a recording filesystem wrapping a backing store
  - When `mkdir`, `writeFile`, `rename`, `symlink`, `readlink`, `readFile`, and `rm` each run
  - Then the recorded call list holds one entry per call in invocation order, each carrying the operation's tag and its path arguments
- [delegates-to-backing-store](tests/test-harness.scenario.l1.test.ts):
  - Given a recording filesystem
  - When an operation runs
  - Then the backing filesystem receives the same call and its effect is observable through a subsequent read

## Audit: test harness boundaries

- implements-production-interface: ALWAYS: the double implements the production `OccupancyFileSystem` interface and delegates every operation to its backing filesystem, recording the call without altering the effect.
- source-owned-operation-tags: ALWAYS: the recorded operation tags are drawn from the source-owned `OCCUPANCY_FS_OP` constants rather than raw strings, so the capture tracks the production operation set.
- no-agent-named: NEVER: this spec names a concrete coding agent, an agent-specific environment variable, or a host multiplexer.
