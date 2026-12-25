---
id: 01a27378-bd81-7911-bdbc-1fedb8dc6d1a
---

# Diagnose

OWNS the `spx diagnose` command — a deterministic environment-diagnostics pipeline that invokes each resolved diagnostic provider, gathers each provider's check readings, classifies them against fixed verdict tables, folds the per-check verdicts into one overall verdict, and emits a per-check and overall report in text or JSON with a process exit code keyed to that verdict, resolving the facts each provider judges against from `spx.config` and per-check defaults, or from an explicit `--manifest` that fully instruments the diagnosis, per [spx/54-diagnose.domain/11-invocation-modes.pdr.md](11-invocation-modes.pdr.md) and [spx/54-diagnose.domain/31-composable-diagnostics.pdr.md](31-composable-diagnostics.pdr.md)
SO THAT a spec-tree product and the agents working it, consuming spx as a trusted third party
CAN deterministically self-diagnose a misconfigured environment by running `spx diagnose` with no arguments, without re-deriving the classification on every invocation

## Test.Scenario: diagnose command

- [config-driven-diagnosis](tests/diagnose-cli.scenario.l1.test.ts):
  - Given a `diagnose` section in `spx.config` and no `--manifest`
  - When `spx diagnose` runs
  - Then it resolves the diagnostic facts from configuration and emits a schema-valid report keyed to the overall verdict
- [default-driven-diagnosis](tests/diagnose-cli.scenario.l1.test.ts):
  - Given no `--manifest` and no `diagnose` configuration
  - When `spx diagnose` runs
  - Then each check reports against its per-check default and the report renders keyed to the overall verdict
- [manifest-driven-diagnosis](tests/diagnose-cli.scenario.l1.test.ts):
  - Given a `--manifest`
  - When `spx diagnose` runs
  - Then it judges against the manifest's facts and emits a schema-valid report in the requested format keyed to the overall verdict
- [sanitized-error-echo](tests/diagnose-cli.scenario.l1.test.ts):
  - Given a diagnose error echoes user-supplied bytes from a manifest path or manifest-named check
  - When `spx diagnose` reports that error
  - Then the echoed bytes are sanitized before the diagnostic echo, per `spx/13-cli.enabler/cli.md`

## Test.Scenario: real boundary

- [config-driven-cli](tests/diagnose-cli.scenario.l2.test.ts):
  - Given a product with a `diagnose` section in `spx.config` and no `--manifest`
  - When the packaged `spx diagnose` CLI executes
  - Then it resolves the diagnostic facts from configuration and emits a schema-valid report keyed to the overall verdict
- [manifest-driven-cli](tests/diagnose-cli.scenario.l2.test.ts):
  - Given an explicit `--manifest` file on disk
  - When the packaged `spx diagnose` CLI executes
  - Then it judges against the manifest's facts and emits a schema-valid report in the requested format keyed to the overall verdict

## Test.Mapping: [verdict-fold](tests/fold.mapping.l1.test.ts)

The overall verdict folds per-check verdicts by the precedence broken over unknown over degraded over healthy, excluding not-applicable, and resolves to healthy when every check is not-applicable.

| Case               | Per-check verdicts present        | Overall verdict |
| ------------------ | --------------------------------- | --------------- |
| any-broken         | at least one `broken`             | `broken`        |
| unknown-without-br | `unknown` and no `broken`         | `unknown`       |
| degraded-only      | `degraded` and no higher severity | `degraded`      |
| all-healthy        | `healthy` and/or `not-applicable` | `healthy`       |
| all-not-applicable | every check is `not-applicable`   | `healthy`       |

## Test.Mapping: [exit-code-map](tests/exit-code.mapping.l1.test.ts)

The process exit code maps each overall verdict to its fixed numeric status.

| Case     | Overall verdict | Exit code |
| -------- | --------------- | --------- |
| healthy  | `healthy`       | `0`       |
| degraded | `degraded`      | `1`       |
| unknown  | `unknown`       | `2`       |
| broken   | `broken`        | `3`       |

## Test.Mapping: [check-selection](tests/check-selection.mapping.l1.test.ts)

The pipeline runs exactly the resolved diagnostic provider set in the exact order supplied by the resolved facts.

| Case           | Resolved provider list                  | Executed providers and order          |
| -------------- | --------------------------------------- | ------------------------------------- |
| subset-order   | explicit ordered subset of known checks | exactly that subset in supplied order |
| full-default   | default full provider set               | every registered check in order       |
| unknown-reject | includes an unregistered check name     | rejected before running checks        |

## Test.Conformance: diagnose contracts

- [manifest-contract](tests/manifest.conformance.l1.test.ts): A manifest parses to the typed contract carrying the spx-version floor, the marketplace identity, the expected plugin set, and the check set; a manifest naming a check this build does not provide, or selecting a check without that check's required consumer facts, is rejected.
- [report-schema](tests/report.conformance.l1.test.ts): The JSON report conforms to the report schema — a per-check record carrying the check name, verdict, bucket, the gathered readings verbatim, and a remediation hint, plus the overall verdict.

## Test.Property: classification determinism

- [deterministic-classification](tests/determinism.property.l1.test.ts): Classification is deterministic — identical readings and manifest always produce identical per-check verdicts and the same overall verdict.

## Test.Compliance: report rendering and escaping

- [human-text-diagnosis](tests/text-report.compliance.l1.test.ts): ALWAYS: the JSON report carries the complete per-check schema for machines, while the text report translates the same check records into a human diagnosis: a conclusion, the active problems, the useful healthy facts, and concrete next actions without raw boolean fields or duplicated verdict/bucket labels.
- [styled-output-rendering](tests/text-report.compliance.l1.test.ts): ALWAYS: the text report renders through the `spx/13-cli.enabler/21-styled-output.enabler` primitive — each diagnosis line carries the status glyph keyed by the check's bucket and the diagnosis line is colored by the overall verdict's severity.
- [escaped-external-readings](tests/reading-escaping.compliance.l1.test.ts): ALWAYS: every externally-originated check reading the text report renders — a resolved path, a subprocess version reading, a configured source — carries its terminal-control bytes escaped, while the JSON report keeps the same readings verbatim for machine consumers.
- [safe-json-terminal-output](tests/reading-escaping.compliance.l1.test.ts): ALWAYS: the JSON report reaches the terminal with no raw control byte or DEL outside its own line structure, each written in JSON's own notation so a machine consumer decodes every reading verbatim.
- [missing-reading-sentinel](tests/reading-escaping.compliance.l1.test.ts): ALWAYS: a reading the text report needs but the check did not gather renders as the source-owned undefined sentinel rather than an interpolated `undefined`.

## Audit: diagnose governance

- no-agent-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer; concrete coding-agent facts belong to child substrates under `spx/33-harness-environment.substrate/`.
