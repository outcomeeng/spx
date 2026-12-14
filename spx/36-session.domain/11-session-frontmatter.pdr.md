# Session Frontmatter

GOVERNS the YAML frontmatter schema, handoff input framing, git-base reachability gate, and unconditional archive contract of every SPX session file
SO THAT `spx session` commands and agents resuming handoffs from any worktree
CAN RELY ON structured forward-looking handoff metadata (`goal`, `next_step`, `priority`, `git_ref`, `specs`, `files`, optional `created_at` and `agent_session_id`), a git-reachable base verified before write, and unconditional read tolerance and archival

## Test.Compliance: handoff payload and injection paths

- required-goal-and-next-step: ALWAYS: `spx session handoff` rejects piped content lacking a non-empty `goal` and a non-empty `next_step`.
- reject-empty-stdin-body: NEVER: `spx session handoff` substitutes a default body for empty piped content — empty handoffs are rejected with `SessionInvalidContentError`.
- reject-legacy-yaml-stdin: NEVER: `spx session handoff` parses caller-supplied stdin as session-file frontmatter — input opening with the frontmatter delimiter is rejected with `SessionLegacyFrontmatterInputError`.
- header-separator-and-verbatim-body: ALWAYS: `spx session handoff` accepts caller-supplied structured fields before the body, consumes at most one immediately following line separator, and treats the remaining bytes as the body verbatim.
- reject-directory-injection-entries: ALWAYS: `spx session handoff` rejects a non-empty `specs` or `files` entry that resolves to an existing directory with `SessionInjectionDirectoryError` naming the entry, while accepting paths that do not exist on disk and recording empty entries verbatim.
- closed-frontmatter-field-set: NEVER: `spx session handoff` writes a metadata key outside the declared schema (`created_at`, `agent_session_id`, `priority`, `git_ref`, `goal`, `next_step`, `specs`, `files`) or embeds session lineage (`previous_session_id`, `previous_result`).
- prefill-created-at-iso: ALWAYS: `spx session handoff` prefills `created_at` as an ISO-8601 timestamp with timezone offset per [spx/36-session.domain/21-timestamp-format.adr.md](21-timestamp-format.adr.md).
- prefill-agent-session-id-from-drivers: ALWAYS: `spx session handoff` prefills `agent_session_id` from the highest-precedence non-empty session-identity environment variable declared by registered coding-agent harness drivers per [spx/33-harness-environment.substrate/15-agent-harness.pdr.md](spx/33-harness-environment.substrate/15-agent-harness.pdr.md), and omits `agent_session_id` without inventing a placeholder when none is set.
- default-and-validate-priority: ALWAYS: `spx session handoff` defaults `priority` to `medium` when omitted and validates it as one of the `SESSION_PRIORITY` values (`high`, `medium`, `low`).

## Test.Compliance: git base reachability and work branch

- main-checkout-derived-base: ALWAYS: `spx session handoff` in the main checkout records the checked-out branch name (or HEAD commit SHA when detached) as `git_ref`, unless the caller supplies a work-branch ref verified to exist on `origin`.
- non-main-clean-detached-gate: ALWAYS: `spx session handoff` in a non-main checkout refuses with a prerequisite checklist unless the working tree is clean and HEAD is detached at the tip of `origin/<default>`, recording that commit SHA on success unless a verified `origin` work-branch ref is supplied.
- actual-default-branch-resolved: ALWAYS: `spx session handoff` enforces the non-main-checkout base against the repository's actual default-branch tip, whatever the default branch is named.
- verified-origin-work-branch: ALWAYS: when the caller supplies a work-branch ref in the stdin JSON header, `spx session handoff` confirms the branch exists on `origin` as an exact remote-tracking ref and records it as `git_ref`, overriding the derived base.
- reject-revision-expressions: NEVER: `spx session handoff` accepts a caller `git_ref` that resolves only as a revision expression (such as `main~1`, `main^{commit}`, or a bare SHA) — such a ref is refused with `SessionWorkBranchNotOnOriginError`.
- reject-symbolic-head-ref: NEVER: `spx session handoff` accepts a caller `git_ref` of `HEAD` — `refs/remotes/origin/HEAD` is refused with `SessionWorkBranchNotOnOriginError`.
- reject-missing-origin-branch: NEVER: `spx session handoff` records a caller-supplied work-branch ref absent from `origin` — it refuses with `SessionWorkBranchNotOnOriginError`.
- empty-git-ref-treated-as-absent: ALWAYS: an absent or empty-string `git_ref` is treated as no ref supplied — `spx session handoff` records the gate-derived base and runs no origin probe.
- explicit-ref-respects-worktree-gate: NEVER: a caller-supplied work-branch ref bypasses the git-context gate — a linked worktree that is not clean and detached at `origin/<default>` is refused regardless of the ref.

## Test.Compliance: handoff refusal checklist and diagnostics

- silent-base-on-success: ALWAYS: `spx session handoff` prints no base diagnostic on a permitted handoff — success emits only the session's `<HANDOFF_ID>` and `<SESSION_FILE>` tags.
- numbered-checklist-on-refusal: ALWAYS: on a non-main-checkout refusal, the diagnostic renders every base prerequisite on its own numbered line marked `[PASS]` or `[FAIL]`, shown only when at least one prerequisite is unmet.
- resolved-git-values-in-checklist: ALWAYS: the handoff refusal checklist carries resolved git values (resolved default branch, `origin/<default>` tip SHA, observed HEAD SHA, current worktree path, main-checkout path), stating unresolvable values as unresolved rather than fabricating a placeholder or rendering literal `origin/<default>`.
- unset-origin-head-unresolved: ALWAYS: when `origin/HEAD` is unset so `origin/<default>` resolves to no commit, the checklist marks the detached-at-tip prerequisite unmet and states the default branch and tip as unresolved.
- dirty-tree-headline-and-remedy: ALWAYS: when the working tree is dirty, the first diagnostic line states that the checkout is dirty and cannot hand off, and the clean-working-tree line is `[FAIL]` directing committing changes before handoff and stopping while dirty.
- never-offer-main-for-dirty-tree: NEVER: a dirty-checkout refusal offers running handoff from the main checkout as an alternative to committing, nor tells the user to hide uncommitted work outside the shared session queue.
- unmet-prerequisite-remedies: ALWAYS: off-tip refusal remedies direct detaching HEAD to the `origin/<default>` tip or running handoff from the main checkout, and unresolved-base remedies direct running handoff from the main checkout.

## Test.Compliance: read tolerance and archival

- unconditional-archive-rename: ALWAYS: `spx session archive` moves any resolvable session from `todo/` or `doing/` to `archive/` by rename without validating or rejecting on missing or empty frontmatter fields.
- tolerate-missing-structured-fields: ALWAYS: `spx session list`, `show`, `pickup`, and `release` render missing structured fields as empty strings without rejecting the session.

## Test.Property: metadata string fidelity

- unicode-metadata-round-trip: `spx session handoff` preserves every string-typed metadata field verbatim, including punctuation, quotes, whitespace, and newlines, across arbitrary unicode codepoints.

## Audit: frontmatter governance

- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or harness-specific environment variable; concrete driver session-identity environment variables belong to child substrates under `spx/33-harness-environment.substrate/`.
