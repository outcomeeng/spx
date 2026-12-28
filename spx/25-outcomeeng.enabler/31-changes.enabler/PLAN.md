# Plan: changes

> Reconcile against `spx/PLAN.md` and `changes.md` of this node first. This note is coordination, not product truth.

## Structure

This node holds what SPX says about Changes until another place in the tree takes it. `spx/25-outcomeeng.enabler/31-changes.enabler/32-change-drafts.enabler` owns the storage of local drafts, and `spx/60-surfaces.enabler/21-cli-surface.enabler/21-draft.enabler` owns the commands `spx draft create`, `list`, and `delete`. The kind this node takes in the target tree is governed by `spx/PLAN.md`.

## Boundaries

- SPX creates no hosted store of Changes and no `.spx/changes/` directory. The authoring workflow publishes an approved Change to the store it is configured with.
- An unfinished draft and the output of an audit stay apart from the published Change.
- The commands add no gate for confidentiality and no access control. File-safety checks protect draft operations against overwriting and against paths that leave the store.
