# Execute Run

PROVIDES the `spx verification <type> run` command paths that ask spx to execute a verification of a named type and record the run it drives
SO THAT operators, agents, and CI jobs
CAN have spx run a verification over selected product paths and read the resulting run back through the verification command family

## Assertions

### Compliance

- ALWAYS: spx-driven verification execution is exposed as `spx verification <type> run`, a verification-type noun carrying the `run` verb ([test](tests/execute-run.compliance.l1.test.ts))
- ALWAYS: `spx verification <type> run` narrows execution through positional product path operands, per [`spx/29-verification-path-scope.pdr.md`](spx/29-verification-path-scope.pdr.md) ([test](tests/execute-run.compliance.l1.test.ts))
- NEVER: a verification type is exposed as a verb command path such as `spx verification validate` or `spx verification eval` ([test](tests/execute-run.compliance.l1.test.ts))
- ALWAYS: `spx verification <type> run` reports one structured result carrying the run locator and the recorded terminal status, and exits zero exactly when that status is `passed` ([test](tests/execute-run.compliance.l1.test.ts))
- ALWAYS: an operand that selects no discovered test file, or a verification type the executor resolves no runner for, is reported and opens no run, and a product directory that supplies no runner is reported by name with a non-zero exit after the run seals when no other language streamed ([test](tests/execute-run.compliance.l1.test.ts))
- ALWAYS: `spx verification <type> run` roots discovery, the run selector, and the runner at the local worktree root the invocation directory resolves to, from any directory inside the product, and invokes the recorder from that root so its branch-scoped run store resolves to the Git common-dir product root the worktrees share, per [`spx/15-worktree-management.pdr.md`](spx/15-worktree-management.pdr.md); outside a repository the invocation directory itself is the root and the result carries a warning ([test](tests/execute-run.compliance.l1.test.ts), [test](tests/execute-run.scenario.l2.test.ts))
- ALWAYS: a run the command cannot complete — a recorder or runner failure — is reported as a diagnostic with a non-zero exit, never as an unhandled process failure ([test](tests/execute-run.compliance.l1.test.ts))
- ALWAYS: `spx verification test run` accepts optional `--shard <index>/<total>` and `--export-dir <dir>` flags, validating `<index>/<total>` before opening a run and exporting only that sealed run's non-hidden bundle when `--export-dir` is supplied ([test](tests/execute-run.compliance.l1.test.ts))
- ALWAYS: `spx verification test import-shards <dir> --expect-shards <total> [paths...] [--recursive]` validates and restores `total` exported shard bundles into the branch-scoped journal store through the appendable-journal-store contract, deriving expected scope independently from `HEAD` (full discovery when no path operands are given, or the supplied `[paths...]` and `--recursive` operands) and exiting non-zero with a diagnostic on any validation failure ([test](tests/execute-run.compliance.l1.test.ts), [test](tests/execute-run.scenario.l2.test.ts))
- NEVER: the verification-type noun slot admits only deterministic types — an spx-driven agentic verification occupies the same slot ([audit])

### Test.Scenario: real boundary

- [agrees-with-built-cli](tests/execute-run.scenario.l2.test.ts):
  - Given a product with one passing test file, once through a controlled streaming runner with the in-memory file system and the recording git runner, and once as a temporary git repository that the built CLI runs in
  - When `spx verification test run` runs over each from a subdirectory
  - Then both report one structured result whose terminal status is `passed`, and both exit zero
