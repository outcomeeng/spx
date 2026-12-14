# Session Timestamp Format

CONSTRAINS session identifier generation and parsing across filenames and CLI labels
TO zero-padded UTC `YYYY-MM-DD_HH-mm-ss` timestamps produced from an injectable clock using UTC getters and the UTC `Date` constructor
SO THAT session identifiers remain human-readable, cross-platform filesystem-safe without colons, and lexicographically ordered to match chronological order

## Test.Property: timestamp ordering and round-trip

- lexicographic-matches-chronological: Generated session IDs sort lexicographically with the same sign as chronological comparison across the valid instant range.
- parse-reconstructs-utc-instant: Parsing a generated session ID reconstructs its UTC instant at second granularity.

## Audit: timestamp encoding mechanics

- injectable-clock: ALWAYS: session ID generation accepts a caller-provided clock for deterministic timestamp evidence.
- utc-getters-and-constructor: ALWAYS: generate ID components from UTC date-time getters and parse ID components with the UTC `Date` constructor, never through the process timezone.
- underscore-and-hyphen-separators: ALWAYS: separate the date from the time with `_` and components within date and time with `-`, zero-padding every component.
- no-colons-in-filenames: NEVER: use colons in session IDs or omit leading zeros, keeping filenames cross-platform and lexicographically sortable while full timezone-bearing ISO-8601 `created_at` stays governed by [spx/36-session.domain/11-session-frontmatter.pdr.md](11-session-frontmatter.pdr.md).
- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
