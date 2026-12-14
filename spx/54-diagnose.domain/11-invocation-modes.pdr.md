# Diagnose Invocation Modes

GOVERNS how `spx diagnose` resolves the diagnostic facts each check judges against across default configuration-driven runs and explicit `--manifest <path>` runs
SO THAT a product's users, plugins, and CI drivers
CAN RELY ON zero-argument `spx diagnose` resolving inputs from `spx.config` and sensible per-check defaults while `--manifest` pins and overrides the complete diagnostic fact set deterministically

## Test.Scenario: default invocation

- default-config-report:
  - Given `spx diagnose` runs with no arguments
  - When the pipeline resolves diagnostic facts
  - Then it resolves facts from `spx.config` and per-check defaults and renders the per-check and overall report

## Test.Mapping: invocation-precedence

Diagnostic fact resolution follows fixed precedence from explicit `--manifest` to `spx.config` to per-check safe defaults.

| Case               | Inputs supplied                            | Resolved diagnostic facts                                                                                       |
| ------------------ | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| manifest-override  | `--manifest <path>` (with or without conf) | manifest supplies the complete diagnostic facts and overrides configuration and defaults                        |
| config-driven      | no manifest, `spx.config` diagnose section | facts resolved from `spx.config` with per-check defaults filling omitted fields                                 |
| safe-default-bound | no manifest, no config for a check         | check judges against safe default (`spx-reachability` presence/version; `marketplace-install` `not-applicable`) |

## Audit: configuration source

- config-descriptor-source: ALWAYS: the diagnostic facts a configuration-driven run judges against come from the `spx.config` diagnose descriptor under `spx/16-config.enabler`, consistent with the product rule that configuration comes through `spx.config` rather than ad hoc files.
- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
