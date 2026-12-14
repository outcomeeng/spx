# Compact Directive Source

CONSTRAINS compact-source `session-start` stdout directive resolution in `spx/50-hooks.capability/21-session-start.capability/43-compact-output.capability`
TO reading the optional `compact_recovery` resource from spx's shipped methodology tree via the shared methodology library's contained reader boundary bound by [spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-understand-payload.enabler/21-methodology-source.adr.md](spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-understand-payload.enabler/21-methodology-source.adr.md), [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md), and [spx/50-hooks.capability/32-hook-interface-architecture.adr.md](spx/50-hooks.capability/32-hook-interface-architecture.adr.md), with zero embedded fallback text
SO THAT compact recovery guidance stays offline, deterministic, byte-identical to shipped methodology truth, and silent with a stderr diagnostic whenever unresolved

## Test.Conformance: directive bytes

- exact-shipped-directive-bytes: ALWAYS: emitted compact-source stdout equals the exact bytes of the manifest-named compact-recovery resource of spx's shipped methodology tree for the line the payload product's top-level `methodology` config descriptor declares and the invoking coding agent.

## Test.Mapping: unresolved-directive-degradation

Every unresolved-directive condition yields no compact-source stdout, a stderr diagnostic naming the failed resolution step, and successful hook completion.

| Case                  | Unresolved-directive condition                                                                                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| undeclared-version    | the product declares no methodology version                                                                                                                                                   |
| unshipped-line        | spx ships no methodology tree for the declared line                                                                                                                                           |
| provider-disagreement | a shipped `source.json` provider declaration disagrees with the declared version or migration source per [spx/13-agent-capability-lifecycle.pdr.md](spx/13-agent-capability-lifecycle.pdr.md) |
| invalid-manifest      | the manifest is absent, unreadable, or invalid                                                                                                                                                |
| absent-entry          | the manifest carries no `compact_recovery` entry                                                                                                                                              |
| unreadable-resource   | the directive resource is uncontained or unreadable                                                                                                                                           |

## Test.Compliance: lazy tree access

- no-read-when-policy-false-or-non-compact: NEVER: directive resolution reads the shipped tree for an invocation whose compact stdout policy resolved false or whose lifecycle source is not compact.

## Audit: directive boundaries

- no-embedded-directive-text: NEVER: spx source, configuration defaults, or generated output embed compact-recovery directive text as a literal, default, or fallback.
- shared-manifest-parsing: ALWAYS: the optional `compact_recovery` manifest entry parses in the shared methodology library under the same plugin-relative path validation as every other entry, and an absent entry leaves a schema-1 manifest valid.
- symlink-safe-containment: ALWAYS: the directive resource path resolves through the tree containment boundary — through any symbolic link — before its bytes are read.
- single-public-reader: ALWAYS: manifest-named resource reading with containment is exposed once behind the methodology library's public surface and consumed there by the spec-context command and the hook adapter.
- no-substituted-stdout: NEVER: an unresolved directive substitutes alternative stdout content for the compact source.
- pure-stdout-mapping: ALWAYS: the domain mapping from compact stdout policy and resolved directive to emitted stdout is a pure function over supplied values.
- no-reader-module-mocking: NEVER: `vi.mock()`, `jest.mock()`, or filesystem module replacement substitutes for the injected reader boundary in tests.
- injected-tree-reader: ALWAYS: shipped-tree manifest and resource reads enter the hook adapter through the injected reader boundary rooted at an injected tree root, so directive resolution verifies at level 1 over an in-memory tree shaped like the shipped layout.
- no-agent-named: NEVER: this decision record names a concrete coding agent or an agent-specific environment variable.
