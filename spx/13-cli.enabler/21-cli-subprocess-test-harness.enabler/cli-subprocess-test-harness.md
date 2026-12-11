---
id: 01a229bd-c59d-7f42-b75c-f6ac9f65e4b7
---

# CLI Subprocess Test Harness

PROVIDES shared CLI subprocess fixture constants for executable paths, Node invocation, CLI flags, and load-aware timing thresholds
SO THAT CLI-surface tests across command domains
CAN invoke the packaged SPX executable and subprocess command paths through one source-owned harness vocabulary without duplicating product-root paths, executable names, flags, or timing guardrails

## Assertions

### Test.Mapping: [subprocess-constants](tests/cli-subprocess-test-harness.mapping.l1.test.ts)

For a product root given as an absolute path, the CLI subprocess fixture constants map to the product-rooted packaged executable path, Node executable name, version flag, and shared timeout tiers used by CLI subprocess tests.

| Case            | Constant                     | Value                                                                                                                         |
| --------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| cli-path        | the packaged executable path | `bin/spx.js` under the product root                                                                                           |
| node-executable | the Node executable name     | `node`                                                                                                                        |
| version-flag    | the version flag             | `--version`                                                                                                                   |
| timeout-tiers   | the shared timeout tiers     | the status-check average below process start, below end-to-end, and none above the test timeout of `testing/vitest-policy.ts` |

### Test.Compliance: packaged executable

- [packaged-executable](tests/cli-subprocess-test-harness.compliance.l1.test.ts): NEVER: the harness exposes source CLI entrypoints as the packaged executable path; packaged-executable tests target `bin/spx.js` under the product root

### Test.Scenario: real boundary

- [agrees-with-real-worktree](tests/cli-subprocess-test-harness.scenario.l2.test.ts):
  - Given the harness loaded from a git worktree of the product
  - When the harness resolves its product root and git locates the worktree root of the directory that holds the test
  - Then both name the same directory, and the packaged executable path is `bin/spx.js` under it
