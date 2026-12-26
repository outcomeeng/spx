---
id: 01a2adba-39d8-7cd7-b55c-97cd3f5004dd
---

# Spec Tree Source

PROVIDES filesystem-backed and in-memory source adapters that emit backend-neutral spec-tree source entries — recognized entries for valid and superseded names, and a retained residual of names classified invalid, each classified against the naming-schema versions the product's methodology declaration selects
SO THAT spec-tree assembly, traversal, state derivation, projections, and spec-domain commands
CAN consume product, node, decision, and evidence records, plus a complete account of every name that attempts a form of the tree, without parsing the filesystem themselves

## Assertions

### Test.Mapping: [source-records](tests/spec-tree-source.mapping.l1.test.ts)

Each product file, node directory, decision file, and test evidence file under `spx/` in a form a selected version accepts maps to one source entry whose id and parent id are relative to `spx/` and whose ref is relative to the supplied product root.

| Case               | Record under `spx/`                         | Source entry                                      |
| ------------------ | ------------------------------------------- | ------------------------------------------------- |
| product-file       | a product file                              | a product entry                                   |
| node-directory     | a node directory                            | a node entry                                      |
| decision-file      | a decision file                             | a decision entry                                  |
| test-evidence-file | a test evidence file co-located with a node | an evidence entry with its linked evidence status |

### Test.Mapping: [superseded-suffixes](tests/residual-retention.mapping.l1.test.ts)

Under a methodology declaration, each node suffix that some known version accepts and no selected version does maps by the versions that accept it.

| Case            | Node suffix                                                     | Source entry                                             |
| --------------- | --------------------------------------------------------------- | -------------------------------------------------------- |
| one-earlier     | one version ordered before the declared target's accepts it     | a superseded entry carrying that version                 |
| several-earlier | several versions ordered before the declared target's accept it | a superseded entry carrying the newest of those versions |
| later-only      | only a version ordered after the declared target's accepts it   | an invalid entry                                         |

### Test.Property: source entries

- [backends-agree](tests/spec-tree-source.property.l1.test.ts): For every generated valid product tree, filesystem-shaped and in-memory source records project to equivalent recognized spec-tree entries
- [invalid-names-kept](tests/residual-retention.property.l1.test.ts): Every generated ordered filesystem name the recognizer classifies as neither valid nor superseded is retained as an invalid entry rather than dropped
- [superseded-with-version](tests/residual-retention.property.l1.test.ts): For every injected naming-schema set and selection under which a registered suffix is accepted only by a version ordered before the declared target's, the filesystem source emits the generated ordered name as superseded with that version
- [no-node-below-invalid](tests/spec-tree-source.property.l1.test.ts): No generated registered descendant below an ordered directory that classifies superseded or invalid is emitted as a recognized node

### Test.Compliance: declared selection

- [directory-declaration](tests/source-selection.compliance.l1.test.ts): ALWAYS: the filesystem source created for a product directory without a selection classifies every name against the naming-schema versions that directory's resolved methodology declaration selects, so a reader of a product tree needs to supply none

### Audit: residual

- residual-exposed: ALWAYS: the source hands every name the recognizer classifies invalid to the snapshot's invalid set; a branch that drops, logs, or renames such a name without an entry fails
