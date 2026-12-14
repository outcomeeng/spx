---
id: 01a273bc-6fbe-769a-a4cf-6f5402bc402b
---

# Session Store Test Harness

SUPPLIES session-file parsing fixtures — `parseFrontMatter` parsing a session file's YAML frontmatter into a record, and `extractSessionFile` reading the handoff command's emitted session-file path from its output
SO THAT the session-store substrate's L1 tests
CAN read back frontmatter and handoff output without reimplementing delimiter and tag parsing

## Test.Scenario: frontmatter and tag helpers

- [parse-frontmatter-key](tests/test-harness.scenario.l1.test.ts):
  - Given session-file content whose frontmatter declares a key
  - When `parseFrontMatter` runs
  - Then the returned record carries that key
- [extract-session-file-tag](tests/test-harness.scenario.l1.test.ts):
  - Given handoff output enclosing a path in a `SESSION_FILE` tag (or output carrying no such tag)
  - When `extractSessionFile` runs
  - Then it returns the enclosed path when present and throws when absent

## Audit: store harness boundaries

- production-delimiters: ALWAYS: frontmatter boundaries are read through the production `SESSION_FRONT_MATTER_OPEN` and `SESSION_FRONT_MATTER_CLOSE` delimiters, so parsing tracks the session-file format under test.
- pure-helpers-no-io: ALWAYS: the helpers are pure — `parseFrontMatter` and `extractSessionFile` perform no filesystem, subprocess, or network I/O.
- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
