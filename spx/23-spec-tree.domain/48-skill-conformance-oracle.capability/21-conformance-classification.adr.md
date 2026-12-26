# Conformance Classification

CONSTRAINS how the skill-conformance oracle judges a path beneath the tracked `spx/` tree
TO a binary verdict, valid for a form a Spec-Tree skill operation produces and foreign for every other path, from a classifier that reads its forms from the versioned grammar and composes the entry recognizer, under [spx/23-spec-tree.domain/29-filename-grammar.capability/21-versioned-grammar-model.adr.md](spx/23-spec-tree.domain/29-filename-grammar.capability/21-versioned-grammar-model.adr.md) and beside [spx/23-spec-tree.domain/43-entry-recognition.capability/21-recognition-classification.adr.md](spx/23-spec-tree.domain/43-entry-recognition.capability/21-recognition-classification.adr.md)
SO THAT a consumer learns whether a skill operation produces a path while the snapshot and its residual stay as entry recognition defines them

## Verification

### Test.Property: verdicts

- one-verdict: ALWAYS: every path beneath the tree receives exactly one verdict, so the valid and foreign sets partition the tree's paths
- verdict-inputs: ALWAYS: a path's verdict is a function of the path, its ancestry context, and the injected naming-schema version set, and for the root product file of the kind it declares, independent of process environment, traversal order, and all other file contents; the ancestry context is the parent node directory slug and kind, and whether the record sits directly under a node directory, under an evidence directory, under an eval-lane directory, under a knowledge root, under a probe directory, or at the product root

### Test.Compliance: recognized forms

- canonical-spec-file: ALWAYS: where the oracle reads the 4.0 version, a spec file carrying the canonical spec document-kind suffix directly within a node directory classifies valid by its suffix, independent of the parent slug
- product-vision-file: ALWAYS: under the 4.0 version a Product Vision file carrying the grammar's product suffix classifies valid directly within a `.product` node directory and foreign within any other node directory
- superseded-spec-file: ALWAYS: where a version the oracle reads, or a known one ordered before the newest it reads, names its spec files `{slug}.md`, a bare `{slug}.md` file directly within a node directory classifies valid when its stem equals the parent node directory slug and foreign when the stem differs; where none does, it classifies foreign
- token-forms: ALWAYS: coordination-note, eval-lane, knowledge-root, and probe-directory paths matching the grammar tokens of a version the oracle reads, and the exclusion registry directly under `spx/`, classify valid, and a path matching no recognized form classifies foreign

### Audit: classifier

- version-set-parameter: ALWAYS: the classifier accepts the naming-schema version set, the versions it knows with those among them it reads, as a parameter defaulting to the library's owned versions for both, so classification is verified by injecting schema-version fixtures
- forms-from-grammar: ALWAYS: the oracle reads every recognized form — spec-file, coordination-note, eval-lane, knowledge-root, probe-directory, exclusion-registry, and the entry-recognizer forms — from the grammar surface of the Node `spx/23-spec-tree.domain/29-filename-grammar.capability`; it hard-codes none and recognizes none the grammar does not declare
- composed-recognizer: ALWAYS: the oracle composes the entry recognizer for product, node, decision, and evidence forms rather than re-deriving them
- recognition-unchanged: NEVER: the oracle alters entry recognition's classification or the assembled snapshot; it is a distinct read over the same grammar
- classifier-fixtures: NEVER: `vi.mock()`, `jest.mock()`, `memfs`, or any test-double stands in for the classifier or its naming-schema version set; tests inject version fixtures as local `as const` parameters and real filesystem records
