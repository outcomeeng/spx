# Session Test Harness

PROVIDES a reusable session fixture factory that keeps its sessions in memory for level-1 tests and in a temp directory for level-2 tests, with session file writing and status directory lookup — all derived from `SESSION_STATUSES` and `DEFAULT_CONFIG` — together with the `arbitrarySessionContent` generator over every session frontmatter shape
SO THAT core-operations, session-lifecycle, advanced-operations, and auto-injection outcome nodes
CAN write Level 1 and Level 2 tests without hardcoding status strings or reimplementing fixture setup

## Assertions

### Scenarios

- Given no arguments, when `createSessionHarness()` is called, then a temp directory is created with one subdirectory per member of `SESSION_STATUSES` ([test](tests/session-test-harness.scenario.l2.test.ts))
- Given a harness, when `writeSession(status, id, metadata)` is called, then a markdown file with YAML front matter is created in the correct status subdirectory ([test](tests/session-test-harness.scenario.l1.test.ts))
- Given a harness, when `writeRawSession(status, id, content)` is called, then a file containing exactly `content` is created in the correct status subdirectory with no frontmatter composition — so tests can materialize sessions with arbitrary or legacy frontmatter the structured writer cannot produce ([test](tests/session-test-harness.scenario.l1.test.ts))
- Given a harness, when `cleanup()` is called, then the temp directory and all contents are removed ([test](tests/session-test-harness.scenario.l2.test.ts))

### Properties

- Status subdirectory names match `DEFAULT_CONFIG.sessions.statusDirs` for every member of `SESSION_STATUSES` ([test](tests/session-test-harness.scenario.l1.test.ts))
- `statusDir(status)` returns an absolute path for every valid `SessionStatus` ([test](tests/session-test-harness.scenario.l1.test.ts))
- No hardcoded status strings appear in the harness module — all values derive from `SESSION_STATUSES` and `DEFAULT_CONFIG` ([review])
- The `arbitrarySessionContent` generator draws full session file content of any frontmatter shape — valid canonical frontmatter, legacy-key frontmatter carrying keys absent from the current shape, missing-field frontmatter, and malformed YAML — so retention and CLI tests assert `spx session archive` moves every shape ([test](tests/session-test-harness.scenario.l1.test.ts))

### Compliance

- ALWAYS: derive directory names from `DEFAULT_CONFIG.sessions.statusDirs` per ADR `21-directory-structure` ([review](spx/36-session.enabler/21-directory-structure.adr.md))
- NEVER: hardcode status strings outside of `SESSION_STATUSES` and `DEFAULT_CONFIG` per ADR `21-directory-structure` ([review](spx/36-session.enabler/21-directory-structure.adr.md))

### Test.Property: in-memory sessions

- [in-memory-round-trip](tests/session-test-harness.property.l1.test.ts): For every session the `arbitrarySessionContent` generator draws and every session status, a session written to the in-memory store reads back with the same content, and the status lookup names the one directory that lists it
