# Local State Store

GOVERNS where local execution state is stored across composable `.spx/` scopes — shared branch, change, and draft scopes, checkout-private worktree scopes, and narrower session scopes nested inside their validity boundary — and which file formats hold machine-owned histories versus user-edited session files
SO THAT every command running across main and non-main worktrees and concurrent agent sessions
CAN RELY ON shared observations visible across worktrees where validity matches, isolated checkout-local state where dirty files participate, and appendable line-delimited JSON histories that tolerate partial writes

## Verification

### Test.Mapping: worktree-scope-sharing

Each `.spx/` scope maps to whether main and non-main worktrees share observations or keep them checkout-private.

| Case     | `.spx/` scope                | Visibility across worktrees |
| -------- | ---------------------------- | --------------------------- |
| branch   | `.spx/branch/{branch-slug}/` | shared across worktrees     |
| changes  | `.spx/changes/`              | shared across worktrees     |
| worktree | `.spx/worktree/`             | private to each checkout    |

### Test.Property: state paths

- single-artifact-run-file: ALWAYS: a single-artifact run is represented as `runs/run-{run-token}.jsonl` rather than a directory of sibling artifacts.
- session-compact-isolation: ALWAYS: compact records for distinct agent-session tokens in one worktree use separate `.spx/worktree/{session-token}/compact/stash.jsonl` paths.

### Audit: scope and storage format

- minimal-validity-scope: ALWAYS: include only the scope facts required for state validity; a changeset artifact does not add a worktree scope unless dirty checkout state participates.
- nested-isolation-scope: ALWAYS: compose narrower isolation inside the broader validity scope, such as session state inside branch or worktree scope.
- shared-changes-scope: ALWAYS: store repository-shared change state under `.spx/changes/` rather than branch-scoped or worktree-scoped state.
- shared-drafts-scope: ALWAYS: store repository-shared drafts of every kind under `.spx/drafts/<kind>/` rather than branch-scoped or worktree-scoped state.
- jsonl-for-machine-records: ALWAYS: use line-delimited JSON for machine-owned store records unless the artifact is a single structured document requiring whole-document replacement.
- markdown-for-user-artifacts: ALWAYS: use Markdown for session files and other artifacts meant for direct user reading or editing, including `.spx/sessions/{todo,doing,archive}/{timestamp-token}.md`.
- no-session-outer-boundary: NEVER: make session identity the outer validity boundary for state whose meaning depends on a branch or worktree.
- no-branch-worktree-inversion: NEVER: store changeset-scoped state as worktree-scoped state or dirty-checkout state as branch-scoped state.
