# Open Issues

## Command/domain boundary assigns config behavior to the command layer

`src/commands/config/` owns config output composition, validation success text, and config-file read sequencing. `src/domains/config/` owns Commander registration, dependency construction, stream writes, and process exit. The naming suggests the inverse boundary: command modules should stay close to CLI invocation, while domain modules should own reusable config behavior.

This mismatch makes config harder to compare with other domains and makes future domain logic easy to place in `src/commands/config/` by default. It also affects the validation domain, where some command modules contain the bulk of the validation pipeline behavior.

**Resolution:** Add or revise the command/domain architecture decision before moving code. The decision should define the CLI adapter boundary, the domain behavior boundary, dependency injection ownership, and the expected test level for each side. Then refactor config first as the pilot domain and apply the same rule to validation once the pilot passes `spx validation all`.

**Skills:** `spec-tree:align`, `typescript:architect-typescript`, `typescript:audit-typescript-architecture`, `typescript:test-typescript`, `typescript:code-typescript`, `typescript:audit-typescript`.

## Governing guides name the overlay as the Change store source `spx/16-config.enabler/config.md` `The orchestration and Change coordination contract uses this resolved binding` `AGENTS.md Change Lifecycle`

The assertion places the Product and Change Store binding in the repository's selected `spx.config.toml`, `spx.config.yaml`, or `spx.config.json`, resolved by SPX. It gives `spx/local/changes.md` no binding or fallback and orders the overlay's retirement after the consumer specifications move their store and Product reads to SPX. `spx/local/changes.md` holds the Repository and the Product, the installed Change skills read both from it, and the Change Lifecycle section and the `skill_sources` passage of `AGENTS.md` and `CLAUDE.md` direct a reader there. The assertion and those consumers name different files as the source of the binding.

**Resolution:** The entry settles when the product-tree template and the Change skills take the store and the Product from SPX, or when the consumer specifications have moved their store and Product reads to SPX and the overlay is retired.

## Changed testing modules reach no owning-node evidence audit

**Evidence:** the approval of `spx/23-spec-tree.enabler/32-spec-tree-source.enabler` at `f5801f4f3` (`0c29211f4` rebased) judged an earlier content of `testing/generators/spec-tree/naming-schema-version.ts`, which its residual-retention tests import and which a later round on `spx/54-diagnose.enabler/43-methodology-context.enabler` rewrote. The module's owner is `spx/23-spec-tree.enabler/29-filename-grammar.enabler`, whose evidence audit judges its current content. No evidence audit judges the config generators under `testing/generators/config/`, because their owning node `spx/16-config.enabler` declares `malleability: spec` and carries no evidence audit of them. The owning-node reading is that a changed `testing/` module is judged by the evidence audit of the node that owns the behavior it mediates, and by the changes review where no such audit exists.

**Impact:** a change to a testing module can read as judged when the approval that judged it belonged to a different node and to an earlier content of the module, and a module under a spec-malleable node is judged by no evidence audit.

**Settlement condition:** each changed `testing/` module names the node whose audit judges it, the spec-malleable config node either carries evidence audited under its own node or its generators are recorded as judged by the changes review, and an approval records which module contents it judged.

## The configuration-governed execution rule rests on audit where a test could decide it

[`spx/spx.spec.md`](spx/spx.spec.md) holds the rule that `spx.config.{toml,json,yaml}` governs spec-tree testing and validation as an audit rule. A test could decide it.

**Impact:** command-local policy or an ad hoc file that bypasses the configuration passes until an audit looks for it.

**Settlement condition:** when the rule moves from the Product spec to its Node, it carries deterministic evidence, or the Node states why the rule needs judgment.
