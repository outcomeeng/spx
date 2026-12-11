---
id: 01a0ebc4-fb67-7421-90c8-76305651b0eb
malleability: spec
---

# Product Directory API

PROVIDES product-root, effective-invocation-directory, and Git common-dir product-root vocabulary for config APIs, CLI invocation, and tests
SO THAT config consumers, harnesses, and execution descriptors
CAN refer to tracked product files through `productDir` and gitignored state through the Git common-dir product root

## Assertions

### Mappings

- `spx -C <path> config show --json` maps to the same resolved Config as `spx config show --json` invoked from `<path>` ([test](tests/product-context.mapping.l1.test.ts))
- `spx -C <path> validation typescript --scope full` maps to the same validation result as `spx validation typescript --scope full` invoked from `<path>` ([test](tests/product-context.scenario.l2.test.ts))
- `spx -C <path> session list --json` maps to the same session-store result as `spx session list --json` invoked from `<path>` ([test](tests/product-context.scenario.l2.test.ts))
- Absent `-C`, config CLI product context maps from the invoking process directory and preserves the non-git fallback warning ([test](tests/product-context.mapping.l1.test.ts))

### Compliance

- ALWAYS: config APIs, test harnesses, and descriptor tests name the tracked product root `productDir` ([test](tests/product-directory-api.compliance.l1.test.ts))
- ALWAYS: root-directory APIs expose `productDir` rather than `projectRoot` or `projectDir` ([test](tests/product-directory-api.compliance.l1.test.ts))
- ALWAYS: a config command invoked from a dirty unrelated worktree with `-C <target>` resolves config from `<target>` rather than the caller's worktree ([test](tests/product-context.compliance.l1.test.ts))
- NEVER: add compatibility aliases for non-product root-directory names ([test](tests/product-directory-api.compliance.l1.test.ts))

### Test.Scenario: real boundary

- [agrees-with-real-worktree](tests/product-context.scenario.l2.test.ts):
  - Given a target product whose config file overrides one section and an unrelated dirty worktree, once in the in-memory file tree with the recording git runner and once as temporary git repositories on the real file system
  - When `spx -C <target> config show --json` runs from the unrelated worktree in each
  - Then both print the target's resolved Config
