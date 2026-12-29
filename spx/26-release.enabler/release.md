---
malleability: spec
---

# Release

PROVIDES per-release generation of release notes and documentation updates from the product's git history interpreted through the product's specifications and decisions, plus governed, provenance-bearing publication
SO THAT every capability the product ships
CAN reach users as a released version carrying accurate, current release information

## Assertions

### Compliance

- ALWAYS: a release-range endpoint that commits an `spx/` tree but no `methodology.version` fails the release product context with a diagnostic naming that endpoint, before any agent invocation ([test](tests/endpoint-grammar.compliance.l1.test.ts))
- ALWAYS: a release derives its contents from the product's git history — commits, tags, and version — and interprets those changes through available product specifications and decisions, including governing and affected node context for changed implementation paths selected across both release-range endpoint trees; products without a spec tree remain supported ([audit])
- ALWAYS: release notes, documentation updates, and publication operate from one shared release-data description, so they agree on what the release contains ([audit])
- ALWAYS: release CLI output escapes control bytes in every externally-originated value it reports — the changelog path, the updated documentation paths, the release tag, and a failed command's error message, which it reports unabridged at any length — while preserving product-authored labels and line structure ([test](tests/release-cli.compliance.l1.test.ts))
- ALWAYS: the release product context binds a decision that a selected document cites only through a Markdown citation link — tree-absolute from `spx/` or node-local — that resolves to a tracked decision; a decision path written as text, bare or in an inline code span, and a link that climbs with `../` bind no decision ([test](tests/decision-citation.compliance.l1.test.ts))
- ALWAYS: the release product context reads a node's specification only where the release-range endpoint commits it, so a node directory without a committed specification contributes no document and fails no release ([test](tests/spec-less-node.compliance.l1.test.ts))
- ALWAYS: the release product context classifies the spec tree each release-range endpoint commits by the naming-schema versions that endpoint's committed methodology declaration selects, so an endpoint declaring 3.2 and an endpoint declaring 4.0 are each read by their own grammar ([test](tests/endpoint-grammar.compliance.l1.test.ts))
- ALWAYS: at each end of the release range, a changed file that a linked test reaches has the node of the linking specification as an owner, for every node-local test link the specification declares, several on one line included, inside or outside its Assertions section, in each form the grammar of that end admits — the link of a 3.x test tag, and the link on the slug of a 4.0 row or Mapping heading — and a test link in a form that end's grammar does not admit claims no owner ([test](tests/endpoint-grammar.compliance.l1.test.ts))
- NEVER: a test link that climbs with `../` or stands tree-absolute from `spx/` makes a node an owner, whether written as a 3.x test tag or as a 4.0 slug link ([test](tests/endpoint-grammar.compliance.l1.test.ts))
- ALWAYS: when several nodes link one shared test or reach one changed file through different tests, every such node stays an owner of that file, and each test claims only the changed files it reaches ([test](tests/endpoint-grammar.compliance.l1.test.ts))
- ALWAYS: each language that resolves related tests is asked at most once for each end of the release range, for all changed files together ([test](tests/endpoint-grammar.compliance.l1.test.ts))
- NEVER: gate a release on an in-tree domain — running validation, testing, or agentic verification before a release is the product exercising its own commands, not a release dependency ([audit])

### Test.Scenario: real boundary

- [agrees-with-real-repository](tests/release-context.scenario.l2.test.ts):
  - Given a repository whose earlier release endpoint declares methodology 3.2 and whose later one declares 4.0, once as scripted git answers and once as a temporary git repository
  - When the release product context is selected for that range of each
  - Then both selections hold the same documents
