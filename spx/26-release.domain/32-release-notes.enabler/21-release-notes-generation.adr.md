# Release Notes Generation

CONSTRAINS how release notes are generated, validated, and written to the changelog
TO a composition in `src/domains/release/` that is a pure function of its inputs and injected dependencies, with the agent runner behind an interface in `src/agent/` and promotion through `spx/21-infrastructure.enabler/11-atomic-file-write.enabler`, under [spx/26-release.domain/18-release-architecture.adr.md](spx/26-release.domain/18-release-architecture.adr.md) and [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md)
SO THAT the model call stays behind one boundary, and only notes that hold their structure and are faithful to the release reach the changelog

## Verification

### Audit: composition

- injected-agent-runner: ALWAYS: the agent runner is injected through an interface in `src/agent/`, whose production implementation wraps the Claude Agent SDK `query()`
- pure-notes-composition: ALWAYS: release-notes composition — prompt assembly, path resolution, canonical path validation, Keep a Changelog validation, faithfulness-audit orchestration, staged artifact creation, and validated promotion orchestration — is a pure function in `src/domains/release/` taking the release data, the supplied product context, the resolved configuration, the injected agent runner, the injected path canonicalizer, the injected symlink detector, the injected file detector, the injected artifact reader, the injected artifact stager, the injected faithfulness auditor, and the injected artifact promoter as inputs, performing no direct filesystem or process access
- same-inputs-for-both-agents: ALWAYS: the producer and the auditor take the shared standards block from `src/domains/release/release-notes-standards.ts`, and their inputs differ only in the task and the artifact input
- context-read-boundary: ALWAYS: product context is supplied through a command-layer read boundary using public spec-tree context selection and ownership resolution over both release-range endpoint trees
- shared-standards-block: ALWAYS: the same shared standards block instructs both agents to interpret every change in product context before judging its observable effect, with no categorical exclusions based on commit type or implementation terminology
- intent-and-delivery: ALWAYS: the shared standards direct both agents to read intent from the product specification, decisions, and specifications in truth-hierarchy order and delivered behavior from evidence and implementation, so a specification alone never establishes that behavior is implemented

### Audit: changelog path and promotion

- staged-path-seeded: ALWAYS: release-notes composition directs the agent to a checked canonical staged artifact path seeded from existing changelog content
- contained-changelog-path: ALWAYS: the resolved changelog path is lexically and canonically contained within the product working tree; a configured changelog path that escapes the working tree, resolves to the working-tree root, points at a final symlink, resolves to an existing directory, or traverses through an existing file ancestor is rejected before the agent runner is invoked
- containment-check-times: ALWAYS: the canonical containment check runs before the agent runner writes to the staged path, before staged read-back, after staged read-back, and before promotion is accepted
- no-follow-reader: ALWAYS: the artifact reader opens every checked path without following a final symlink
- atomic-promotion: ALWAYS: the promotion boundary revalidates the checked final target binding, then routes through `spx/21-infrastructure.enabler/11-atomic-file-write.enabler` so a fully written temporary sibling atomically replaces the changelog; write failures preserve the prior changelog, and final-path symlink swaps or ancestor-directory swaps cannot produce accepted release notes
- validated-notes-proceed: ALWAYS: only staged notes that read back through the artifact reader, conform to the Keep a Changelog structure, and pass the faithfulness auditor against the release data are promoted, and the release proceeds only when the promoted path reads back with the same bytes

### Audit: evidence

- artifact-validation-tests: ALWAYS: every test injects the agent runner, and artifact validation runs against in-memory artifacts at level 1 and against real temp fixtures in the Node's one level-2 test, per [spx/12-test-levels.adr.md](spx/12-test-levels.adr.md)
