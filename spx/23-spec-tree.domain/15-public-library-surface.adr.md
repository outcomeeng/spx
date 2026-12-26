# Public Spec-Tree Library Surface

CONSTRAINS how spx code reads, projects, selects from, and resolves product-path ownership within a spec tree
TO `src/lib/spec-tree/index.ts` as the single public TypeScript import boundary, over a source that carries the grammar selection of its product's methodology declaration under [spx/13-agent-capability-lifecycle.pdr.md](spx/13-agent-capability-lifecycle.pdr.md)
SO THAT consumers depend on stable tree contracts while the library decomposes recognition, assembly, state derivation, and projection internally, and no command module or adapter forms a second source of spec-tree semantics

## Verification

### Test.Scenario: reading

- one-tree-per-read:
  - Given a source that exposes product, node, decision, and evidence records and carries the grammar selection of its product's methodology declaration
  - When `readSpecTree` reads that source
  - Then it returns one snapshot assembled from the records that grammar accepts

### Test.Conformance: public surface

- surface-contract: ALWAYS: the public library surface conforms to the checked TypeScript consumer contract for `SpecTreeSource` with `entries()` and optional `readText(ref)`, `SpecTreeOptions` with `source`, optional `registry`, and optional `evidence`, `readSpecTree(options): Promise<SpecTreeSnapshot>`, `projectSpecTree(snapshot): SpecTreeProjection`, `findNextSpecTreeNode(snapshot): SpecTreeNode | null`, and the ownership operation

### Test.Property: ownership

- ownership-result: ALWAYS: the public ownership operation accepts a snapshot, a product path, and claimed node identities without reading a filesystem or importing a language adapter, and returns a discriminated resolved or unresolved result; a resolved result carries the ordinal deduplicated candidates and their lowest common ancestor as governing owner, using the product root when candidates span top-level branches
- claim-order-free: ALWAYS: duplicate and permuted claims produce the same ownership result, and no claims produce an unresolved one

### Test.Compliance: links and grammar

- link-admission: ALWAYS: the link grammar the surface exports as `createSpecTreeLinkGrammar` and `specTreeLinkGrammar(selection)` admits a tree-absolute link from `spx/` and a node-local link to a target inside the citing node, and an assertion evidence link node-local only; a leading slash, a `../` climb, a relative path entering a descendant node, a backslash separator, and a decision path written as text bind nothing
- carried-grammar: ALWAYS: a read's grammar is the one its source carries, and the read resolves no product configuration

### Audit: library boundary

- consumers-import-surface: ALWAYS: consumers that read, project, or select from a spec tree import through `src/lib/spec-tree/index.ts`; scanner, assembly, recognition, traversal, ownership reduction, and reporting modules remain internal
- exported-contracts: ALWAYS: every public operation that reads, projects, or selects from a spec tree consumes or returns the exported source, snapshot, node, or projection contracts
- extraction-keeps-results: ALWAYS: internal module extraction preserves the public surface and produces the same snapshot and projection for the same source, registry, and evidence inputs
- explicit-dependencies: ALWAYS: public tree operations receive source, registry, and evidence dependencies through explicit inputs rather than reading them from ambient process or filesystem state; the filesystem source factory reads the product directory it is given
- commands-parse-nothing: NEVER: command modules parse spec-tree records, node suffixes, decision suffixes, or hierarchy independently of the public library surface
- callers-own-claims: ALWAYS: callers own the discovery of ownership claims and supply identities derived from evidence reachability, exact audit-declaration path references, or another backend-neutral source
- one-library: ALWAYS: the kind registry and the spec-tree configuration descriptor stay inside the library at `src/lib/spec-tree/config.ts` under [spx/23-spec-tree.domain/21-kind-registry.adr.md](spx/23-spec-tree.domain/21-kind-registry.adr.md), and no parallel `src/spec` library surface exists

### Audit: grammar and tests

- source-carries-selection: ALWAYS: a read receives the grammar selection of its product's methodology declaration through its source and takes no methodology input
- no-consumer-selection: NEVER: a consumer reads a product's tree under a grammar selection other than the one the library resolves from the methodology declaration of the state it reads; a consumer that needs that selection for a check of its own, or that supplies a source of a committed state, obtains it from the library's resolver and hands the source the same selection
- no-module-interception: NEVER: tests replace spec-tree dependencies through module interception; explicit source, registry, and evidence inputs preserve the real library boundary
