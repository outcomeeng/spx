# Open Issues

## Frontmatter key rule ubiquitous-token false-positive coverage

- Review: https://github.com/outcomeeng/spx/pull/52#issuecomment-4499642506
- Evidence: `eslint-rules/no-hardcoded-session-frontmatter-keys.ts` monitors frontmatter key literals including `id`, `git_ref`, and `files`. Current rule fixtures in `spx/36-session.domain/43-session-store.substrate/tests/session-store.compliance.l1.test.ts` cover registry references, the schema definition file, test descriptions, type definitions, and one direct `goal` violation; they do not cover ordinary non-frontmatter expression uses of common key strings in session-scoped files.
- Impact: future edits can make the rule noisy by flagging ordinary identifier-like strings as frontmatter violations, or weaken the rule while preserving only the existing happy-path fixtures.
- Resolution: add compliance fixture coverage for monitored ubiquitous tokens (including `git_ref`) used outside frontmatter-key call sites before the implementation PR renames the monitored constant and changes the frontmatter-key rule.

## Specs/files scenario assertions overlap the property assertion

- Review: `spec-tree:reviewing-changes` on `work/session-store-coverage` — F-001 (consistency, follow_up)
- Evidence: `spx/36-session.domain/43-session-store.substrate/session-store.spec.md` declares four named scenarios for the `specs` / `files` arrays with YAML-significant characters (`>`, `|`, `{`) and a single empty-string entry. The `arbitraryHandoffHeader` property assertion already proves round-trip fidelity for arbitrary unicode-string arrays, so the four scenarios are subsumed by it — they add named debug-pinpoint witnesses, not coverage breadth.
- Impact: a reader scanning the Scenarios block may infer the property test is narrower than it is, and a future author adding more YAML-sensitive characters may reach for more scenarios rather than trusting the property.
- Resolution: decide whether to replace the four scenario assertions with a cross-reference on the property assertion that names the YAML characters it exercises, or retain them as explicit regression anchors with a note on the property pointing at the named scenarios.

## Session frontmatter serializer duplicated between handoff and the shared writer

- Review: `spec-tree:reviewing-changes` on `fix/session-yaml-round-trip` — F-001 (architecture, follow_up)
- Evidence: `src/commands/session/handoff.ts` builds its own `frontMatterObject` and calls `stringifyYaml` directly because it carries fields (`created_at`, `agent_session_id`) that the shared `stringifySessionFrontMatter` in `src/domains/session/create.ts` does not expose. The two writers are kept aligned by hand: the `defaultStringType: "QUOTE_DOUBLE"` round-trip option from [`spx/36-session.domain/11-session-frontmatter.pdr.md`](spx/36-session.domain/11-session-frontmatter.pdr.md) is applied at both call sites independently.
- Impact: any future change to the session-frontmatter serialization contract has to be applied in two places, and a drift between the two writers can quietly violate PDR-11 again.
- Resolution: extend `stringifySessionFrontMatter` (or a successor) to accept the optional `created_at` and `agent_session_id` fields so `handoffCommand` composes through it, leaving a single writer that owns the PDR-11 serialization invariant.

## Handoff leaves `agent_session_id` empty under Claude Code

- Review: SPX Maintainer's hand-off and hold of 2026-12-09, reading position handoffs with `spx session show`
- Evidence: `resolveAgentSessionId` in `src/domains/session/agent-session.ts` reads only `CLAUDE_SESSION_ID`, then `CODEX_THREAD_ID`, as [`spx/36-session.domain/11-session-frontmatter.pdr.md`](spx/36-session.domain/11-session-frontmatter.pdr.md) and this Node's three `agent_session_id` scenarios state. Claude Code sets `CLAUDE_CODE_SESSION_ID` in the environment of the commands its sessions run and leaves `CLAUDE_SESSION_ID` unset, so `spx session handoff` run from a Claude Code session writes no `agent_session_id`, and `spx session show` prints an empty agent session for it. Two position handoffs written on 2026-12-09 from Claude Code sessions show this; an earlier one of the same day carries the field, written where `CLAUDE_SESSION_ID` was set.
- Impact: a handoff written from Claude Code names no writing session, so a check that the handoff names the session that wrote it fails, and the session-claim and diagnose paths that key on `agent_session_id` cannot match the handoff to its agent session.
- Resolution: decide in the session-frontmatter PDR which variables name a Claude Code session, add `CLAUDE_CODE_SESSION_ID` to the prefill order if it is one, and extend this Node's scenarios and `resolveAgentSessionId` to match.
