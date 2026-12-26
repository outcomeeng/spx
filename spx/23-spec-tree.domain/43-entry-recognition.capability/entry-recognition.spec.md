---
id: 01a2adba-39d8-79c0-8e50-28c573d164fe
---

# Entry Recognition

PROVIDES grammar-backed, version-aware recognition of spec-tree product files, node directories, decision files, and co-located evidence files — classifying each name against the versioned filename grammar
SO THAT source adapters for filesystems, issue trackers, ORMs, and paper-ledger transcriptions
CAN convert raw backend records into typed source entries tagged valid, superseded, or invalid, without owning grammar vocabulary or knowing prior naming-schema versions themselves

## Assertions

### Test.Mapping: [node-and-decision-names](tests/entry-recognition.mapping.l1.test.ts)

Each ordered name whose `{index}` matches the index form of a naming-schema version the methodology declaration selects maps by its suffix to an entry that carries its kind, order, and slug.

| Case              | Name                                                                                                              | Entry                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| node-directory    | directory `{index}-{slug}{nodeSuffix}`, with `nodeSuffix` of a node kind of that version                          | a node of that kind                                                              |
| product-directory | directory `{index}-{slug}.product` under the 4.0 version, a nested `.product` or a Portfolio reference Node alike | a node of kind `product` whose primary Product Vision ref is `{slug}.product.md` |
| decision-file     | file `{index}-{slug}{decisionSuffix}`, with `decisionSuffix` of a registered decision kind                        | a decision of that kind                                                          |

### Test.Mapping: [product-root-names](tests/entry-recognition.mapping.l1.test.ts)

Each product-root name directly under `spx/` that a naming-schema version the methodology declaration selects accepts maps to the product entry carrying the title `{name}` its filename names.

| Case             | Selected version                                                      | Name directly under `spx/`                                      | Entry                   |
| ---------------- | --------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------- |
| four-zero-root   | 4.0                                                                   | `{name}.product.md` declaring `kind: product`                   | product titled `{name}` |
| four-zero-compat | 4.0                                                                   | migration-compatible `{name}.spec.md` declaring `kind: product` | product titled `{name}` |
| three-x-root     | 3.x, as the target or as the source `methodology.migratingFrom` names | `{name}.product.md`, whether or not it declares a kind          | product titled `{name}` |

### Test.Property: classification

- [evidence-names](tests/evidence-recognition.property.l1.test.ts): Every filename under a node's `tests/` directory whose form matches a declaration-selected naming-schema version's evidence-naming form maps to an evidence entry
- [valid-names](tests/version-classification.property.l1.test.ts): Every name valid under the declaration-selected naming-schema versions maps to a valid entry of its kind
- [superseded-names](tests/version-classification.property.l1.test.ts): Every directory name whose node suffix no declaration-selected naming-schema version accepts, and that a version ordered before the declared target's accepts, maps to a superseded entry that names the newest such version it matched
- [invalid-names](tests/version-classification.property.l1.test.ts): Every name of an ordered directory that is neither valid nor superseded maps to an invalid entry

### Test.Compliance: versions

- [migration-names-valid](tests/migration-classification.compliance.l1.test.ts): ALWAYS: while `methodology.migratingFrom` is declared, a node directory named in either the target or the migration-source naming-schema version classifies valid and is traversed
- [grammar-derived](tests/version-classification.compliance.l1.test.ts): ALWAYS: recognition derives categories, suffixes, labels, and accepted naming forms from the versioned grammar the Node `spx/23-spec-tree.domain/29-filename-grammar.capability` exposes
- [no-hardcoded-form](tests/version-classification.compliance.l1.test.ts): NEVER: recognition branches on a suffix or evidence-naming form that neither the ordered naming-schema versions nor the shared grammar vocabulary declares; prior-version recognition derives from the grammar's schema set

### Audit: recognizer

- injected-parameters: ALWAYS: the recognizer takes the naming-schema versions, the selection, and a record as parameters and returns valid, superseded with its version, or invalid; a recognizer that imports a version set or resolves a methodology declaration itself fails
- earlier-versions-consulted: ALWAYS: the superseded result is reached by reading the versions ordered before the declared target's; a result reached from the selected versions alone, or from a list of old suffixes, fails
- no-mixed-containment: NEVER: recognition judges a name by the grammar of the node that holds it; a comparison between the kinds of a node and its parent in the recognizer fails
- one-entry-stream: ALWAYS: superseded and invalid are members of the source-entry union; a second channel, list, or scanner that reports them beside the stream fails
- version-fixtures: ALWAYS: recognizer tests pass schema-version fixtures as local `as const` objects and real filesystem records; `vi.mock()`, `jest.mock()`, `memfs`, or another test-double in one of them fails
