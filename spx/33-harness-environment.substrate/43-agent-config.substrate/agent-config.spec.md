---
id: 01a27249-d43f-737a-bba0-4c40ffd384ed
---

# Agent Config

SUPPLIES deterministic reconciliation of repository-local native configuration for participating registered coding agents
SO THAT coding-agent execution launched or prepared by spx
CAN use exact configured local projections without manual setup drift or user-scope mutation

## Test.Scenario: reconciliation

- [byte-stable-reconciliation](tests/agent-config.scenario.l1.test.ts):
  - Given the same resolved config and product directory
  - When agent config reconciliation runs twice
  - Then the second run leaves agent files byte-stable
- [rollback-on-write-failure](tests/agent-config.scenario.l1.test.ts):
  - Given coding-agent config reconciliation has attempted writes and one write fails
  - When reconciliation handles the failure
  - Then reconciliation attempts rollback for every attempted native agent file and reports aggregate rollback diagnostics when rollback cannot fully restore state
- [preserve-unowned-toml-content](tests/agent-config.scenario.l1.test.ts):
  - Given a registered coding agent's TOML config contains unowned content
  - When agent config reconciliation writes the managed state
  - Then unowned TOML content is preserved and the managed `spx.harnessEnvironment` state is normalized to the managed table form
- [agrees-with-real-file-system](tests/agent-config.scenario.l2.test.ts):
  - Given one resolved config and native coding-agent files that hold unowned content, once in memory and once in a temporary product directory
  - When reconciliation runs twice over each
  - Then both hold the same native files, unowned content included, and the second run changes no byte of either

## Test.Compliance: config ownership

- [unified-harness-owner](tests/agent-config.compliance.l1.test.ts): ALWAYS: registered coding-agent native settings are modeled as coding-agent outputs under one harness-environment owner.
- [hermetic-execution-isolation](tests/agent-config.compliance.l1.test.ts): NEVER: mix invoking-agent state with a hermetic agentic verification run's execution state.

## Audit: config boundaries

- local-state-not-tracked: ALWAYS: coding-agent config outputs that embed the absolute `productDir` are local coding-agent state, never tracked product files.
- no-version-or-methodology-selection: NEVER: coding-agent config reconciliation selects capability versions or changes methodology identity; it consumes resolved product-scoped projections.
- no-agent-named: NEVER: this spec names a concrete coding agent.
