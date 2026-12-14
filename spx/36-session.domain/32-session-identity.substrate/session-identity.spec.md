---
id: 01a273bc-6fbc-7fe6-9c8f-ee92af7a0416
---

# Session Identity

SUPPLIES timestamp-based session ID generation, agent-session environment identity resolution, ID parsing, and YAML front-matter metadata extraction per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
SO THAT session-store, compact, session-claim, session-retention, and session-cli consumers
CAN identify sessions uniquely, determine sort order, resolve agent-session tokens, and extract every governed frontmatter field without reimplementing parsing

## Test.Scenario: session identity and metadata

- [parse-valid-session-id](tests/session-identity.scenario.l1.test.ts):
  - Given a session ID string in valid format
  - When parsed
  - Then a Date object with matching UTC components is returned
- [parse-invalid-session-id](tests/session-identity.scenario.l1.test.ts):
  - Given an invalid session ID string
  - When parsed
  - Then `null` is returned
- [parse-scalar-metadata-fields](tests/session-identity.scenario.l1.test.ts):
  - Given valid YAML front matter with `priority`, `git_ref`, `goal`, and `next_step` set
  - When metadata is parsed
  - Then the extracted values match the input
- [parse-array-metadata-fields](tests/session-identity.scenario.l1.test.ts):
  - Given YAML front matter with `specs: [...]` and `files: [...]` arrays of strings
  - When metadata is parsed
  - Then `specs` and `files` are returned as the corresponding string arrays
- [malformed-yaml-returns-defaults](tests/session-identity.scenario.l1.test.ts):
  - Given malformed YAML front matter
  - When metadata is parsed
  - Then default metadata is returned without error
- [unknown-frontmatter-keys-ignored](tests/session-identity.scenario.l1.test.ts):
  - Given YAML front matter that carries keys outside the declared shape
  - When metadata is parsed
  - Then the returned object contains only the declared fields and no error or warning is raised per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [agent-session-env-precedence](tests/session-identity.scenario.l1.test.ts):
  - Given agent-session environment variables declared by registered coding-agent harness drivers per [spx/33-harness-environment.substrate/15-agent-harness.pdr.md](spx/33-harness-environment.substrate/15-agent-harness.pdr.md)
  - When agent-session identity is resolved
  - Then the first non-empty declared identity in registered driver precedence order is returned, empty values fall through to the next driver, and absence of all declared identities returns no identity

## Test.Property: identity and metadata invariants

- [generated-id-matches-format](tests/session-identity.property.l1.test.ts): For every valid Date instance produced by `arbitraryValidSessionInstant`, `generateSessionId` returns a string matching `/^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/`.
- [lexicographic-matches-chronological](tests/session-identity.property.l1.test.ts): For every pair of distinct Date instances `d1`, `d2` produced by `arbitraryValidSessionInstant`, the lexicographic comparison of their generated IDs has the same sign as the chronological comparison of `d1` and `d2`.
- [non-frontmatter-returns-defaults](tests/session-identity.property.l1.test.ts): For every YAML content string `s` produced by `arbitraryNonFrontMatterContent` (strings that do not open a YAML frontmatter document), `parseSessionMetadata(s)` returns `{ priority: "medium", specs: [], files: [], git_ref: "", goal: "", next_step: "" }` and never throws.
- [path-unsafe-identity-normalized](tests/session-identity.property.l1.test.ts): For every path-unsafe non-empty agent-session identity produced by `arbitraryPathUnsafeAgentSessionIdentity`, `resolveAgentSessionId` returns a deterministic token matching `/^[A-Za-z0-9_-]+$/` that differs from the raw unsafe identity.

## Test.Compliance: identity format and shape

- [timestamp-separators](tests/session-identity.compliance.l1.test.ts): ALWAYS: the session ID separator between date and time is `_` and the separator within date and time components is `-` per [spx/36-session.domain/21-timestamp-format.adr.md](spx/36-session.domain/21-timestamp-format.adr.md).
- [no-colon-in-session-id](tests/session-identity.compliance.l1.test.ts): NEVER: a session ID contains a colon character — the timestamp format excludes colons per [spx/36-session.domain/21-timestamp-format.adr.md](spx/36-session.domain/21-timestamp-format.adr.md).
- [closed-metadata-key-shape](tests/session-identity.compliance.l1.test.ts): NEVER: `parseSessionMetadata` returns a key outside the declared shape — only `priority`, `specs`, `files`, `git_ref`, `goal`, `next_step`, and (when the input carries them) `agent_session_id` and `created_at` appear in the parsed result per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md).

## Audit: identity boundaries

- default-and-optional-fields: ALWAYS: `parseSessionMetadata` returns the six default-valued fields declared by [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md) (`priority`, `specs`, `files`, `git_ref`, `goal`, `next_step`) as required keys with the PDR-declared defaults, while `agent_session_id` and `created_at` remain optional in the return type — present only when the input YAML carries the key, never falsified with an empty-string default.
- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or harness-specific environment variable; concrete driver session-identity environment variables belong to child substrates under `spx/33-harness-environment.substrate/`.
