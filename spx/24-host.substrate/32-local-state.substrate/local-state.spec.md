---
id: 01a2bf55-007c-758e-a3d4-883e8e7ac75a
---

# Local State

SUPPLIES product-root resolution and composable local execution-state addressing — where a command runs and where its execution state lives — through one module over injected repository and filesystem boundaries, under [spx/24-host.substrate/32-local-state.substrate/11-state.pdr.md](spx/24-host.substrate/32-local-state.substrate/11-state.pdr.md), [spx/17-state.adr.md](spx/17-state.adr.md), and [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md)
SO THAT the release, product-tree, change-draft, compact, testing, verification, and worktree consumers
CAN resolve shared, per-worktree, and tracked product roots, designate the repository main checkout, address branch, change, draft, worktree, and session scopes, and append and read run records without re-deriving git topology or local-state layout

## Assertions

### Audit: state boundary

- consumers-use-state-api: ALWAYS: a consumer obtains every product root, `.spx/` scope, and run record through this module's injected-dependency API rather than reading git plumbing or composing `.spx/` paths itself per [spx/17-state.adr.md](spx/17-state.adr.md); any consumer that re-derives git roots or `.spx/` paths fails.
- no-consumer-domain-imports: NEVER: this module imports a consumer domain (release, spec, change, session, compact, testing, verification) — dependency flows from consumer to state, never the reverse per [spx/17-state.adr.md](spx/17-state.adr.md); any reverse import fails.

### Audit: scope and storage format

- minimal-validity-scope: ALWAYS: a local-state scope includes only the facts required for state validity, and a changeset artifact adds no worktree scope unless dirty checkout state participates; over-scoping a shared artifact to a worktree fails.
- nested-isolation-scope: ALWAYS: narrower isolation composes inside the broader validity scope; nesting a broader scope inside a narrower one fails.
- shared-changes-scope: ALWAYS: repository-shared change state lives under `.spx/changes/` rather than branch-scoped or worktree-scoped state; storing change state under branch or worktree fails.
- shared-drafts-scope: ALWAYS: repository-shared drafts of every kind live under `.spx/drafts/<kind>/` rather than branch-scoped or worktree-scoped state; storing drafts under branch or worktree fails.
- jsonl-for-machine-records: ALWAYS: machine-owned store records use line-delimited JSON unless the artifact is a single structured document requiring whole-document replacement; a non-JSONL appendable machine history fails.
- markdown-for-user-artifacts: ALWAYS: session files and other user-edited artifacts use Markdown, including `.spx/sessions/{todo,doing,archive}/{timestamp-token}.md`; storing user-edited session files in a non-Markdown format fails.
- no-session-outer-boundary: NEVER: session identity is the outer validity boundary for state whose meaning depends on a branch or worktree; putting session outside branch or worktree fails.
- no-branch-worktree-inversion: NEVER: changeset-scoped state is stored as worktree-scoped state or dirty-checkout state as branch-scoped state; inverting either fails.
