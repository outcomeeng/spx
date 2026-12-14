# Composable Diagnostic Providers

GOVERNS how `spx diagnose` composes focused domain-owned diagnostic providers into one whole-product report and overall verdict
SO THAT users and automated workflows diagnosing an entire product environment
CAN RELY ON one consistent aggregate report whose per-domain conclusions and remediation actions never contradict the owning domain's focused diagnostic provider

## Test.Mapping: provider-composition

`spx diagnose` invokes every resolved domain diagnostic provider and folds their per-check verdicts into one overall verdict.

| Case              | Resolved providers                    | Aggregate report outcome                                         |
| ----------------- | ------------------------------------- | ---------------------------------------------------------------- |
| multiple-domains  | two or more domain providers selected | every provider executes and folds into one overall verdict       |
| single-domain     | one domain provider selected          | report carries that provider's diagnosis and matching verdict    |
| empty-or-excluded | all providers report `not-applicable` | overall verdict folds to `healthy` with each check record intact |

## Test.Property: provider-agreement

- focused-provider-parity: A focused domain diagnostic provider returns the same conclusion and next action that `spx diagnose` includes for that domain under identical inputs.

## Test.Compliance: provider consistency

- no-domain-contradiction: NEVER: `spx diagnose` reports a domain conclusion that contradicts the focused diagnostic provider for the same domain and inputs.

## Audit: provider ownership

- domain-owned-provider-declaration: ALWAYS: a diagnosable domain's spec or decision records declare the focused diagnostic provider behavior that `spx/54-diagnose.domain` includes in the whole-product report.
- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
