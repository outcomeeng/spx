---
id: 01a273bc-6fbd-7d5c-ba11-6cfd06d1d9b9
---

# Session Store

SUPPLIES directory-backed CRUD primitives (`list`, `show`, `create`, `delete`, `handoff`) for session files
SO THAT session-claim, session-retention, and session-cli consumers
CAN enumerate, read, write, and remove sessions without reimplementing filesystem access or directory traversal

## Test.Scenario: handoff input validation

- [valid-handoff-creates-todo](tests/session-store.scenario.l1.test.ts):
  - Given an empty sessions directory and a JSON header with non-empty `goal` and `next_step` piped at the start of stdin followed by a body
  - When handoff is invoked
  - Then a session file appears in `todo/` with a timestamp ID, the on-disk filename matches the emitted `<HANDOFF_ID>` tag, and `priority`, `git_ref`, `goal`, `next_step` keys are present in its frontmatter
- [empty-stdin-rejected](tests/session-store.scenario.l1.test.ts):
  - Given empty or whitespace-only stdin to handoff
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionInvalidContentError` per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [empty-goal-rejected](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header with empty `goal` piped to handoff
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionInvalidGoalError` per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [empty-next-step-rejected](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header with empty `next_step` piped to handoff
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionInvalidNextStepError` per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [legacy-yaml-stdin-rejected](tests/session-store.scenario.l1.test.ts):
  - Given stdin opening with the YAML-frontmatter delimiter `---`
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionLegacyFrontmatterInputError` per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [invalid-json-header-rejected](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header whose bytes after the opening brace do not form a valid JSON object
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionInvalidJsonHeaderError` per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [crlf-body-separator-trimmed](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header followed by a `CRLF` separator and a body
  - When handoff is invoked
  - Then the body written to the session file begins after the separator with no leading carriage return per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [specs-directory-rejected](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header whose `specs` lists a path resolving to an existing directory under the handoff working directory
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionInjectionDirectoryError` naming that entry per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [files-directory-rejected](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header whose `files` lists a path resolving to an existing directory under the handoff working directory
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionInjectionDirectoryError` naming that entry per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [git-gate-precedes-directory-check](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header whose `specs` lists an existing directory while the git-context gate rejects the running worktree
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionHandoffBaseError` per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)

## Test.Scenario: handoff header round-trip and non-existent paths

- [goal-hash-round-trip](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header with `goal` containing `#`
  - When handoff is invoked
  - Then the written session file's parsed `goal` equals the caller-supplied string in full
- [next-step-hash-round-trip](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header with `next_step` containing `#`
  - When handoff is invoked
  - Then the written session file's parsed `next_step` equals the caller-supplied string in full
- [next-step-colon-round-trip](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header with `next_step` containing an embedded colon
  - When handoff is invoked
  - Then the written session file's parsed `next_step` equals the caller-supplied string in full
- [specs-yaml-chars-round-trip](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header with `specs` containing YAML-significant characters `>`, `|`, and `{`
  - When handoff is invoked
  - Then the written session file's parsed `specs` equals the caller-supplied array in full
- [files-yaml-chars-round-trip](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header with `files` containing YAML-significant characters `>`, `|`, and `{`
  - When handoff is invoked
  - Then the written session file's parsed `files` equals the caller-supplied array in full
- [specs-empty-entry-round-trip](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header with `specs` containing a single empty-string entry
  - When handoff is invoked
  - Then the written session file's parsed `specs` equals the caller-supplied single-element array in full
- [files-empty-entry-round-trip](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header with `files` containing a single empty-string entry
  - When handoff is invoked
  - Then the written session file's parsed `files` equals the caller-supplied single-element array in full
- [specs-nonexistent-path-accepted](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header whose `specs` lists a path that does not exist on disk
  - When handoff is invoked
  - Then the session is written and the entry is recorded unchanged per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [files-nonexistent-path-accepted](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header whose `files` lists a path that does not exist on disk
  - When handoff is invoked
  - Then the session is written and the entry is recorded unchanged per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)

## Test.Scenario: handoff git base and work branch

- [main-branch-base-recorded](tests/session-store.scenario.l1.test.ts):
  - Given handoff is invoked in the main checkout on a branch
  - When the session file is created
  - Then `git_ref` is the branch reported by `git rev-parse --abbrev-ref HEAD` per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [main-detached-head-recorded](tests/session-store.scenario.l1.test.ts):
  - Given handoff is invoked in the main checkout with a detached HEAD
  - When the session file is created
  - Then `git_ref` is the HEAD commit SHA per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [worktree-clean-detached-tip-accepted](tests/session-store.scenario.l1.test.ts):
  - Given handoff is invoked in a non-main checkout with a clean working tree detached at the tip of `origin/<default>`
  - When the session file is created
  - Then `git_ref` is that base commit SHA per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [worktree-dirty-rejected](tests/session-store.scenario.l1.test.ts):
  - Given handoff is invoked in a non-main checkout whose working tree is dirty while HEAD is detached at the tip of `origin/<default>`
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionHandoffBaseError` whose dirty-checkout remedy directs committing before handoff and stopping while dirty per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [worktree-off-tip-rejected](tests/session-store.scenario.l1.test.ts):
  - Given handoff is invoked in a non-main checkout whose working tree is clean while HEAD is not detached at the tip of `origin/<default>`
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionHandoffBaseError` directing detaching to `origin/<default>` with a clean tree or handing off from the main checkout per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [explicit-origin-work-branch-recorded](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header carrying a `git_ref` work-branch ref that exists on `origin` and a permitted base
  - When handoff is invoked
  - Then the written session file's `git_ref` equals that work-branch ref rather than the gate-derived base per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [empty-git-ref-uses-derived-base](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header carrying an empty-string `git_ref` and a permitted base
  - When handoff is invoked
  - Then the written session file's `git_ref` is the gate-derived base and no origin probe runs per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [missing-origin-branch-rejected](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header carrying a `git_ref` work-branch ref absent from `origin`
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionWorkBranchNotOnOriginError` per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [revision-expression-and-head-rejected](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header carrying a `git_ref` revision expression (such as `<branch>~1`) or `HEAD`
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionWorkBranchNotOnOriginError` because only an exact remote-tracking branch is accepted per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)
- [explicit-ref-never-bypasses-git-gate](tests/session-store.scenario.l1.test.ts):
  - Given a JSON header carrying a valid `origin` work-branch ref while the non-main checkout is dirty or not detached at the `origin/<default>` tip
  - When handoff is invoked
  - Then no file is written and the command rejects with `SessionHandoffBaseError` per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)

## Test.Scenario: handoff agent identity and session inspection

- [primary-driver-session-id-prefilled](tests/session-store.scenario.l1.test.ts):
  - Given the highest-precedence registered coding-agent session-identity environment variable is set per [spx/33-harness-environment.substrate/15-agent-harness.pdr.md](spx/33-harness-environment.substrate/15-agent-harness.pdr.md)
  - When handoff creates the session file
  - Then `agent_session_id` is written to YAML front matter with that value
- [fallback-driver-session-id-prefilled](tests/session-store.scenario.l1.test.ts):
  - Given higher-precedence session-identity variables are absent and a lower-precedence registered coding-agent session-identity variable is set per [spx/33-harness-environment.substrate/15-agent-harness.pdr.md](spx/33-harness-environment.substrate/15-agent-harness.pdr.md)
  - When handoff creates the session file
  - Then `agent_session_id` is written to YAML front matter with that fallback value
- [absent-driver-session-id-omitted](tests/session-store.scenario.l1.test.ts):
  - Given no registered coding-agent session-identity environment variable is set
  - When handoff creates the session file
  - Then `agent_session_id` does not appear in YAML front matter
- [show-prints-metadata-and-body](tests/session-store.scenario.l1.test.ts):
  - Given a session exists on disk
  - When show is invoked through `showCommand`
  - Then `priority`, `git_ref`, `goal`, `next_step`, and `agent_session_id` values appear in the printed output along with the session body
- [show-single-json-flat-record](tests/session-store.scenario.l1.test.ts):
  - Given a single session exists on disk
  - When show is invoked through `showCommand` with JSON format
  - Then the output parses as that session's bare flat record (`id`, `status`, and frontmatter fields with `created_at` and `agent_session_id` present only when set) with no session body
- [show-multi-json-ordered-array](tests/session-store.scenario.l1.test.ts):
  - Given several session ids on disk
  - When show is invoked through `showCommand` with JSON format
  - Then the output parses as a JSON array of bare flat records in supplied order with no session body
- [show-unresolved-id-rejects](tests/session-store.scenario.l1.test.ts):
  - Given several session ids where at least one does not resolve
  - When show is invoked through `showCommand` with JSON format
  - Then every id is processed and the call rejects naming the unresolved id, emitting no record JSON
- [delete-removes-from-every-status](tests/session-store.scenario.l1.test.ts):
  - Given a session in any status directory
  - When delete is invoked through `deleteCommand`
  - Then the file is absent from every status directory after the call returns
- [omitted-structured-fields-tolerated](tests/session-store.scenario.l1.test.ts):
  - Given a session whose frontmatter omits structured fields (`git_ref`, `goal`, `next_step`)
  - When list, show, pickup, or release reads the session
  - Then the command renders the missing fields as empty strings without rejecting the session per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md)

## Test.Scenario: listing, projection, and sorting

- [list-status-archive-filters](tests/session-store.scenario.l1.test.ts):
  - Given sessions in all directories
  - When list `--status archive` is invoked
  - Then only archived sessions are shown
- [list-json-flat-records](tests/session-store.scenario.l1.test.ts):
  - Given sessions in `todo` and `doing`
  - When list is invoked with JSON format and no field selection
  - Then the output parses as JSON keyed by status directory with flat records (`id`, `status`, `priority`, `git_ref`, `goal`, `next_step`, `specs`, `files`, plus optional `created_at` and `agent_session_id` when set)
- [list-json-field-projection](tests/session-store.scenario.l1.test.ts):
  - Given a field selection naming a subset of session record fields
  - When list is invoked with JSON format
  - Then each session record contains exactly the selected fields in the requested order
- [list-json-full-field-projection](tests/session-store.scenario.l1.test.ts):
  - Given a session carrying every record field
  - When its record is projected over the full field set
  - Then the projection equals the full record with the same keys in the same order
- [list-invalid-fields-rejected](tests/session-store.scenario.l1.test.ts):
  - Given a field selection naming an unknown token or no field at all
  - When list is invoked with JSON format
  - Then no output is produced and the command rejects naming the offending value and listing the valid field set
- [list-fields-implies-json](tests/session-store.scenario.l1.test.ts):
  - Given a field selection without an explicit JSON format flag
  - When list is invoked
  - Then the output is the JSON projection
- [sort-same-priority-newest-first](tests/session-store.scenario.l1.test.ts):
  - Given sessions with valid IDs at the same priority
  - When `sortSessions` sorts them
  - Then the output orders them by newest timestamp first
- [sort-valid-before-unparsable](tests/session-store.scenario.l1.test.ts):
  - Given sessions with valid and unparsable IDs at the same priority
  - When `sortSessions` sorts them
  - Then valid-ID sessions appear before unparsable-ID sessions and unparsable-only inputs preserve all IDs
- [list-order](tests/session-store.scenario.l1.test.ts):
  - Given sessions of mixed priorities, several of them of one priority, in both doing and todo
  - When list is invoked without `--status`
  - Then doing sessions and todo sessions appear in separate groups, ordered by descending priority then newest first
- [todo-order](tests/session-store.scenario.l2.test.ts):
  - Given sessions of mixed priorities, several of them of one priority, in todo
  - When the todo subcommand is invoked
  - Then sessions appear in descending priority order, ties broken newest first

## Test.Property: handoff serialization and base gate

- [unicode-header-round-trip](tests/session-store.property.l1.test.ts): For every JSON header with arbitrary unicode-string values for `priority` (drawn from `SESSION_PRIORITY`), `goal`, `next_step`, and arbitrary unicode-string arrays for `specs` and `files`, the parsed metadata of the written session file equals the caller-supplied values exactly per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md).
- [handoff-base-gate-resolution](tests/handoff-base-gate.property.l1.test.ts): For every `HandoffGitFacts`, `resolveHandoffGitRef` records the reachable base — the branch or HEAD on a main checkout, the origin tip on a clean non-main checkout detached at that tip — or refuses: silently with no checklist for a non-git base, with a diagnostic and no checklist for a main checkout with no reachable HEAD, and otherwise with a two-prerequisite checklist marking the clean and detached-at-tip prerequisites met or unmet (each with its remedy) and carrying the input git facts per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md).

## Test.Compliance: session store invariants

- [created-at-iso-offset](tests/session-store.compliance.l1.test.ts): ALWAYS: `created_at` is written in ISO-8601 format with timezone offset (`/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/`) per [spx/36-session.domain/21-timestamp-format.adr.md](spx/36-session.domain/21-timestamp-format.adr.md).
- [frontmatter-keys-via-constants](tests/session-store.compliance.l1.test.ts): ALWAYS: every frontmatter key declared by [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md) is read and written through `SESSION_FRONT_MATTER` constants — no string literal name appears at any call site per [spx/36-session.domain/37-frontmatter-key-enforcement.adr.md](spx/36-session.domain/37-frontmatter-key-enforcement.adr.md).
- [no-undeclared-frontmatter-key](tests/session-store.compliance.l1.test.ts): NEVER: handoff writes a frontmatter key outside the shape declared by [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md).
- [never-parse-stdin-as-yaml](tests/session-store.compliance.l1.test.ts): NEVER: handoff parses caller-supplied stdin as YAML — input opening with the YAML-frontmatter delimiter is rejected with `SessionLegacyFrontmatterInputError` per [spx/36-session.domain/11-session-frontmatter.pdr.md](spx/36-session.domain/11-session-frontmatter.pdr.md).
- [no-absolute-path-in-json-list](tests/session-store.compliance.l1.test.ts): NEVER: the JSON list output exposes an absolute filesystem path for any session — a session is addressed by its `id`.

## Audit: session store boundaries

- paths-from-default-config: ALWAYS: every path component is derived from `DEFAULT_CONFIG` per [spx/36-session.domain/21-directory-structure.adr.md](spx/36-session.domain/21-directory-structure.adr.md).
- no-hardcoded-status-strings: NEVER: hardcode status strings (`"todo"`, `"doing"`, `"archive"`) outside `SESSION_STATUSES` and `DEFAULT_CONFIG` per [spx/36-session.domain/21-directory-structure.adr.md](spx/36-session.domain/21-directory-structure.adr.md).
- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or harness-specific environment variable; concrete driver session-identity environment variables belong to child substrates under `spx/33-harness-environment.substrate/`.
