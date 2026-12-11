# Worktree Claim

PROVIDES worktree occupancy setup for the `session-start` hook event — writing a
live claim record and exporting the claim path only when the claim succeeds
SO THAT session-start dependents
CAN distinguish a held worktree from a hook run that lacked enough information
to claim it

## Assertions

### Scenarios

- Given the `session-start` hook receives a payload and env-file path with enough session identity and worktree information to claim the worktree, when the event runs, then SPX writes one worktree occupancy claim and appends `SPX_WORKTREE_CLAIM_PATH` with the absolute path to that claim file ([test](tests/worktree-claim.scenario.l1.test.ts))
- Given the `session-start` hook receives a payload and env-file path without a session identity, when the event runs, then SPX appends the project exports and clears any prior `SPX_WORKTREE_CLAIM_PATH` export ([test](tests/worktree-claim.scenario.l1.test.ts))
- Given the `session-start` hook receives a payload and env-file path with a session identity but cannot resolve a controlling holder process, when the event runs, then SPX records the claim diagnostic and clears any prior `SPX_WORKTREE_CLAIM_PATH` export ([test](tests/worktree-claim.scenario.l1.test.ts))

### Test.Scenario: real boundary

- [agrees-with-real-worktree](tests/worktree-claim.scenario.l2.test.ts):
  - Given a `session-start` payload and env-file path with enough session identity and worktree information to claim the worktree, once with an in-memory claim store and scripted git answers and once in a temporary git worktree
  - When the event runs over each
  - Then each holds one occupancy claim for the session, and each env file exports the absolute path of its claim

### Audit: test infrastructure

- claim-store-harness: ALWAYS: `testing/harnesses/hooks/` owns the in-memory claim store this Node's level-1 tests inject, which implements every operation of the occupancy store's file-system interface, symbolic links included; a test of this Node that builds its own claim store fails
