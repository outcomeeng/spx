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
- linked-decisions-bind: ALWAYS: the release product context binds a decision that a selected document cites only through a Markdown citation link — tree-absolute from `spx/` or node-local — that resolves to a tracked decision; a decision path written as text, bare or in an inline code span, and a link that climbs with `../` bind no decision.

### Test.Compliance: release CLI output

- release-output-escaped: ALWAYS: release CLI output escapes control bytes in every externally-originated value it reports — the changelog path, the updated documentation paths, the release tag, and a failed command's error message, which it reports unabridged at any length — while preserving product-authored labels and line structure, per [spx/13-cli.enabler/15-cli-architecture.adr.md](spx/13-cli.enabler/15-cli-architecture.adr.md).

### Audit: release contents

- contents-from-history: ALWAYS: a release derives its contents from the product's git history — commits, tags, and version — and interprets those changes through available product specifications and decisions, including governing and affected node context for changed implementation paths selected across both release-range endpoint trees; products without a spec tree remain supported.
- shared-release-data: ALWAYS: release notes, documentation updates, and publication operate from the same release data, so they agree on what the release contains.
- no-in-tree-gate: NEVER: gate a release on an in-tree domain — running validation, testing, or agentic verification before a release is the product exercising its own commands, not a release dependency.

### Test.Compliance: ownership of changed files

- test-links-by-grammar: ALWAYS: at each release-range endpoint, the release product context takes every test a specification links, several on one line included, from the public spec-tree library in each form that endpoint's grammar admits, the link of a 3.x `test` tag and the link on the slug of a row or of a Mapping heading in 4.0, so a changed file that a linked test reaches has the node of that specification as an owner; an endpoint that migrates from 3.x to 4.0 is read in both forms.
- audit-rows-by-grammar: ALWAYS: at each release-range endpoint, a changed file that an audit rule names by its exact path in inline code is claimed by the node whose subtree that rule governs, or by the product root without a node when the rule stands in a root decision, whether the rule carries an audit tag of 3.x in any of its forms or stands under an `Audit` heading in 4.0; an endpoint that migrates from 3.x to 4.0 is read in both forms.
- one-reachability-scan: ALWAYS: the release product context asks each language that resolves related tests at most once per release-range endpoint which tests reach the changed files, for all changed files together, and receives for each test the changed files it reaches.
- endpoint-containment: ALWAYS: a release-range endpoint whose tree nests a node under a parent whose kind does not admit it, both kinds belonging to one grammar that endpoint's own declaration selects, fails the release product context with a diagnostic naming both nodes; a nesting that only a grammar outside that selection forbids fails nothing.

### Test.Scenario: real boundary

- agrees-with-real-repository:
  - Given a repository whose earlier release endpoint declares methodology 3.2 and whose later one declares 4.0, once as scripted git answers and once as a temporary git repository
  - When the release product context is selected for that range of each
  - Then both selections hold the same documents
