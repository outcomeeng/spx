---
id: 01a27378-bd87-7d07-98b2-9dee0cd14c8b
---

# Methodology Context

PROVIDES the `methodology-context` diagnose check over the product's declared methodology selection and the methodology trees spx ships to serve it
SO THAT `spx diagnose`
CAN report whether the methodology the product declares is configured, shipped, and matched by its provider, and whether a migration window is open

## Test.Scenario: methodology context reporting

- [declared-version-healthy](tests/methodology-context.scenario.l1.test.ts):
  - Given top-level methodology config declares a version and spx ships a tree for that version's line and each enabled coding agent
  - When `spx diagnose --format json` runs
  - Then the `methodology-context` check reports the declared selection with a healthy verdict
- [migration-window-reported](tests/methodology-context.scenario.l1.test.ts):
  - Given top-level methodology config declares `migratingFrom`
  - When `spx diagnose --format json` runs
  - Then the `methodology-context` check reports the open migration window alongside the target version
- [missing-shipped-tree-unavailable](tests/methodology-context.scenario.l1.test.ts):
  - Given spx ships no tree for the declared methodology line, or ships one for only some of the enabled coding agents
  - When `spx diagnose --format json` runs
  - Then the `methodology-context` check reports an unavailable verdict naming the shipped lines and the shipped coding agents
- [manifest-methodology-facts](tests/methodology-context.scenario.l1.test.ts):
  - Given a diagnose manifest carries methodology facts
  - When `spx diagnose --manifest <path> --format json` runs
  - Then the `methodology-context` check reports against the manifest methodology facts
- [observation-error-unknown](tests/methodology-context.scenario.l1.test.ts):
  - Given methodology observation errors
  - When `spx diagnose --format json` runs
  - Then the `methodology-context` check reports an unknown verdict

## Test.Compliance: methodology context boundaries

- [reports-shipped-line-match](tests/methodology-context.compliance.l1.test.ts): ALWAYS: the check reports the declared `methodology.version` and `methodology.migratingFrom`, whether spx ships a `methodology/{MAJOR.MINOR}/` tree for the declared line and each enabled coding agent, and — where the shipped tree's `source.json` records `provides` and `supports` — whether the declaration matches them per [spx/13-agent-capability-lifecycle.pdr.md](spx/13-agent-capability-lifecycle.pdr.md), reporting the match as undeclared when the record carries neither.
- [reads-package-and-config-only](tests/methodology-context.compliance.l1.test.ts): ALWAYS: the probe reads spx's package root and the product's resolved configuration — the enabled coding agents come from the product's harness-environment config — and no path under a coding agent's home or under the product's working tree beyond its configuration.
- [concise-text-line-rendering](tests/methodology-context.compliance.l1.test.ts): ALWAYS: the text diagnose report renders a concise methodology-context line and its Fix action from the same check record as JSON output, for every verdict, naming the configured version and an open migration source as `methodology <MAJOR.MINOR>` — a patch component the declaration carries does not appear — while the JSON check record keeps the declared values.
- [manifest-requires-methodology-facts](tests/methodology-context.compliance.l1.test.ts): ALWAYS: manifest-driven diagnose runs selecting `methodology-context` without methodology facts are rejected before checks run.
- [rejects-legacy-harness-methodology](tests/methodology-context.compliance.l1.test.ts): ALWAYS: a product config still carrying `harnessEnvironment.methodology` is rejected before the probe runs, an unrelated `harnessEnvironment` defect leaves the check unaffected, and a configured check this build does not provide is rejected ahead of that legacy rejection.
- [never-reads-plugin-cache](tests/methodology-context.compliance.l1.test.ts): NEVER: the check reads a coding agent's plugin cache directory, an installed plugin location, or a user-scope directory, per `spx/25-outcomeeng.enabler/31-methodology-plugin.enabler`.
- [never-compares-plugin-version](tests/methodology-context.compliance.l1.test.ts): NEVER: the check compares the declared methodology version against a plugin version or derives one from the other.

## Audit: methodology context purity

- injected-probe-only: NEVER: the methodology-context classifier reads files, environment variables, processes, or plugin surfaces directly; observations enter through an injected probe.
- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
