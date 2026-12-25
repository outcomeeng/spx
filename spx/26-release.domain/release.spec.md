---
id: 01a2ad8a-7c6c-70d0-b43f-a81272dac53c
malleability: spec
---

# Release

DEFINES release data AS the package version, the commits since the previous release tag, the version delta and the changed paths of one release, computed from the product's git history
OWNS per-release generation of release notes and documentation updates from the product's git history interpreted through the product's specifications and decisions, plus governed, provenance-bearing publication, under [spx/26-release.domain/15-release-model.pdr.md](spx/26-release.domain/15-release-model.pdr.md) and [spx/26-release.domain/18-release-architecture.adr.md](spx/26-release.domain/18-release-architecture.adr.md)
SO THAT every capability the product ships
CAN reach users as a released version carrying accurate, current release information

## Assertions

### Test.Compliance: release-range endpoints

- endpoint-version-required: ALWAYS: a release-range endpoint that commits an `spx/` tree but no `methodology.version` fails the release product context with a diagnostic naming that endpoint, before any agent invocation.
- endpoint-own-grammar: ALWAYS: the release product context classifies the spec tree each release-range endpoint commits by the naming-schema versions that endpoint's committed methodology declaration selects, so an endpoint declaring 3.2 and an endpoint declaring 4.0 are each read by their own grammar.
- committed-specifications-only: ALWAYS: the release product context reads a node's specification only where the release-range endpoint commits it, so a node directory without a committed specification contributes no document and fails no release.
- linked-decisions-bind: ALWAYS: the release product context binds a decision that a selected document cites only through a Markdown citation link — tree-absolute from `spx/` or node-local — that resolves to a tracked decision; a decision path written as text, bare or in an inline code span, a link that climbs with `../`, and a relative link that enters the directory of a descendant node bind no decision.

### Test.Compliance: release CLI output

- release-output-escaped: ALWAYS: release CLI output escapes control bytes in every externally-originated value it reports — the changelog path, the updated documentation paths, the release tag, and a failed command's error message, which it reports unabridged at any length — while preserving product-authored labels and line structure, per [spx/13-cli.enabler/15-cli-architecture.adr.md](spx/13-cli.enabler/15-cli-architecture.adr.md).

### Audit: release contents

- contents-from-history: ALWAYS: a release derives its contents from the product's git history — commits, tags, and version — and interprets those changes through available product specifications and decisions, including governing and affected node context for changed implementation paths selected across both release-range endpoint trees; products without a spec tree remain supported.
- shared-release-data: ALWAYS: release notes, documentation updates, and publication operate from the same release data, so they agree on what the release contains.
- no-in-tree-gate: NEVER: gate a release on an in-tree domain — running validation, testing, or agentic verification before a release is the product exercising its own commands, not a release dependency.

### Test.Scenario: real boundary

- agrees-with-real-repository:
  - Given a repository whose earlier release endpoint declares methodology 3.2 and whose later one declares 4.0, once as scripted git answers and once as a temporary git repository
  - When the release product context is selected for that range of each
  - Then both selections hold the same documents, at least one each
