---
id: 01a27253-5de6-747b-a364-688ef8e8258a
---

# Compact Output

PROVIDES compact lifecycle stdout for the `session-start` hook event — emitting the compact-recovery directive of spx's shipped methodology tree for the payload product's declared methodology line and the invoking registered coding agent, only when the invoking runtime's `hooks.sessionStart.compactStdout` policy enables it and the directive resolves
SO THAT compact handling can deliver current methodology recovery guidance to runtimes that need it while remaining silent for runtimes whose compact SessionStart source is delayed or replayed and for products whose shipped methodology tree names no directive

## Test.Scenario: compact stdout policy

- [policy-false-emits-nothing](tests/compact-output.scenario.l1.test.ts):
  - Given the `session-start` hook adapter receives a payload whose lifecycle source is `compact`
  - When the resolved compact stdout policy is false
  - Then SPX emits no hook stdout
- [policy-true-emits-directive](tests/compact-output.scenario.l1.test.ts):
  - Given the `session-start` hook adapter receives a payload whose lifecycle source is `compact`
  - When the resolved compact stdout policy is true and the compact-recovery directive resolved
  - Then SPX emits the resolved directive bytes as hook stdout
- [cli-policy-false-silent](tests/compact-output-cli.scenario.l1.test.ts):
  - Given `spx hook run session-start` receives a payload whose lifecycle source is `compact`
  - When the CLI transport resolves a runtime policy whose `hooks.sessionStart.compactStdout` is false
  - Then SPX exits successfully and writes no process stdout
- [packaged-cli-policy-false-silent](tests/compact-output.scenario.l2.test.ts):
  - Given `spx hook run session-start` runs through the packaged CLI with a payload whose lifecycle source is `compact`
  - When the CLI transport resolves a runtime policy whose `hooks.sessionStart.compactStdout` is false
  - Then SPX exits successfully and writes no process stdout
- [outside-product-resolves-payload-cwd](tests/compact-output-cli.scenario.l1.test.ts):
  - Given `spx hook run session-start` is invoked outside the payload product and receives a payload whose lifecycle source is `compact`, when the payload product config enables the runtime's `hooks.sessionStart.compactStdout` policy and declares a methodology version spx ships
  - When the CLI transport resolves the directive against the shipped tree for that product's declared line and the invoking coding agent
  - Then SPX writes that resource's bytes to process stdout when the shipped manifest names one and otherwise writes no stdout and names the absent entry and the resolved tree on stderr
- [tertiary-env-marker-default-policy](tests/compact-output-cli.scenario.l1.test.ts):
  - Given `spx hook run session-start` receives a payload whose lifecycle source is `compact` and the hook environment carries a registered driver's env-file marker with no primary session markers
  - When the CLI transport resolves that driver's default compact-stdout policy against a product declaring a methodology version spx ships
  - Then SPX resolves the directive against the shipped tree for that line and driver, writing that resource's bytes to process stdout when present and otherwise writing no stdout and naming the absent entry and resolved tree on stderr
- [packaged-tertiary-env-marker-default-policy](tests/compact-output.scenario.l2.test.ts):
  - Given `spx hook run session-start` runs through the packaged CLI with a `compact` payload and a registered driver's env-file marker with no primary session markers
  - When the CLI transport resolves that driver's default compact-stdout policy against a product declaring a methodology version spx ships
  - Then SPX writes the resolved directive bytes to process stdout when present and otherwise writes no stdout and names the absent entry and resolved tree on stderr
- [multi-driver-marker-precedence](tests/compact-output-cli.scenario.l1.test.ts):
  - Given `spx hook run session-start` receives a payload whose lifecycle source is `compact` and runtime markers for both a compact-stdout-disabled driver and a compact-stdout-enabled driver are present
  - When the CLI transport resolves compact stdout policy according to declared marker precedence
  - Then SPX applies the higher-precedence driver's false compact stdout policy and writes no process stdout

## Test.Mapping: [unresolved-directive-degradation](tests/compact-output.mapping.l1.test.ts)

Every unresolved-directive condition maps to no compact-source stdout, a stderr diagnostic naming the failed resolution step, and successful hook completion.

| Case                  | Unresolved-directive condition                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| undeclared-version    | the product declares no methodology version                                                     |
| unshipped-line        | spx ships no methodology tree for the declared line                                             |
| provider-disagreement | a shipped record's provider declaration disagrees with the declared version or migration source |
| invalid-manifest      | the manifest is absent, unreadable, or invalid                                                  |
| absent-entry          | the manifest carries no `compact_recovery` entry                                                |
| unreadable-resource   | the directive resource is uncontained or unreadable                                             |

## Test.Conformance: directive bytes

- [exact-manifest-resource-bytes](tests/compact-output.conformance.l1.test.ts): ALWAYS: emitted compact-source hook stdout conforms to the manifest-named compact-recovery resource of spx's shipped methodology tree for the declared line and invoking coding agent: the emitted bytes equal that resource's exact bytes.

## Test.Compliance: silent policy guards

- [no-stdout-when-policy-false](tests/compact-output.compliance.l1.test.ts): NEVER: `session-start` emits hook stdout for the `compact` lifecycle source when the resolved compact stdout policy is false.
- [no-tree-read-when-skipped](tests/compact-output.compliance.l1.test.ts): NEVER: directive resolution reads the shipped methodology tree for an invocation whose compact stdout policy resolved false or whose lifecycle source is not compact.

## Audit: compact output boundaries

- no-agent-named: NEVER: this spec names a concrete coding agent or an agent-specific environment variable.
