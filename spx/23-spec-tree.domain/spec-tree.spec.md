---
id: 01a2adba-39d8-79a2-a694-00364084c11c
malleability: spec
---

# Spec Tree

DEFINES a naming-schema version AS one complete set of the filename forms that the methodology lines it serves accept
DEFINES a superseded name AS a directory name whose node suffix, or a product-root name whose form, no version the methodology declaration selects accepts and that a version ordered before the declared target's accepts
DEFINES an invalid name AS the name of an ordered directory, one that opens with an index and a hyphen, that is neither valid under a selected version nor superseded
OWNS the backend-neutral spec-tree library with a single public TypeScript surface for source records, tree snapshots, node state, projections, next-node selection, product-path ownership resolution, and link-target classification with decision-citation resolution, plus the kind vocabulary of `KIND_REGISTRY`, under [spx/23-spec-tree.domain/15-public-library-surface.adr.md](spx/23-spec-tree.domain/15-public-library-surface.adr.md), [spx/23-spec-tree.domain/21-kind-registry.adr.md](spx/23-spec-tree.domain/21-kind-registry.adr.md), and [spx/23-spec-tree.domain/26-filename-grammar.adr.md](spx/23-spec-tree.domain/26-filename-grammar.adr.md)
SO THAT spec commands, spec application, validation, testing, release context selection, session handoff, and adapters for filesystem, Linear, GitHub Issues, ORM-backed records, or paper ledgers
CAN consume the product's spec tree through stable contracts without owning traversal, suffix parsing, hierarchy assembly, state derivation, ownership reduction, or registry vocabulary themselves

## Assertions

### Test.Scenario: reading a source

- [snapshot-from-records](tests/spec-tree-surface.scenario.l1.test.ts):
  - Given a `SpecTreeSource` that exposes product, node, decision, and evidence records
  - When `readSpecTree({ source })` runs
  - Then it returns a `SpecTreeSnapshot` with recognized entries, assembled parent-child relationships, sorted siblings, decisions, derived node states, and the evidence references each node's spec declares

### Test.Scenario: grammar selection

- [four-zero-declaration](tests/grammar-selection.scenario.l1.test.ts):
  - Given a product directory whose methodology declaration's `methodology.version` is on the 4.0 line
  - When `readSpecTree` reads the source `createFilesystemSpecTreeSource({ productDir })` creates for that directory
  - Then the root spec and node directories the 4.0 grammar accepts are valid entries, and `.enabler` and `.outcome` node directories classify superseded
- [three-two-declaration](tests/grammar-selection.scenario.l1.test.ts):
  - Given a product directory whose methodology declaration's `methodology.version` is on the 3.2 line
  - When `readSpecTree` reads the source `createFilesystemSpecTreeSource({ productDir })` creates for that directory
  - Then the root and node directories the 3.x grammar accepts are valid entries, and node directories whose suffix only the 4.0 grammar accepts classify invalid
- [migrating-declaration](tests/grammar-selection.scenario.l1.test.ts):
  - Given a product directory whose methodology declaration's `methodology.version` is on the 4.0 line and whose `methodology.migratingFrom` is on the 3.2 line
  - When `readSpecTree` reads the source `createFilesystemSpecTreeSource({ productDir })` creates for that directory
  - Then every name either grammar accepts is a valid entry of the one assembled tree
- [unread-line](tests/grammar-selection.scenario.l1.test.ts):
  - Given a product directory whose `methodology.version` or `methodology.migratingFrom` is on a line other than 3.0, 3.1, 3.2, and 4.0, such as `3.3.0`
  - When `readSpecTree` reads the source `createFilesystemSpecTreeSource({ productDir })` creates for that directory
  - Then the read fails naming the declared version and the methodology lines spx reads

### Test.Scenario: root product files

- [several-roots](tests/grammar-selection.scenario.l1.test.ts):
  - Given a tree holding more than one file that a version the methodology declaration selects accepts as its root product file, under 4.0 in any combination of `<name>.product.md` and `<name>.spec.md` that declare `kind: product`
  - When `readSpecTree` runs
  - Then the read fails naming each root product file
- [root-without-kind](tests/grammar-selection.scenario.l1.test.ts):
  - Given a 4.0 root product file, `<name>.product.md` or migration-compatible `<name>.spec.md`, whose front matter does not declare `kind: product`, and which is no 3.x root `<name>.product.md` admitted through a selected 3.x version while `methodology.migratingFrom` is declared
  - When `readSpecTree` runs
  - Then the read fails naming that file
- [product-vision-files](tests/grammar-selection.scenario.l1.test.ts):
  - Given a 4.0 product directory holding a root `<name>.product.md` Product Vision or migration-compatible `<name>.spec.md`, either declaring `kind: product`, a nested `<index>-<slug>.product/<slug>.product.md`, and a Portfolio reference `<index>-<slug>.product/<slug>.product.md`
  - When `readSpecTree` runs
  - Then it assembles the root product and each `.product` node, resolving its Product Vision file for context queries and validation, and falls back to migration-compatible `<slug>.spec.md` inside a `.product` directory when `<slug>.product.md` is absent

### Test.Mapping: [link-kinds](tests/link-grammar.mapping.l1.test.ts)

Each link target maps to the link kind of the first case below, from the top, whose condition it meets. The case `url` reads the target as written. Every other case reads its path, which is the target without its query and fragment, percent-decoded where its escapes decode, and split into segments at each slash and backslash.

| Case                | Condition                                                                                              | Link kind             | Resolves to a product-relative path |
| ------------------- | ------------------------------------------------------------------------------------------------------ | --------------------- | ----------------------------------- |
| url                 | the target starts with a URL scheme                                                                    | `url`                 | no                                  |
| no-path             | the path is empty, as in a fragment or a query alone                                                   | `no-path`             | no                                  |
| root-anchored       | the path starts with a slash or a backslash                                                            | `root-anchored`       | no                                  |
| parent-climb        | the path holds a `..` segment                                                                          | `parent-climb`        | no                                  |
| descendant-node     | the first segment of the path that is neither empty nor `.` names a valid or superseded node directory | `descendant-node`     | no                                  |
| backslash-separated | the path holds a backslash                                                                             | `backslash-separated` | no                                  |
| tree-absolute       | the path starts with `spx/`                                                                            | `tree-absolute`       | yes                                 |
| node-local          | any other path                                                                                         | `node-local`          | yes                                 |

### Test.Conformance: public surface

- [surface-exports](tests/spec-tree-surface.conformance.l1.test.ts): ALWAYS: `src/lib/spec-tree/index.ts` exports the declared source, options, snapshot, node, read, projection, next-node, ownership, registry, and grammar contracts

### Test.Property: ownership

- [governing-owner](tests/spec-tree-ownership.property.l1.test.ts): ALWAYS: ownership resolution returns the ordinally deduplicated candidate nodes and their lowest common ancestor as governing owner for every product path and set of claimed node identities, using the product root when candidates span top-level branches and an unresolved result when no candidate exists; source backend, duplicate claims, and claim order do not change the result

### Test.Compliance: decisions and links

- [decision-attachment](tests/decision-attachment.compliance.l1.test.ts): ALWAYS: decisions with a parent id attach to that parent node and remain available in the snapshot's flat decision list
- [citation-by-link](tests/link-grammar.compliance.l1.test.ts): ALWAYS: a decision citation binds only through a `tree-absolute` or `node-local` link whose resolved path names a decision record the selection recognizes; a decision path written as text, bare or in an inline code span, binds none
- [evidence-node-local](tests/link-grammar.compliance.l1.test.ts): NEVER: a `test`, `eval`, or `probe` evidence link is admitted `tree-absolute`

### Test.Compliance: lint boundary

- [lint-rejects-bypass](tests/spec-tree-lint-boundary.compliance.l1.test.ts): ALWAYS: the spec-tree lint rules reject a consumer that imports an internal spec-tree module and a spec-tree test that intercepts a module, and accept a consumer of the public surface and a test that injects its source
- [lint-configuration-applies](tests/spec-tree-lint-boundary.compliance.l2.test.ts): ALWAYS: the ESLint configuration of the product applies these rules with the same results

### Audit: library boundary

- import-boundary: ALWAYS: source consumers import spec-tree contracts through `src/lib/spec-tree/index.ts`; a module outside `src/lib/spec-tree/` that imports another module of it fails
- commands-parse-nothing: NEVER: a CLI command module parses spec-tree source records, directory suffixes, decision suffixes, or hierarchy; commands consume snapshots and projections from the public surface, and each command module that splits a tree name or matches a suffix itself fails
- exported-operation-contracts: ALWAYS: each operation `src/lib/spec-tree/index.ts` exports names only types that module exports; an operation whose signature names an unexported type fails
- explicit-inputs: ALWAYS: tree operations receive source, registry, and evidence through their parameters; an operation that reads the process environment, the working directory, or the filesystem for one of them fails, apart from the filesystem source factory, which reads the product directory it is given
- claims-from-callers: ALWAYS: ownership resolution takes the claimed identities from its caller; a search for claims inside the library fails
- one-library: ALWAYS: the kind registry and the configuration descriptor stand in `src/lib/spec-tree/config.ts`; a second spec-tree library surface, such as `src/spec`, fails
- extraction-keeps-results: ALWAYS: a change that moves code between internal modules leaves the exported surface and the snapshot and projection for equal inputs as they were; an export or a result that changes with the move fails
- no-module-interception: NEVER: a spec-tree registry or source test uses `vi.mock()`, `jest.mock()`, `memfs`, or module interception; each such use fails

### Audit: grammar selection

- selection-through-source: ALWAYS: a read receives the grammar selection through its source; a methodology parameter on a read operation fails
- no-consumer-selection: NEVER: a consumer reads a product's tree under a grammar selection other than the one the library resolves from the methodology declaration of the state it reads; a consumer that builds a selection itself fails, and so does one whose source carries the selection of another state
