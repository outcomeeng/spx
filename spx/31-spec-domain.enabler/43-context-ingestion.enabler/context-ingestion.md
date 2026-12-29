---
id: 01a2bf50-0088-73c4-9b2e-4f8a6c1d3e72
malleability: spec
---

# Context Ingestion

PROVIDES deterministic Product Tree discovery and context delivery for CLI consumers
SO THAT agents and developers requesting work context
CAN first locate relevant subtrees and then load only the product truth required for one or more accepted targets through a structural `list` manifest or source-faithful `show` entries, with optional methodology foundation

## Assertions

### Test.Scenario: list and show

- [list-manifest](tests/context-ingestion.scenario.l1.test.ts):
  - Given a Product Tree
  - When `spx spec context list <targets...>` runs
  - Then it emits the versioned structural manifest
- [show-documents](tests/context-ingestion.scenario.l1.test.ts):
  - Given a Product Tree
  - When `spx spec context show [targets...]` runs
  - Then it emits selected document content and path references without manifest fields
- [show-targetless-map](tests/context-ingestion.scenario.l1.test.ts):
  - Given no target
  - When `spx spec context show` runs
  - Then it supplies the complete product spec and a depth-bounded Product Tree map from which an agent can choose a target
- [show-targeted-context](tests/context-ingestion.scenario.l1.test.ts):
  - Given one or more targets
  - When `spx spec context show` runs
  - Then it supplies Full target and ancestor context, Digest sibling and immediate-child awareness, applicable decisions, and path-only references to each `ISSUES.md` on a target path and to each explicit target's `knowledge/index.md`
- [list-schema-and-formats](tests/context-ingestion.scenario.l1.test.ts):
  - Given one or more targets
  - When `spx spec context list` runs
  - Then the manifest it emits carries the schema version and the bootstrap flag [spx/31-spec-domain.enabler/43-context-ingestion.enabler/32-context-manifest-schema.pdr.md](32-context-manifest-schema.pdr.md) declares, and `list` emits that manifest as labelled text and, with `--json`, as the equivalent JSON

### Test.Mapping: [methodology-identity](tests/context-ingestion.mapping.l1.test.ts)

The manifest carries the configured methodology identity: each accepted version form resolves, text `list` labels the methodology source with its version and, while a migration is open, the migration source version, each rendered as `MAJOR.MINOR` whichever accepted form configuration declares, and `list --json` carries each version exactly as product configuration declares it.

| Case           | Configured methodology declaration                                            | Text `list` output                                                                                          | `list --json` output                                              |
| -------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| single-version | a version in any accepted version form, with no open migration                | labels the methodology source with its version rendered as `MAJOR.MINOR`                                    | carries the version exactly as product configuration declares it  |
| open-migration | a target version and a migration source version in any accepted version forms | labels the methodology source with its version and migration source version, each rendered as `MAJOR.MINOR` | carries each version exactly as product configuration declares it |

### Test.Property: determinism

- [byte-identical-output](tests/determinism.property.l1.test.ts): Equal tracked product content, shipped methodology content, options, selected coding agent, and accepted canonical targets produce byte-identical output.

### Test.Compliance: failure atomicity

- [no-partial-stdout](tests/context-ingestion.compliance.l2.test.ts): ALWAYS: the executable writes no partial context to stdout after any target, product-spec, source, citation, or methodology failure.
- [atomic-projection](tests/context-ingestion.compliance.l1.test.ts): ALWAYS: context ingestion resolves the complete projection before output, so any target, product-spec, selected-document, source, citation, or methodology failure returns a failure carrying no partial projection.
- [unaccepted-methodology-line](tests/context-ingestion.compliance.l1.test.ts): ALWAYS: a declared `methodology.version` or `methodology.migratingFrom` on a line other than the lines the spec-tree read accepts fails every `list` and `show`, naming the declared version and writing nothing to stdout.

### Test.Compliance: read set of a fixture product

- [fixture-products](tests/context-ingestion.compliance.l2.test.ts): ALWAYS: each context-walk fixture product holds nested levels, an `ISSUES.md` on the path to a recorded target, decision records indexed below and above the child each such path continues through, a recorded target with its own decision records and with immediate children, a recorded target whose `knowledge/` holds `index.md` and a knowledge body, a resolvable cross-subtree decision citation, and a sibling holding an outcome record, the 3.2 fixture also holding an unresolvable cross-subtree decision citation, a lower-index, a same-index, and a higher-index sibling of a recorded target and a decision record above a path child, and records for one or more targets, its recorded targets, the read set the walk its declaration selects computes, in walk order, each 4.0 fixture with the selection reason of every entry.
- show-delivers-read-set: ALWAYS: for each context-walk fixture product whose declaration selects the 4.0 walk, and each recorded target of that product, `spx spec context show --json <target>` delivers one entry for each recorded entry, in the recorded order, and no other entry: a reference where the recorded mode is `reference`, a document that holds the whole body of its file where the mode is `full`, and a document that holds the opening of its file alone where the mode is `digest`.
- list-delivers-read-set: ALWAYS: for each context-walk fixture product whose declaration selects the 4.0 walk, and each recorded target of that product, `spx spec context list --json <target>` delivers one entry for each recorded entry, in the recorded order, and no other entry, each with the recorded mode and with one selection, which names that target and the recorded reason.

### Audit: structural selection

- structural-selection-only: ALWAYS: context selection is structural and never uses keyword search, semantic similarity, or LLM judgment.
