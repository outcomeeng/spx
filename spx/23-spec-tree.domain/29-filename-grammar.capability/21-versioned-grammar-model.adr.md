# Versioned Filename Grammar Model

CONSTRAINS how the filename grammar holds its versions
TO one shared token vocabulary together with an ordered set of naming-schema versions keyed by semantic version, each composing the token sets it accepts from that vocabulary and naming the methodology lines it serves, under [spx/23-spec-tree.domain/21-kind-registry.adr.md](spx/23-spec-tree.domain/21-kind-registry.adr.md) and [spx/23-spec-tree.domain/26-filename-grammar.adr.md](spx/23-spec-tree.domain/26-filename-grammar.adr.md)
SO THAT each version can be judged on its own while no literal is declared twice, and a superseded entry can name the version it matched

## Verification

### Test.Mapping: version-lines

Each naming-schema version maps to the methodology lines it serves.

| Case          | Naming-schema version | Methodology lines served                                                             |
| ------------- | --------------------- | ------------------------------------------------------------------------------------ |
| first-version | the first version     | none, so that names of the era before 3.0 classify as superseded rather than invalid |
| three-x       | the 3.x version       | `3.0`, `3.1`, `3.2`                                                                  |
| four-zero     | the 4.0 version       | `4.0`                                                                                |

### Test.Property: versions

- ordered-versions: ALWAYS: naming-schema versions form an ordered set keyed by semantic version, and a declaration's valid versions are those serving `methodology.version`, plus those serving `methodology.migratingFrom` while it is declared
- independent-versions: ALWAYS: each naming-schema version is a composition that references token sets of the shared vocabulary, and a name's classification against a version is a function of that version's accepted token sets alone, independent of the other versions, process environment, and file contents
- superseded-suffixes: ALWAYS: under a methodology declaration, the superseded suffix set equals the union of the accepted suffix sets of the versions ordered before the declared target's, less the union of the valid versions' accepted suffix sets

### Test.Compliance: vocabulary

- registry-suffixes: ALWAYS: each version's registered-kind node suffixes and decision suffixes project from the kind registry rather than re-declaring suffix literals
- unregistered-suffixes: NEVER: a suffix no registered kind uses is added to the kind registry to make a version self-contained; such suffixes live in the shared vocabulary, which holds exactly the versions' accepted node suffixes less the registered kinds' suffixes and the product suffix
- newest-computed: ALWAYS: the newest naming-schema version exposed through the library surface is computed as the maximum of the version set under semantic-version ordering, never declared apart from that set

### Audit: succession

- breaking-is-major: ALWAYS: a change by which a version stops accepting a node suffix, a spec-file form, or a product-root form it accepted is a major increment
