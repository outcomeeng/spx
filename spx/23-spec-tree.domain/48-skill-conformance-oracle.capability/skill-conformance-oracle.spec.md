---
id: 01a2adba-39d8-735d-9fe0-807c41ffa423
---

# Skill Conformance Oracle

PROVIDES a context-aware binary recognizer that classifies every path inside `spx/` as valid (a path a skill-driven operation produces) or foreign (a path no recognized Spec-Tree form covers), covering node directories, decision records, product files, evidence files, spec files, coordination notes, eval-lane directories, knowledge roots, probe directories, and the exclusion registry
SO THAT eval-lane assertions and any consumer that validates a materialized spec tree
CAN determine which paths are skill-produced without owning grammar vocabulary or placement rules themselves

## Assertions

### Test.Mapping: [path-forms](tests/skill-conformance-oracle.mapping.l1.test.ts)

Each path beneath `spx/` maps to its verdict by the recognized Spec-Tree form it matches, where the oracle reads every known naming-schema version.

| Case                | Path                                     | Verdict |
| ------------------- | ---------------------------------------- | ------- |
| node-directory      | a node directory                         | valid   |
| decision-record     | a decision record                        | valid   |
| product-file        | a product file                           | valid   |
| evidence-file       | an evidence file                         | valid   |
| spec-file           | a spec file                              | valid   |
| coordination-note   | `PLAN.md` or `ISSUES.md`                 | valid   |
| eval-lane-directory | an eval-lane directory `evals/{rule}/`   | valid   |
| knowledge-root      | a knowledge root `knowledge/`            | valid   |
| probe-directory     | a probe directory `probes/{probe-slug}/` | valid   |
| exclusion-registry  | `spx/EXCLUDE`                            | valid   |
| unmatched-path      | a path that matches no recognized form   | foreign |

### Test.Mapping: [spec-files](tests/spec-file.mapping.l1.test.ts)

Each spec file or Product Vision file directly within a node directory maps to its verdict by its suffix, its stem, and the kind of that directory, where the oracle reads the 4.0 naming-schema version and knows an earlier one whose spec files are named `{slug}.md`.

| Case                 | File directly within a node directory                                                       | Verdict |
| -------------------- | ------------------------------------------------------------------------------------------- | ------- |
| canonical-same-slug  | a file with the canonical spec document-kind suffix whose stem is the parent slug           | valid   |
| canonical-other-slug | a file with the canonical spec document-kind suffix whose stem differs from the parent slug | valid   |
| bare-same-slug       | a bare `{slug}.md` file whose stem matches the parent node directory slug                   | valid   |
| bare-other-slug      | a bare `{slug}.md` file whose stem differs from the parent node directory slug              | foreign |
| vision-in-product    | a file with the grammar's product suffix, within a `.product` node directory                | valid   |
| vision-compat        | a migration-compatible `{slug}.spec.md`, within a `.product` node directory                 | valid   |
| vision-in-other-kind | a file with the grammar's product suffix, within any other node directory                   | foreign |

### Test.Mapping: [lane-directories](tests/knowledge-probe.mapping.l1.test.ts)

Each `knowledge/` and `probes/` directory maps to its verdict by the directory that holds it and by whether the naming-schema versions the oracle reads include the 4.0 version.

| Case                        | Directory                                                     | Versions read | Verdict |
| --------------------------- | ------------------------------------------------------------- | ------------- | ------- |
| knowledge-in-node           | `knowledge/` directly within a node directory                 | include 4.0   | valid   |
| knowledge-at-root           | `knowledge/` directly under `spx/`                            | include 4.0   | valid   |
| probes-in-node              | `probes/` directly within an output or variant node directory | include 4.0   | valid   |
| knowledge-without-four-zero | `knowledge/` within a node directory                          | exclude 4.0   | foreign |
| probes-without-four-zero    | `probes/` within a node directory                             | exclude 4.0   | foreign |

### Test.Property: verdicts

- [one-verdict](tests/skill-conformance-oracle.property.l1.test.ts): Classification is exhaustive and binary: every path receives exactly one verdict, valid or foreign
- [lane-contents](tests/knowledge-probe.property.l1.test.ts): When the oracle reads the 4.0 naming-schema version, every path beneath a `knowledge/` directory it admits maps to valid; under an admitted `probes/` directory, every probe directory whose name is a slug maps to valid, as do its `probe.md`, each `{slug}.{ext}` artifact file in it, and its `runs/` directory with every path beneath; and every other entry under `probes/` or under a probe directory maps to foreign
- [lane-contents-other-versions](tests/knowledge-probe.property.l1.test.ts): When the naming-schema versions the oracle reads exclude the 4.0 version, every path beneath a `knowledge/` or `probes/` directory within a node directory maps to foreign

### Test.Compliance: recognized forms

- [recognized-never-foreign](tests/skill-conformance-oracle.compliance.l1.test.ts): NEVER: a path matching any recognized form is classified foreign

### Audit: classifier

- forms-from-grammar: ALWAYS: the oracle's recognized-form set derives entirely from the grammar vocabulary the Node `spx/23-spec-tree.domain/29-filename-grammar.capability` exposes; a form hard-coded in the oracle, or one the grammar does not declare, fails
- version-set-parameter: ALWAYS: the classifier takes the naming-schema version set as a parameter that defaults to the library's owned versions; a classifier that reads a fixed version set fails
- composed-recognizer: ALWAYS: the oracle calls the entry recognizer for product, node, decision, and evidence forms; a second derivation of one of these forms in the oracle fails
- recognition-unchanged: NEVER: the oracle changes a source entry, a classification of entry recognition, or the assembled snapshot; each write to one of them fails
- classifier-fixtures: ALWAYS: oracle tests pass version fixtures as local `as const` parameters and real filesystem records; `vi.mock()`, `jest.mock()`, `memfs`, or another test-double in one of them fails
