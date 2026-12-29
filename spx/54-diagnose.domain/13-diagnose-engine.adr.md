# Diagnose Engine

CONSTRAINS the `diagnose` command domain under `spx/54-diagnose.domain`
TO a deterministic, model-free pipeline layered per [`spx/14-cli-composition.adr.md`](spx/14-cli-composition.adr.md) over injected probe readings and consumer-supplied facts resolved per [`spx/54-diagnose.domain/11-invocation-modes.pdr.md`](spx/54-diagnose.domain/11-invocation-modes.pdr.md)
SO THAT environment diagnostics stay deterministic, generic across consuming products, and verifiable in isolation over controlled readings without language-model inference

## Verification

### Audit: pipeline composition and boundaries

- diagnose-module-placement: ALWAYS: pure check classifiers, manifest validation, fact resolution, overall verdict fold, total exit-code mapping, and report rendering live in `src/domains/diagnose/`; manifest/config loading, default check-registry assembly, and probe orchestration live in `src/commands/diagnose/`; and Commander `--manifest`, `--format`, `--color`, and `--no-color` parsing and applying the returned exit code live in `src/interfaces/cli/diagnose.ts`.
- injected-probe-readings: ALWAYS: every check reading — `PATH` resolution, tool version, environment variable, `git` or `spx` subcommand result, plugin-CLI result, and filesystem probe — enters its check runner through a dependency-injected probe parameter so classification and fold verify over controlled readings.
- pure-check-verdict-functions: ALWAYS: each check is a pure total function from its gathered readings to one record carrying its verdict, bucket, verbatim readings, and remediation hint, independently testable in isolation.
- manifest-boundary-validation: ALWAYS: a supplied manifest is parsed and validated at the boundary into a typed contract, rejecting a manifest that names an unavailable check or selects a check without its required consumer facts (`spx_floor` for `spx-reachability`, `marketplace` and `expected_plugins` for `marketplace-install`, and `methodology` for `methodology-context`).
- controlled-probe-failure-reading: ALWAYS: an absent runtime surface or failed probe returns a typed reading through the injected probe boundary rather than aborting the pipeline, so the check's pure classifier maps it to its declared verdict.
- total-exit-code-mapping: ALWAYS: the verdict-to-exit-code map in `src/domains/diagnose/fold.ts` is a total function of the overall verdict alone, independent of which checks ran, and `src/interfaces/cli/diagnose.ts` applies the returned exit code to the process boundary.
- no-model-inference: NEVER: any stage of the pipeline — gather, classify, fold, or emit — consults a language model; every per-check verdict comes from a fixed classifier and the overall verdict from the fixed precedence fold.
- no-hardcoded-consumer-facts: NEVER: the `spx` CLI hard-codes a consumer's `spx_floor`, marketplace identity, expected plugin set, or consumer check set.
- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
