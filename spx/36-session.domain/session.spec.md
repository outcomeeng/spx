---
id: 01a273bc-6fb6-7c48-8b4d-3eff05749a15
---

# Session Management

OWNS CLI commands and shared store primitives for session handoffs (`list`, `pick`, `show`, `pickup`, `reconcile`, `release`, `handoff`, `delete`, `prune`, `archive`) with worktree-aware root resolution
SO THAT agent orchestration workflows and skills
CAN create, claim, release, and clean up work handoffs that remain accessible from every worktree of the repository

## Test.Scenario: worktree root resolution

- [worktree-resolves-common-root](tests/session.scenario.l1.test.ts):
  - Given a git worktree
  - When a session command resolves its root directory
  - Then the Git common-dir product root, not the local worktree root, is returned
- [default-paths-from-common-root](tests/session.scenario.l1.test.ts):
  - Given no explicit `--sessions-dir` option
  - When a session command resolves its config
  - Then all session paths derive from the Git common-dir product root
- [explicit-sessions-dir-skips-git](tests/session.scenario.l1.test.ts):
  - Given an explicit `--sessions-dir` option
  - When a session command resolves its config
  - Then the provided directory is used and git detection is skipped
- [shared-sessions-relative-to-common-dir](tests/session.scenario.l1.test.ts):
  - Given a worktree inside a git repository
  - When a session command resolves `.spx/sessions/`
  - Then it resolves relative to the Git common-dir product root per [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md)
- [never-creates-worktree-local-spx-dir](tests/session.scenario.l1.test.ts):
  - Given a linked git worktree
  - When session commands read or write session state
  - Then no `.spx/` directory is created inside the linked worktree because session state is shared across all worktrees per [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md)

## Audit: session domain boundaries

- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer; concrete coding-agent session signals belong to child substrates under `spx/33-harness-environment.substrate/`.
