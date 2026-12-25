---
id: 01a27249-d440-7e13-8aa2-6a0c3fb22c4a
---

# Agent Config Test Harness

SUPPLIES harness-environment agent-config test fixtures — an all-agents-enabled `HarnessEnvironmentConfig` builder, a navigator that reads the managed harness-environment record out of a parsed `.spx` agent-config state, and a record reader that validates a value is a plain object or rejects it
SO THAT the agent-config substrate's level-1 tests
CAN assert over an enabled harness config and a parsed state record without rebuilding the config defaults or the nested-record traversal, and exercise the reader's reject path

## Test.Scenario: fixtures

- [enabled-environment-builder](tests/test-harness.scenario.l1.test.ts):
  - Given the enabled-environment builder
  - When it runs
  - Then the returned config enables every registered coding agent over the descriptor defaults
- [managed-state-navigator](tests/test-harness.scenario.l1.test.ts):
  - Given a parsed agent-config state record nesting the managed harness-environment record under the `spx` field
  - When the managed-state navigator reads it
  - Then the inner harness-environment record is returned
- [plain-object-record-reader](tests/test-harness.scenario.l1.test.ts):
  - Given a value that is a plain object, a non-object, null, or an array
  - When the record reader runs
  - Then it returns the plain object and throws for the non-object, null, and array inputs

## Audit: fixture composition

- descriptor-derived-agent-keys: ALWAYS: the enabled-environment builder composes the production `harnessEnvironmentConfigDescriptor` defaults and `AGENT` keys rather than literal agent names, so the fixture tracks the production agent set.
- no-agent-named: NEVER: this spec names a concrete coding agent.
