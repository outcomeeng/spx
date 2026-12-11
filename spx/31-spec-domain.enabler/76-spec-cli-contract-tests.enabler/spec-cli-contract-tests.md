---
malleability: spec
---

# Spec CLI Contract Tests

PROVIDES local contract tests, in process at level 1 and through the packaged executable at level 2, for `spx spec` command routing, flags, errors, and package-script invocation
SO THAT developers and release automation verifying the `spx spec` executable
CAN prove the user-facing CLI entry point routes the spec-domain commands hermetically

## Assertions

### Scenarios

- Given the packaged executable runs in a temp product directory with an `spx/` tree, when `spx spec status` is invoked through the process boundary, then it exits successfully and renders the tree's spec-tree status output ([test](tests/spec-cli-contract.scenario.l2.test.ts))
- Given the packaged executable runs in a temp product directory whose `spx/` tree carries no co-located tests, when `spx spec status --update` is invoked through the process boundary, then it exits successfully and renders each node's lifecycle state ([test](tests/spec-cli-contract.scenario.l2.test.ts))
- Given the packaged executable runs in a temp product directory with an `spx/` tree, when `spx spec next` is invoked through the process boundary, then it exits successfully and renders the selected next node ([test](tests/spec-cli-contract.scenario.l2.test.ts))
- Given an unsupported `spx spec status` format is passed through the process boundary, when the command runs, then it exits non-zero with a deterministic diagnostic ([test](tests/spec-cli-contract.scenario.l2.test.ts))
- Given a temp product directory contains `spx/EXCLUDE` and product configuration files, when `spx spec apply` is invoked through the process boundary, then the spec domain rejects the command without writing product configuration files ([test](tests/spec-cli-contract.scenario.l2.test.ts))
- Given the packaged executable, when targetless and targeted `spx spec context show` run in text and JSON, then the selected document and reference entries are preserved across representations ([test](tests/spec-cli-contract.scenario.l2.test.ts))
- Given the packaged executable, when `spx spec context list <targets...>` runs, then it emits the structural manifest ([test](tests/spec-cli-contract.scenario.l2.test.ts))
- Given the packaged executable, when `spx spec context show` receives `--content`, then it rejects the option ([test](tests/spec-cli-contract.scenario.l2.test.ts))

### Mappings

- ALWAYS: a valid `spx spec context list` or `show` projection exits zero ([test](tests/context-success.mapping.l1.test.ts))

### Compliance

- NEVER: command handlers write to product configuration files such as `spx.config.toml`, `spx.config.json`, `spx.config.yaml`, `package.json`, `pyproject.toml`, or `tsconfig.json` ([test](tests/spec-cli-contract.scenario.l2.test.ts))
- ALWAYS: a rejected target makes `spx spec context list` and `show` write a stderr diagnostic naming the failure kind and the rejected operand, and every canonical match when the target is ambiguous ([test](tests/context-failure.compliance.l1.test.ts))
- ALWAYS: a product root holding no recognized product spec, whatever else the root holds, makes `spx spec context list` and `show` write a stderr diagnostic naming the failure kind and the product root ([test](tests/context-failure.compliance.l1.test.ts))
- ALWAYS: a missing selected document makes `spx spec context list` and `show` write a stderr diagnostic naming the failure kind and the missing document's path ([test](tests/context-failure.compliance.l1.test.ts))
- ALWAYS: an unresolved citation makes `spx spec context list` and `show` write a stderr diagnostic naming the failure kind, the cited path, and the citing document ([test](tests/context-failure.compliance.l1.test.ts))
- ALWAYS: malformed source makes `spx spec context list` and `show` write a stderr diagnostic naming the failure kind and the source path ([test](tests/context-failure.compliance.l1.test.ts))
- ALWAYS: a methodology failure makes `spx spec context list` and `show` write a stderr diagnostic naming the failure kind and the methodology version as `MAJOR.MINOR` or the missing methodology resource ([test](tests/context-failure.compliance.l1.test.ts))
- ALWAYS: a rejected target, a product root without a recognized product spec, a missing selected document, an unresolved citation, malformed source, or a methodology failure makes `spx spec context list` and `show` exit non-zero with empty stdout ([test](tests/context-failure.compliance.l1.test.ts))

### Test.Scenario: process isolation

- [hermetic-executable](tests/spec-cli-contract.scenario.l2.test.ts):
  - Given a temp product directory and a guard that records every outbound network attempt and denies every write outside that directory
  - When the packaged executable runs `spx spec status --format json` under the guard, and a probe under the same guard attempts one outbound request and one write outside the directory
  - Then the executable exits zero with no attempt recorded, and the probe exits non-zero with its request recorded and no file written outside the directory

### Audit: contract tests

- hermetic-contract-tests: ALWAYS: every level-2 contract test invokes the packaged executable, and no contract test reaches the network or a remote service
- isolated-state: NEVER: a contract test shares mutable state with the invoking agent outside the temp product directory
