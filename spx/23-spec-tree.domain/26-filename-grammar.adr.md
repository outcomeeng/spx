# Filename Grammar Ownership

CONSTRAINS where the grammar of the names beneath `spx/` stands and how a read classifies a name
TO an ordered set of self-contained naming-schema versions in the spec-tree library, from which a product's methodology declaration selects the members a read accepts, under [spx/13-agent-capability-lifecycle.pdr.md](spx/13-agent-capability-lifecycle.pdr.md) and [spx/23-spec-tree.domain/21-kind-registry.adr.md](spx/23-spec-tree.domain/21-kind-registry.adr.md)
SO THAT the code that enforces the grammar owns it, a name of an earlier grammar is told from one no grammar knows, and spx depends on no downstream product at build or run time

## Verification

### Test.Property: classification

- three-classes: ALWAYS: a read classifies every ordered directory it reaches beneath the tree as exactly one of valid, superseded, or invalid, and invalid is the complement of the union of valid and superseded among them; a file directly under `spx/` in a product-root form that no selected version accepts and an earlier one does is superseded, and every other file that matches no form a selected version accepts yields no entry
- accepted-sets: ALWAYS: a name a selected version accepts is valid, apart from a directory whose suffix has no backing kind; a directory name whose node suffix, or a product-root name whose form, no selected version accepts, and that a version ordered before the declared target's accepts, is superseded; so an ordered directory whose name only a later grammar accepts is invalid, and a file whose name only a later grammar accepts yields no entry
- selection-from-declaration: ALWAYS: the selected versions are a function of the methodology declaration alone
- classification-inputs: ALWAYS: a name's classification is a function of the selected versions, the declared target, and the name with its enclosing path alone, independent of process environment, traversal order, and file contents; only the root product file is also judged by the `kind` its front matter declares
- self-contained-versions: ALWAYS: the grammar is an ordered set of self-contained naming-schema versions, each carrying its accepted filename forms, from which the product's methodology declaration selects the members a read accepts

### Audit: grammar

- tokens-once: ALWAYS: every Spec-Tree filename grammar token — kind and product suffixes, evidence modes, execution levels, language tails, the runner token, segment and order separators, the order pattern, coordination-note names, and eval-lane names — is declared exactly once in the spec-tree library's `as const` registry surface and consumed through the library surface
- forms-in-one-spec: NEVER: a Decision Record lists the filename forms a naming-schema version accepts; they stand in the Assertions of the Node `spx/23-spec-tree.domain/29-filename-grammar.capability`
- library-owned-versions: ALWAYS: the naming-schema versions are owned by the spec-tree library and exposed through its surface; downstream products obtain them by invoking spx
- hand-authored-registry: NEVER: the grammar registry is produced by codegen, a build step, or runtime scanning; it is hand-authored `as const`
- no-outside-artifact: NEVER: spx reads the methodology-documentation product, or any artifact outside the product tree, to recognize or classify a filename
- shared-reporter: ALWAYS: grammar emission accepts the output format as a parameter and renders through the shared multi-format reporter, never through a second implementation of that rendering

### Audit: recognition

- recognizer-parameters: ALWAYS: the recognizer accepts the naming-schema versions, the selection the methodology declaration derives, and a filesystem record as parameters and returns a classification of valid, superseded with its version, or invalid
- residual-exposed: ALWAYS: the reader retains every name the recognizer classifies as neither valid nor superseded and exposes that residual as the invalid set through the spec-tree snapshot
- earlier-versions-consulted: NEVER: a name's classification is determined from the selected versions alone; supersession requires consulting the versions ordered before the declared target's
- no-mixed-containment: NEVER: recognition or a read checks containment between a node of one selected grammar and a node of the other
- injected-fixtures: ALWAYS: recognizer and grammar tests inject schema-version fixtures constructed as local `as const` objects passed as parameters, with real filesystem records and no `vi.mock()`, `jest.mock()`, `memfs`, or other mocking mechanism
