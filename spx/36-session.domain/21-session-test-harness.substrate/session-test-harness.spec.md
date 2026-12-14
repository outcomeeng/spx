---
id: 01a273bc-6fbb-7515-ad98-1400d5b4d967
---

# Session Test Harness

SUPPLIES a reusable session fixture factory that keeps its sessions in memory for level-1 tests and in a temp directory for level-2 tests, with session file writing and status directory lookup — all derived from `SESSION_STATUSES` and `DEFAULT_CONFIG` — together with the `arbitrarySessionContent` generator over every session frontmatter shape
SO THAT session-domain substrate and capability tests
CAN write Level 1 and Level 2 tests without hardcoding status strings or reimplementing fixture setup

## Test.Scenario: fixture lifecycle and status helpers

- [temp-dir-per-status](tests/session-test-harness.scenario.l2.test.ts):
  - Given no arguments
  - When `createSessionHarness()` is called
  - Then a temp directory is created with one subdirectory per member of `SESSION_STATUSES`
- [write-structured-session](tests/session-test-harness.scenario.l1.test.ts):
  - Given a harness
  - When `writeSession(status, id, metadata)` is called
  - Then a markdown file with YAML front matter is created in the correct status subdirectory
- [write-raw-session-verbatim](tests/session-test-harness.scenario.l1.test.ts):
  - Given a harness
  - When `writeRawSession(status, id, content)` is called
  - Then a file containing exactly `content` is created in the correct status subdirectory with no frontmatter composition, so tests can materialize sessions with arbitrary or legacy frontmatter the structured writer cannot produce
- [cleanup-removes-temp-dir](tests/session-test-harness.scenario.l2.test.ts):
  - Given a created temp-directory harness
  - When `cleanup()` is called
  - Then the temp directory and all contents are removed
- [status-subdirs-match-config](tests/session-test-harness.scenario.l1.test.ts):
  - Given a harness and every member of `SESSION_STATUSES`
  - When status subdirectory names are inspected
  - Then every subdirectory name matches `DEFAULT_CONFIG.sessions.statusDirs`
- [status-dir-returns-absolute-path](tests/session-test-harness.scenario.l1.test.ts):
  - Given a harness and every valid `SessionStatus`
  - When `statusDir(status)` is called
  - Then it returns an absolute path

## Test.Property: session content and in-memory store

- [arbitrary-frontmatter-shapes](tests/session-test-harness.property.l1.test.ts): The `arbitrarySessionContent` generator draws full session file content of any frontmatter shape — valid canonical frontmatter, legacy-key frontmatter carrying keys absent from the current shape, missing-field frontmatter, and malformed YAML — so retention and CLI tests assert `spx session archive` moves every shape.
- [in-memory-round-trip](tests/session-test-harness.property.l1.test.ts): For every session the `arbitrarySessionContent` generator draws and every session status, a session written to the in-memory store reads back with the same content, and the status lookup names the one directory that lists it.

## Audit: test harness boundaries

- status-dirs-from-config: ALWAYS: derive directory names from `DEFAULT_CONFIG.sessions.statusDirs` per [spx/36-session.domain/21-directory-structure.adr.md](spx/36-session.domain/21-directory-structure.adr.md).
- no-hardcoded-status-strings: NEVER: hardcode status strings outside `SESSION_STATUSES` and `DEFAULT_CONFIG` per [spx/36-session.domain/21-directory-structure.adr.md](spx/36-session.domain/21-directory-structure.adr.md).
- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
