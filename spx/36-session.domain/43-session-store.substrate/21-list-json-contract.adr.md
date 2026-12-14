# Session List JSON Contract

CONSTRAINS `spx session list` and `spx session todo` JSON output and `--fields` projection
TO a flat per-session record backed by a source-owned registry extending `SESSION_FRONT_MATTER` with `id` and `status` and projected by a pure domain function
SO THAT machine consumers receive a minimal, portable vocabulary without leaking absolute filesystem paths or duplicating field literals across layers

## Test.Scenario: json record and field selection

- flat-record-shape:
  - Given sessions in `todo` and `doing`
  - When `spx session list --json` or `spx session todo --json` runs
  - Then each session emits a flat record whose keys belong to the source-owned record-field registry derived from [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md), with optional fields present only when carried
- ordered-fields-projection:
  - Given a valid `--fields` selection
  - When projection runs
  - Then each record contains exactly the named fields in the named order
- reject-invalid-fields-selection:
  - Given a `--fields` selection naming an unknown field or no valid field
  - When `spx session list` runs
  - Then no output is emitted and the command rejects naming the offending value and listing the valid field set

## Test.Compliance: portable record output

- no-absolute-session-path: NEVER: JSON session list output exposes the absolute filesystem path of a session.

## Audit: json contract architecture

- registry-extends-session-front-matter: ALWAYS: the projectable field registry extends `SESSION_FRONT_MATTER` with `id` and `status` as the single runtime source of truth, referencing that registry rather than raw string literals per [spx/36-session.domain/37-frontmatter-key-enforcement.adr.md](spx/36-session.domain/37-frontmatter-key-enforcement.adr.md).
- pure-domain-projection: ALWAYS: field projection is a pure domain function over an in-memory session record with no filesystem or process access per [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md).
- layer-boundary-placement: ALWAYS: the `--fields` CLI option and stdout/stderr writes live in the session descriptor, output assembly in the command handler, and field-selection parsing and projection in the domain per [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md).
- real-record-values-in-tests: NEVER: a test substitutes `vi.mock()` or `jest.mock()` for the projection's inputs.
- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
