# Methodology Declaration

GOVERNS how a product declares the Outcome Engineering methodology version it targets and the version it migrates from, and how spx reads the product's tree against that declaration
SO THAT a product, the providers it selects and every reader of its tree
CAN RELY ON one exact target methodology version, `MAJOR.MINOR` such as `4.0` or `MAJOR.MINOR.PATCH` such as `4.0.0`, either form selecting the `MAJOR.MINOR` line, and while a migration is open one exact version it migrates from, artifacts at either version staying valid and an agent upgrading each artifact it touches to the target version; on spx reading the tree in the grammar those declarations select, the 4.0 grammar for a version on the 4.0 line and the 3.x grammar for a version on the 3.0, 3.1 or 3.2 line, and both while a migration source on one of those three lines is declared; on a provider's own declaration, `methodology.provides` and `methodology.supports` in its `plugin.json`, deciding which version it serves; and on a methodology version, a capability package version and the spx executable version staying independent axes, with no sentinel standing in for a version

## Verification

### Test.Compliance: grammar selection

- version-line-grammar: ALWAYS: a `methodology.version` on the 4.0 line selects the 4.0 grammar, a `methodology.version` on the 3.0, 3.1 or 3.2 line selects the 3.x grammar, and a `methodology.migratingFrom` on the 3.0, 3.1 or 3.2 line adds the 3.x grammar while it is declared.
- unread-line-fails: ALWAYS: a `methodology.version` or `methodology.migratingFrom` on a line other than 3.0, 3.1, 3.2 and 4.0 fails the read naming the declared version and the lines spx reads.
- one-root-spec: ALWAYS: a tree holding more than one root spec fails the read naming each, and a 4.0 root spec whose front matter does not declare `kind: product` fails the read naming that file.
- no-configured-kinds: ALWAYS: product configuration whose `specTree` section carries a `kinds` field, whether a list of kind names or a map of kind definitions, fails configuration resolution naming `specTree.kinds`.
- selected-grammar-only: NEVER: a read accepts a grammar the methodology declaration does not select.
- either-version-resolves: ALWAYS: while `methodology.migratingFrom` is declared, an artifact written against either the target version or the migration source resolves without failing on version shape alone.

### Test.Property: exact versions

- exact-version: ALWAYS: `methodology.version` and `methodology.migratingFrom` each carry one exact methodology version; a value that is not an exact version, any sentinel included, fails configuration resolution naming the field.

### Test.Compliance: providers

- provider-line-match: ALWAYS: where a provider's `plugin.json` carries a `methodology` block, spx requires the product's `methodology.version` and `methodology.provides` to select the same `MAJOR.MINOR` line, whichever accepted form each declares, and its `methodology.migratingFrom`, when declared, to fall within `methodology.supports`, and fails naming both declarations otherwise.
- provider-undeclared: ALWAYS: where a provider's `plugin.json` carries no `methodology` block, spx reports the match between the product's declaration and that provider as undeclared rather than as verified.
- version-show: ALWAYS: `spx methodology version show` reports the declared methodology version, the declared migration source when one is open, and managed instruction markers without mutation or required network access.
- independent-axes: NEVER: any consumer treats a methodology version, a capability package version or the spx executable version as equal to, ordered against or resolvable from another of the three.

### Test.Conformance: declaration

- declaration-shape: ALWAYS: every resolved product configuration for a product carrying a tracked `spx/` tree declares an exact `methodology.version` and an optional exact `methodology.migratingFrom` in an equivalent shape across `spx.config.yaml`, `spx.config.toml` and `spx.config.json`.
- provider-manifest: ALWAYS: a provider's `plugin.json` declares `methodology.provides` and `methodology.supports` alongside its own `version`, and a consumer selecting that provider for a methodology version reads those fields rather than comparing the two version strings.

### Audit: migration source

- touched-artifact-upgraded: ALWAYS: an agent that changes an artifact declared at the migration source leaves it conforming to the target methodology version.
