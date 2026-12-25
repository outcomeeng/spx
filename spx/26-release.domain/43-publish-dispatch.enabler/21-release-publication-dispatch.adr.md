# Release Publication Dispatch

CONSTRAINS how a verified release is published to the package registry and the repository host
TO `spx release publish` as the single resumable operation, which confirms or creates the provenance-bearing package publication first and then reconciles one GitHub Release, over injected registry and repository-host boundaries, under [spx/26-release.domain/18-release-architecture.adr.md](spx/26-release.domain/18-release-architecture.adr.md) and [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md)
SO THAT no public release page claims a package the registry does not hold, and the same operation repairs a partly failed publication

## Verification

### Test.Compliance: publication

- registry-record-confirmed: ALWAYS: package publication confirmation compares an existing registry record with the verified package name, version, tagged commit identity, and provenance requirements before treating the package as published
- confirmation-reads: ALWAYS: a fresh publication's confirmation classifies each read before it waits — no record yet, or a record matching the verified name, version, and tagged commit but carrying no provenance, is re-read under a bounded backoff, while a record naming another name, version, or commit fails at once with the differing field named, and an exhausted backoff fails the publication with the hosted release unchanged
- exact-changelog-section: ALWAYS: changelog-section extraction returns the exact validated section for the verified release version and rejects changelogs that omit that version or define it more than once
- hosted-release-reconciled: ALWAYS: GitHub Release reconciliation derives the tag, title, target commit, and body from verified release inputs and performs an idempotent create-or-update operation only after package confirmation succeeds
- tagged-checkout-only: NEVER: a package publication is attempted from a product checkout whose head is not the tagged commit — publication fails before any package-registry or repository-host request
- workflow-authority: ALWAYS: the publication workflow installs the packaged CLI's runtime dependencies and invokes `spx release publish` with the tag that triggered the run, only after deterministic verification, and grants the publication job the minimum combined authority of `contents: write` and `id-token: write`, while every other job retains read-only repository contents

### Audit: outcome of a dispatch

- published-and-exposed: ALWAYS: successful dispatch implies that the verified package identity exists with provenance and exactly one GitHub Release for the tag exposes the validated changelog section
- repeat-converges: ALWAYS: repeated dispatch with the same verified release inputs converges on the same registry and GitHub state without attempting a duplicate package publication
- tagged-payload: ALWAYS: package publication is attempted only from a product checkout whose head is the tagged commit, so the payload the registry receives and the commit it records are the tag's; a mismatch fails before the immutable publish rather than after it
- host-after-registry: ALWAYS: GitHub Release mutation occurs only after package publication is confirmed for the verified release identity

### Audit: orchestration

- injected-publishers: ALWAYS: release-publication orchestration receives typed release data, a validated changelog section, a package publisher, a repository-host release publisher, and the confirmation's wait between attempts through explicit inputs and injected interfaces, so the orchestration holds no timer of its own
- transport-with-backend: ALWAYS: package-registry and repository-host transport mechanics live with their owning backend concerns behind the injected publication boundaries
- no-prose-in-publication: NEVER: publication orchestration invokes a model, regenerates release prose, or accepts independently authored GitHub Release content
- no-logic-in-workflow: NEVER: workflow scripts reimplement release identity checks, changelog-section extraction, retry classification, or hosted-release reconciliation owned by `spx release publish`
- no-module-substitution: NEVER: `vi.mock()`, `jest.mock()`, module replacement, or filesystem replacement substitutes for the injected package and repository-host publisher boundaries
