# Recognition Classification Result

CONSTRAINS what the recognizer returns for a record beneath `spx/`
TO one source-entry union in which superseded and invalid stand beside product, node, decision, and evidence, judged against the versions and the selection the source supplies, under [spx/23-spec-tree.domain/26-filename-grammar.adr.md](spx/23-spec-tree.domain/26-filename-grammar.adr.md) and [spx/23-spec-tree.domain/29-filename-grammar.capability/21-versioned-grammar-model.adr.md](spx/23-spec-tree.domain/29-filename-grammar.capability/21-versioned-grammar-model.adr.md)
SO THAT one entry stream partitions into the valid tree, the superseded list, and the invalid residual without a second traversal, and ordinary content never buries a non-conforming attempt

## Verification

### Test.Compliance: classified entries

- attempts-classified: ALWAYS: every ordered `{NN}-{slug}{suffix}` directory, every product-root file in a form a selected or an earlier version accepts, and every decision file and every evidence file under a node's `tests/` in a form a selected version accepts maps to a classified source entry — valid (product, node, decision, or evidence), superseded (a product or node carrying the newest version it matched), or invalid (a node); a root product file without the `kind` its selected version needs fails the read
- no-attempt-dropped: NEVER: an ordered `{NN}-{slug}{suffix}` directory is dropped; a suffix matching neither a selected nor an earlier version is retained as an invalid entry
- unbacked-suffix: ALWAYS: a suffix a selected version accepts with no backing registered kind classifies invalid, apart from the product suffix, which reads as a node of kind `product`, and the suffixes of the era before 3.0, which read as nodes of kind `capability`
- content-yields-no-entry: NEVER: a record attempting no recognized spec-tree form, such as a node's own spec file, a coordination note, or an unrelated file, is forced into the residual; it yields no entry
- valid-descent: ALWAYS: directory descent follows valid node entries and directories that yield no entry, such as `tests/`; superseded and invalid ordered directories are not traversed
- one-part-each: ALWAYS: the valid tree, the superseded list, and the invalid residual partition the classified ordered directories, each of which appears in exactly one
- separate-fields: ALWAYS: the snapshot carries the superseded entries and the invalid residual as fields distinct from the assembled valid tree
- no-hardcoded-form: NEVER: classification branches on a suffix or naming form that neither the injected versions nor the shared grammar vocabulary declares

### Audit: one entry stream

- union-members: ALWAYS: superseded and invalid are members of the source-entry union, so one entry stream carries every classification without a parallel channel or a separate scanner
