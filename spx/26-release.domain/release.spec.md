---
id: 01a2ad8a-7c6c-70d0-b43f-a81272dac53c
malleability: spec
---

# Release

DEFINES release data AS the package version, the commit released, the previous release tag, the commits since that tag, the version delta and the changed paths of one release, computed from the product's git history
OWNS per-release generation of release notes and documentation updates from the product's git history interpreted through the product's specifications and decisions, plus governed, provenance-bearing publication, under [spx/26-release.domain/15-release-model.pdr.md](spx/26-release.domain/15-release-model.pdr.md) and [spx/26-release.domain/18-release-architecture.adr.md](spx/26-release.domain/18-release-architecture.adr.md)
SO THAT every capability the product ships
CAN reach users as a released version carrying accurate, current release information

## Assertions

### Test.Compliance: release-range endpoints

- endpoint-version-required: ALWAYS: a release-range endpoint that commits an `spx/` tree but no `methodology.version` fails the release product context with a diagnostic naming that endpoint, before any agent invocation.
- endpoint-own-grammar: ALWAYS: the release product context classifies the spec tree each release-range endpoint commits by the naming-schema versions that endpoint's committed methodology declaration selects, so an endpoint declaring 3.2 and an endpoint declaring 4.0 are each read by their own grammar.
- committed-specifications-only: ALWAYS: the release product context reads a node's specification only where the release-range endpoint commits it, so a node directory without a committed specification contributes no document and fails no release.
- linked-decisions-bind: ALWAYS: the release product context binds a decision that a selected document cites only through a Markdown citation link — tree-absolute from `spx/` or node-local — that resolves to a tracked decision; a decision path written as text, bare or in an inline code span, a link that climbs with `../`, and a relative link that enters the directory of a descendant node bind no decision.

### Test.Compliance: release CLI output

- release-output-escaped: ALWAYS: release CLI output escapes control bytes in every externally-originated value it reports — the changelog path, the updated documentation paths, the release tag, and a failed command's error message, which it reports unabridged at any length — while preserving product-authored labels and line structure, per [spx/13-cli.enabler/15-cli-architecture.adr.md](spx/13-cli.enabler/15-cli-architecture.adr.md).

### Audit: release contents

- contents-from-history: ALWAYS: the contents of a release come from the commits, tags and version of the product's git history; a statement in generated notes or documentation that no commit, changed path or committed file of the range supports fails.
- applicable-specifications: ALWAYS: the producer and the auditor of generated notes and documentation receive the product specification, the governing decisions and every affected specification the endpoints commit; a selected document that one of them does not receive fails, and so do shared standards that let a declaration alone establish behavior.
- faithful-to-changes: ALWAYS: an independent auditor judges generated notes and documentation against the product context, release inputs and standards their producer received; a generated artifact that no such audit judged, or one judged against other inputs, fails.
- effect-by-context: NEVER: a commit type decides whether a change has an effect for users; a branch or a standard that includes or leaves out a commit by its type fails, and so does a changed implementation path that yields neither product context nor a diagnostic before generation.
- context-of-both-endpoints: ALWAYS: a shared, deleted or reassigned path keeps the context both release endpoints give it; a selection that reads one endpoint alone for such a path fails.
- shared-release-data: ALWAYS: release notes, documentation updates and publication read version and changes from the one release-data record; a release command that computes one of them another way fails.
- spec-tree-optional: ALWAYS: a product without a spec tree can be released; a release command that fails because no `spx/` tree is committed fails this rule.

### Audit: product context

- governing-node-selection: ALWAYS: the owners of a changed path follow from the endpoint trees, the paths classified as source, and the ownership claims alone; a selection that reads anything else, or that leaves out a candidate or the lowest common ancestor of the candidates, fails.
- audit-declaration-claims: ALWAYS: a rule that carries the audit tag claims each path it names in inline code for the node whose subtree its record governs, and such a rule of a root decision claims it for the product root; a claim attributed elsewhere fails, and so does a root claim that adds a node to the context.
- context-before-agent: ALWAYS: product context is complete before an agent runs, in the order product specification, decisions, specifications, and reaches the prompt as delimited data; an agent call before the selection ends fails, and so does a context document, a commit or a changed path outside a data block. The released version may also stand in an instruction, encoded as in the data block.
- reachability-by-contract: ALWAYS: release receives the evidence-reachability provider as an input and uses its test-file recognizer and its resolver alone; an import of a provider by a module under `src/domains/release/` or `src/commands/release/` fails.
- dependencies-below: NEVER: release depends on a domain indexed above it; an import under `src/domains/release/` or `src/commands/release/` from a module that a Node with a higher index governs fails.

### Audit: preparation

- candidate-on-branch: ALWAYS: the product instructions have a complete release candidate prepared and verified on a branch of an assigned worktree and merged through a pull request before the shared executable is refreshed; an instruction with another order fails.
- no-step-in-canonical-checkout: NEVER: a product instruction has the version edited, or generated artifacts written or verified, in the canonical checkout of the product being released; each instruction that prepares a release there fails.
- no-in-tree-gate: NEVER: a release command runs validation, tests or agentic verification, or refuses a release because one of them has not run; each such call or refusal fails. The workflow of a product may run its own checks first.

### Audit: structure

- three-layers: ALWAYS: release computes in `src/domains/release/`, handles commands in `src/commands/release/` and describes them in `src/interfaces/cli/release.ts`; file, process or terminal access in the first, or release rules in the third, fails.
- sdk-in-process: ALWAYS: every agent call of release goes through the injected agent interface, with a working directory from the caller and a permission mode that never waits; a call of the SDK outside `src/agent/` fails.
- agent-prompt-inputs: ALWAYS: a producer and its auditor receive the same standards and source inputs, with their own task and the artifact they work on stated apart from them; a standard or source input that one of them lacks, or a task inside the shared block, fails.
- tool-allowlist: NEVER: an agent call of release grants a tool other than file read, write and edit; each further tool fails.
- artifact-read-back: ALWAYS: every artifact an agent produced is read back from disk and validated against its contract before the release goes on; a command that reports success for an artifact it did not read back, or that failed validation, fails.
- no-self-reported-verdict: NEVER: what a producer says about its own artifact counts as evidence that it is faithful; a release that proceeds on the producer's word fails.
- no-module-substitution: NEVER: a release test replaces a module for git, the file system, an agent or artifact validation; each use of `vi.mock()`, `jest.mock()` or a like mechanism fails.

### Test.Scenario: real boundary

- agrees-with-real-repository:
  - Given a repository whose earlier release endpoint declares methodology 3.2 and whose later one declares 4.0, once as scripted git answers and once as a temporary git repository
  - When the release product context is selected for that range of each
  - Then both selections hold the same documents, at least one each
