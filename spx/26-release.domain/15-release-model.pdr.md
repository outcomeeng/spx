# Release Model

GOVERNS what spx's release capability derives, generates and publishes for any product it runs against
SO THAT the maintainer who releases a product, and the reader of its release notes and documentation
CAN RELY ON a release whose contents come from the product's git history and the specifications that apply to it, in a product with a spec tree and in one without, and which is prepared outside the canonical checkout

## Verification

### Test.Property: release data

- release-data-parts: ALWAYS: release data is the package version, the commit released, the previous release tag, the commits since that tag, the version delta, and the changed paths, computed from the product's git history; without a previous release tag the commits are the full history
- release-data-deterministic: ALWAYS: release-data computation is deterministic — identical repository state yields identical release data

### Test.Compliance: offline computation

- no-network-or-model: NEVER: computing release data reaches a network or model-capable operation or needs model credentials — every dependency required to produce its result is local to the product repository

### Test.Conformance: release notes

- keep-a-changelog: ALWAYS: release notes conform to the Keep a Changelog structure

### Test.Scenario: publication

- tag-equals-version:
  - Given a release tag and the package version
  - When publication verifies them
  - Then publication proceeds only when the tag equals the package version prefixed with `v`

### Audit: contents

- contents-from-history: ALWAYS: a release's contents derive from the product's git history, including changes to decisions, specifications, and implementation
- applicable-specifications: ALWAYS: generated release notes and documentation updates account for the product specification, governing decisions, and every affected specification that applies to the released changes when present; evidence and implementation establish what the release delivers, and a declaration alone never establishes implemented behavior
- faithful-to-changes: ALWAYS: generated release notes and documentation updates stay faithful to the release's changes; each producer and its independent faithfulness auditor judge against identical product context, release inputs, and shared standards
- effect-by-context: NEVER: a commit type determines whether a change has a user-visible effect; every changed implementation path contributes applicable product context or a pre-generation unresolved-path diagnostic
- context-of-both-endpoints: ALWAYS: shared, deleted, and reassigned paths retain all applicable context from both release endpoints, and a path with no applicable specification at either endpoint is reported before generation
- one-version-and-changes: ALWAYS: release notes, documentation updates, and publication agree on the released version and the changes it contains
- spec-tree-optional: ALWAYS: a product without a spec tree can be released

### Audit: preparation and publication

- candidate-on-branch: ALWAYS: product instructions prepare and verify complete release candidates on assigned-worktree branches and integrate them through origin pull requests before the shared executable is refreshed
- no-step-in-canonical-checkout: NEVER: product instructions place a step of release preparation — the version edit, the generated artifacts, or their verification — in the canonical checkout of the product being released, defined by [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md)
- build-provenance: ALWAYS: publication carries build provenance through the registry's trusted-publishing mechanism
- no-gate-on-domain: NEVER: a release is gated on an in-tree domain — running validation, testing, or agentic verification before a release is the product exercising its own commands, not a release dependency
- dependencies-below: NEVER: a release depends on a domain indexed above it; it depends on the spec tree's ownership and evidence links
