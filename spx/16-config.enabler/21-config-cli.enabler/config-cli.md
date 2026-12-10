---
id: 01a0ebc4-fb65-724e-9164-6b1e89ef4883
malleability: spec
---

# Config CLI

PROVIDES three `spx config` subcommands — `show`, `validate`, `defaults` — each a thin CLI wrapper over `resolveConfig`
SO THAT operators, agents, and CI pipelines
CAN inspect the resolved configuration, verify that the product `spx.config.*` file parses and passes every descriptor's validator, and list the defaults each descriptor ships with, without importing the library or authoring ad-hoc scripts

## Assertions

### Test.Scenario: show

- [show-defaults](tests/show.scenario.l1.test.ts):
  - Given a product directory with no `spx.config.*`
  - When `spx config show` runs
  - Then stdout carries a default-format dump of the resolved Config (every registered descriptor's section resolved to its defaults) and the exit code is 0
- [show-overrides](tests/show.scenario.l1.test.ts):
  - Given a product directory with `spx.config.*` declaring a subset of sections
  - When `spx config show` runs
  - Then stdout carries the resolved Config reflecting config overrides merged with defaults and the exit code is 0
- [show-json](tests/show.scenario.l1.test.ts):
  - Given a product directory whose `spx.config.toml` overrides one section
  - When `spx config show --json` runs
  - Then stdout is a JSON document equivalent to the default-format output and the exit code is 0

### Test.Scenario: validate

- [validate-success](tests/validate.scenario.l1.test.ts):
  - Given a product directory whose `spx.config.*` passes every descriptor's validator
  - When `spx config validate` runs
  - Then the exit code is 0 and stdout carries a success line naming the validated file
- [validate-rejection](tests/validate.scenario.l1.test.ts):
  - Given a product directory whose `spx.config.*` contains a section a descriptor rejects
  - When `spx config validate` runs
  - Then the exit code is non-zero and stderr carries a descriptor-qualified error naming the offending section and the validator's message

### Test.Scenario: defaults

- [defaults-dump](tests/defaults.scenario.l1.test.ts):
  - Given a product directory whose `spx.config.toml` overrides one section
  - When `spx config defaults` runs
  - Then stdout carries a default-format dump of each registered descriptor's `defaults` field, ignoring any `spx.config.*` present at the product directory, and the exit code is 0
- [defaults-json](tests/defaults.scenario.l1.test.ts):
  - Given a product directory with no `spx.config.*`
  - When `spx config defaults --json` runs
  - Then stdout is a JSON document equivalent to the default-format output and the exit code is 0

### Test.Property: determinism

- [deterministic-handlers](tests/determinism.property.l1.test.ts): For every handler and every `CliDeps`, invoking the handler with the same `CliDeps` twice produces identical `CliResult` values

### Test.Compliance: root resolution

- [product-root-from-git](tests/root-resolution.compliance.l1.test.ts): ALWAYS: `productDir` passed to `resolveConfig` is derived from `git rev-parse --show-toplevel` when the effective invocation directory is inside a git worktree, falling back to that effective invocation directory with a stderr warning otherwise; the effective invocation directory is the `-C <path>` target when present and `process.cwd()` when absent, per [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md)

### Test.Compliance: process effects

- [no-forbidden-process-calls](tests/invariants.compliance.l1.test.ts): NEVER: invoking `show`, `validate`, or `defaults` calls `process.exit`, `process.chdir`, or writes to `process.stdout`/`process.stderr` — process-effect observation via runtime sentinel trapping confirms no forbidden call occurs
- [stdout-reserved](tests/invariants.compliance.l1.test.ts): ALWAYS: command output to stdout is reserved for the resolved Config (or validation success line); errors and diagnostics route to stderr
- [handlers-return-results](tests/root-resolution.scenario.l2.test.ts): NEVER: handlers write to the filesystem, spawn subprocesses, mutate `process.env`, or call `process.exit` — handlers return a `CliResult` and the registration layer owns process effects
- [no-alternate-config](tests/invariants.compliance.l1.test.ts): NEVER: config subcommands accept an alternate config path or overlay option — their registered options are limited to the source-owned presentation flags, so resolution always uses the effective product directory

### Audit: composition

- registry-driven-sections: NEVER: hardcode descriptor section names or vocabulary outside descriptor modules — the CLI iterates the registry and uses `descriptor.section` / `descriptor.defaults` exclusively, per [the CLI composition decision](spx/16-config.enabler/21-config-cli.enabler/21-cli-composition.adr.md)
- no-module-mocking: NEVER: use `vi.mock()`, `jest.mock()`, `memfs`, or any filesystem-mocking mechanism — handler tests supply controlled `CliDeps`; the integration test for git rooting spawns a real git process under a real temp worktree, per [the CLI composition decision](spx/16-config.enabler/21-config-cli.enabler/21-cli-composition.adr.md)

### Test.Scenario: real boundary

- [agrees-with-real-git](tests/root-resolution.scenario.l2.test.ts):
  - Given an invocation directory in a subdirectory of a git worktree, once in the in-memory file tree with the recording git runner and once in a temporary git worktree on the real file system
  - When `productDir` is resolved for each
  - Then both name the root of that worktree
