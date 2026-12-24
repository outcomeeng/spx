---
malleability: spec
---

# Spec Tree

PROVIDES a backend-neutral spec-tree library with a single public TypeScript surface for source records, tree snapshots, node state, projections, next-node selection, product-path ownership resolution, and link-target classification with decision-citation resolution, plus kind vocabulary owned by `KIND_REGISTRY`
SO THAT spec commands, spec application, validation, testing, release context selection, session handoff, and adapters for filesystem, Linear, GitHub Issues, ORM-backed records, or paper ledgers
CAN consume the product's spec tree through stable contracts without owning traversal, suffix parsing, hierarchy assembly, state derivation, ownership reduction, or registry vocabulary themselves

## Assertions

### Scenarios

- Given a `SpecTreeSource` that exposes product, node, decision, and evidence records, when `readSpecTree({ source })` runs, then it returns a `SpecTreeSnapshot` with recognized entries, assembled parent-child relationships, sorted siblings, decisions, derived node states, and the evidence references each node's spec declares ([test](tests/spec-tree-surface.scenario.l1.test.ts))
- Given a product directory whose methodology declaration's `methodology.version` is on the 4.0 line, when `readSpecTree` reads the source `createFilesystemSpecTreeSource({ productDir })` creates for that directory, then the root spec and node directories the 4.0 grammar accepts are valid entries and `.enabler` and `.outcome` node directories classify superseded ([test](tests/grammar-selection.scenario.l1.test.ts))
- Given a product directory whose methodology declaration's `methodology.version` is on the 3.2 line, when `readSpecTree` reads the source `createFilesystemSpecTreeSource({ productDir })` creates for that directory, then the root and node directories the 3.x grammar accepts are valid entries and node directories whose suffix only the 4.0 grammar accepts classify invalid ([test](tests/grammar-selection.scenario.l1.test.ts))
- Given a product directory whose methodology declaration's `methodology.version` is on the 4.0 line and whose `methodology.migratingFrom` is on the 3.2 line, when `readSpecTree` reads the source `createFilesystemSpecTreeSource({ productDir })` creates for that directory, then every name either grammar accepts is a valid entry of the one assembled tree ([test](tests/grammar-selection.scenario.l1.test.ts))
- Given a product directory whose `methodology.version` or `methodology.migratingFrom` is on a line other than 3.0, 3.1, 3.2, and 4.0, such as `3.3.0`, when `readSpecTree` reads the source `createFilesystemSpecTreeSource({ productDir })` creates for that directory, then the read fails naming the declared version and the methodology lines spx reads ([test](tests/grammar-selection.scenario.l1.test.ts))
- Given a tree holding more than one root product file (any combination of `<name>.product.md` and `<name>.spec.md`), or a 4.0 root product file (`<name>.product.md` or migration-compatible `<name>.spec.md`) whose front matter does not declare `kind: product` (except a 3.x root `<name>.product.md` admitted through a selected 3.x version while `methodology.migratingFrom` is declared), when `readSpecTree` runs, then the read fails naming each offending file ([test](tests/grammar-selection.scenario.l1.test.ts))
- Given a 4.0 product directory holding a root `<name>.product.md` Product Vision declaring `kind: product` (or migration-compatible `<name>.spec.md` declaring `kind: product`), a nested `<index>-<slug>.product/<slug>.product.md`, and a Portfolio reference `<index>-<slug>.product/<slug>.product.md` (with `readSpecTree` falling back to migration-compatible `<slug>.spec.md` inside a `.product` directory when `<slug>.product.md` is absent), when `readSpecTree` runs, then it assembles the root product and each `.product` node resolving its Product Vision file for context queries and validation ([test](tests/grammar-selection.scenario.l1.test.ts))

### Mappings

- Each link target maps to one link kind: a URL scheme to `url`, a fragment or query alone to `no-path`, a leading slash to `root-anchored`, a `..` segment to `parent-climb`, a relative path whose first segment names a node directory to `descendant-node`, a backslash separator to `backslash-separated`, a path from `spx/` to `tree-absolute`, and any other relative path to `node-local`; only `tree-absolute` and `node-local` resolve to a product-relative path ([test](tests/link-grammar.mapping.l1.test.ts))

### Conformance

- `src/lib/spec-tree/index.ts` exports the declared source, options, snapshot, node, read, projection, next-node, ownership, registry, and grammar contracts ([test](tests/spec-tree-surface.conformance.l1.test.ts))

### Properties

- Ownership resolution returns the ordinally deduplicated candidate nodes and their lowest common ancestor as governing owner for every product path and set of claimed node identities, using the product root when candidates span top-level branches and an unresolved result when no candidate exists; source backend, duplicate claims, and claim order do not change the result ([test](tests/spec-tree-ownership.property.l1.test.ts))

### Compliance

- ALWAYS: decisions with a parent id attach to that parent node and remain available in the snapshot's flat decision list ([test](tests/decision-attachment.compliance.l1.test.ts))
- ALWAYS: a decision citation binds only through a `tree-absolute` or `node-local` link whose resolved path names a decision record the selection recognizes; a decision path written as text, bare or in an inline code span, binds none ([test](tests/link-grammar.compliance.l1.test.ts))
- NEVER: a `test`, `eval`, or `probe` evidence link is admitted `tree-absolute` ([test](tests/link-grammar.compliance.l1.test.ts))
- NEVER: parse spec-tree source records, directory suffixes, or decision suffixes inside CLI command modules; commands consume snapshots and projections from the public surface ([audit])

### Test.Compliance: lint boundary

- [lint-rejects-bypass](tests/spec-tree-lint-boundary.compliance.l1.test.ts): ALWAYS: the spec-tree lint rules reject a consumer that imports an internal spec-tree module and a spec-tree test that intercepts a module, and accept a consumer of the public surface and a test that injects its source.
- [lint-configuration-applies](tests/spec-tree-lint-boundary.compliance.l2.test.ts): ALWAYS: the ESLint configuration of the product applies these rules with the same results.

### Audit: library boundary

- import-boundary: ALWAYS: source consumers import spec-tree contracts through `src/lib/spec-tree/index.ts`; internal modules stay behind this boundary
- no-module-interception: NEVER: use `vi.mock()`, `jest.mock()`, `memfs`, or module interception for spec-tree registry or source tests, per [spx/23-spec-tree.enabler/15-public-library-surface.adr.md](15-public-library-surface.adr.md) and [spx/23-spec-tree.enabler/21-kind-registry.adr.md](21-kind-registry.adr.md)
