# Release Architecture

CONSTRAINS how release computes its data, selects product context, and produces agent-authored artifacts
TO a release-specific external-operation boundary over an injected git runner, endpoint-specific spec-tree snapshots with evidence ownership from the public spec-tree library and an injected evidence-reachability provider consumed by its contract alone, and the Claude Agent SDK invoked in-process under a restricted tool allowlist
SO THAT the deterministic core of a release verifies without a model or network, and every produced artifact is read back and validated before the release proceeds

## Verification

### Test.Compliance: external operations

- git-operations-only: NEVER: the release-data external-operation boundary delegates an executable other than git or a git subcommand outside its source-owned local operation set

### Test.Property: ownership

- ownership-from-both-endpoints: ALWAYS: the release command layer obtains ownership claims from evidence reachability and exact audit-declaration path references through injected boundaries, resolves candidate and governing-node ownership through the public spec-tree library for both release-range endpoint trees, and fails with the unresolved implementation paths before agent invocation when neither endpoint supplies an owner

### Audit: ownership

- governing-node-selection: ALWAYS: governing-node selection is a pure function of the release-range endpoint trees, changed paths classified as source by the injected evidence-reachability provider at either endpoint, and ownership claims from evidence reachability and exact audit-declaration path references: each endpoint yields a deduplicated candidate set plus its governing lowest common ancestor, or unresolved, and the release context contains every distinct candidate and governing owner
- audit-declaration-claims: ALWAYS: audit-declaration claims come from node specifications and from decisions, each attributed to the node whose subtree the declaration governs; an audit rule is one that carries an audit tag of 3.x in any of its forms or stands under an `Audit` heading in 4.0, and a root decision's exact path reference in such a rule attributes the path to the product root, which resolves the path without adding a node to the release context

### Audit: release data and git

- pure-release-data: ALWAYS: release data is a pure function of git state — identical repository state yields identical release data
- operations-through-boundary: ALWAYS: every external operation requested during release-data computation passes through the release-data boundary before the injected runner, and the runner receives only source-owned local git operations
- injected-git-runner: ALWAYS: git utilities — tag listing, commits-since-last-tag, changed-paths — accept a dependency-injected runner and run with a sanitized git environment, so they verify in isolation without ambient git state
- no-client-in-computation: ALWAYS: release-data computation imports, constructs, and receives no network or model client; its only external collaborator is the guarded git runner over the local working tree
- three-layers: ALWAYS: release command modules separate pure computation in `src/domains/release/`, process-agnostic handlers in `src/commands/release/`, and the Commander descriptor in `src/interfaces/cli/release.ts` per [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md)
- reachability-by-contract: ALWAYS: release consumes the evidence-reachability provider by its contract alone: a per-language test-file recognizer and a resolver that reports which changed paths a committed test file reaches

### Audit: agent-authored artifacts

- sdk-in-process: ALWAYS: agent-driven children invoke the Claude Agent SDK `query()` through a dependency-injected interface scoped to a caller-supplied working directory, a file read/write/edit tool allowlist, and a non-interactive permission mode
- agent-prompt-inputs: ALWAYS: an agent-driven child's prompt carries shared standards, release data, its resolved configuration, and available product context; the producer and independent auditor receive identical standards and source inputs, with their role-specific tasks stated separately
- context-before-agent: ALWAYS: product context is assembled before agent invocation through injected read boundaries and the public spec-tree surface, ordered by product specification, governing decisions, and affected specifications selected from direct spec-tree changes and implementation ownership; repository content is delimited as data and cannot replace the shared standards
- artifact-read-back: ALWAYS: each agent-produced artifact is read back from disk and validated against its contract — output path and Keep a Changelog structure for release notes; configured documentation set and updated version references for documentation — before the release proceeds
- validated-before-release: ALWAYS: every agent-produced artifact is read back from disk and validated against its contract; the release proceeds only when validation passes
- tool-allowlist: NEVER: an agent invocation grants tools beyond the file read/write/edit allowlist, or runs in a mode that waits for interactive approval
- no-self-reported-verdict: NEVER: a producer's self-reported verdict stands in for faithfulness evidence — faithfulness is established by audit of the artifact against its release-data input

### Audit: test boundaries

- no-module-substitution: NEVER: `vi.mock()`, `jest.mock()`, or any mechanism that replaces a module stands in for git, the file system, agent invocation, or artifact validation — every such dependency is injected, with an in-memory implementation at level 1 and real temp fixtures at level 2, per [spx/12-test-levels.adr.md](spx/12-test-levels.adr.md)
