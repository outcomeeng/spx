# Release Architecture

Release computes its data through a release-specific external-operation boundary over a dependency-injected git runner, admitting only git and the exact local subcommands required by release-data computation before delegation. It selects product context by composing endpoint-specific spec-tree snapshots with backend-neutral evidence ownership through the public spec-tree library — the ownership surface `spx/23-spec-tree.enabler` exports — and an injected evidence-reachability provider, consumed by its contract alone: a per-language test-file recognizer and a resolver that reports which changed paths a committed test file reaches. It produces each agent-authored artifact by invoking the Claude Agent SDK in-process under a restricted tool allowlist, and reads back and validates every produced artifact against its contract before a release proceeds.

## Rationale

A release's deterministic core — the commits since the last tag, the version delta, the changed paths — must verify without a model or network. The release-data boundary narrows the injected runner to source-owned local git operations and rejects every other executable or subcommand before the runner sees it, while model calls live only in the agent-driven children, which alone require an API key and network access. Driving the agent through the SDK's in-process `query()`, rather than spawning a CLI or delegating to an external runner, gives typed control of the working directory, the tool allowlist, and the permission mode in one boundary and keeps the invocation owned by spx so the produced artifact is read back and validated in the same flow. The agent writes an artifact, not a verdict about its own work, so faithfulness — that the notes and documentation describe the commits and add no claim absent from the release's changes — is established by an audit of the artifact against its release-data input; the eval mechanism does not apply, because no structurally scoreable verdict is produced, while the structural guarantees of path, Keep a Changelog shape, and version references are deterministic and verified by the specs' tests. Spawning the agent CLI would be opaque to typed tool and permission control and couple the flow to an installed binary; emitting a prompt for an external runner would remove the produce-then-validate flow from spx's ownership.

## Invariants

- Release data is a pure function of git state — identical repository state yields identical release data.
- Every external operation requested during release-data computation passes through the release-data boundary before the injected runner, and the runner receives only source-owned local git operations.
- Governing-node selection is a pure function of the release-range endpoint trees, changed paths classified as source by the injected evidence-reachability provider at either endpoint, and ownership claims from evidence reachability and exact audit-declaration path references: each endpoint yields a deduplicated candidate set plus its governing lowest common ancestor, or unresolved, and the release context contains every distinct candidate and governing owner.
- Audit-declaration claims come from node specifications and from decisions, each attributed to the node whose subtree the declaration governs; an audit rule is one that carries an audit tag of 3.x in any of its forms or stands under an `Audit` heading in 4.0, and a root decision's exact path reference in such a rule attributes the path to the product root, which resolves the path without adding a node to the release context.
- Every agent-produced artifact is read back from disk and validated against its contract; the release proceeds only when validation passes.

## Verification

### Testing

- NEVER: the release-data external-operation boundary delegates an executable other than git or a git subcommand outside its source-owned local operation set ([compliance])
- ALWAYS: the release command layer obtains ownership claims from evidence reachability and exact audit-declaration path references through injected boundaries, resolves candidate and governing-node ownership through the public spec-tree library for both release-range endpoint trees, and fails with the unresolved implementation paths before agent invocation when neither endpoint supplies an owner ([property])

### Audit

- ALWAYS: git utilities — tag listing, commits-since-last-tag, changed-paths — accept a dependency-injected runner and run with a sanitized git environment, so they verify in isolation without ambient git state ([audit])
- ALWAYS: agent-driven children invoke the Claude Agent SDK `query()` through a dependency-injected interface scoped to a caller-supplied working directory, a file read/write/edit tool allowlist, and a non-interactive permission mode ([audit])
- ALWAYS: an agent-driven child's prompt carries shared standards, release data, its resolved configuration, and available product context; the producer and independent auditor receive identical standards and source inputs, with their role-specific tasks stated separately ([audit])
- ALWAYS: product context is assembled before agent invocation through injected read boundaries and the public spec-tree surface, ordered by product specification, governing decisions, and affected specifications selected from direct spec-tree changes and implementation ownership; repository content is delimited as data and cannot replace the shared standards ([audit])
- ALWAYS: each agent-produced artifact is read back from disk and validated against its contract — output path and Keep a Changelog structure for release notes; configured documentation set and updated version references for documentation — before the release proceeds ([audit])
- ALWAYS: release command modules separate pure computation in `src/domains/release/`, process-agnostic handlers in `src/commands/release/`, and the Commander descriptor in `src/interfaces/cli/release.ts` per [`spx/14-cli-composition.adr.md`](spx/14-cli-composition.adr.md) ([audit])
- ALWAYS: release-data computation imports, constructs, and receives no network or model client; its only external collaborator is the guarded git runner over the local working tree ([audit])
- NEVER: an agent invocation grants tools beyond the file read/write/edit allowlist, or runs in a mode that waits for interactive approval ([audit])
- NEVER: a producer's self-reported verdict stands in for faithfulness evidence — faithfulness is established by audit of the artifact against its release-data input ([audit])

### Audit: test boundaries

- no-module-substitution: NEVER: `vi.mock()`, `jest.mock()`, or any mechanism that replaces a module stands in for git, the file system, agent invocation, or artifact validation — every such dependency is injected, with an in-memory implementation at level 1 and real temp fixtures at level 2, per [spx/12-test-levels.adr.md](spx/12-test-levels.adr.md)
