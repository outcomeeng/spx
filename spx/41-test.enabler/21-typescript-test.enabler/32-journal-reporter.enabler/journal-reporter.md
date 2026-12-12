# Journal Reporter

PROVIDES a custom Vitest reporter and the programmatic Vitest run that hosts it, translating a TypeScript test run's per-module and per-case lifecycle events into scope and finding evidence appended through an injected evidence sink
SO THAT the spx-driven verification executor of `spx/34-verification.enabler/43-execute.enabler`, which drives this product's TypeScript test runner,
CAN stream per-module scope and per-failing-case findings into the run journal live as cases resolve, without spawning the Vitest CLI or constructing journal events directly

## Assertions

### Mappings

- Vitest run-lifecycle events map to scope and finding evidence: a test module records a scope event carrying the product-relative paths of the product files the module loaded or opened during its run and of the product's dependency lockfile — the first of the product's preferred lockfile names the product root holds — dropping every path outside the product root and every path under `node_modules`, carrying no lockfile path when the product root holds no lockfile, and carrying no read paths when the module's import diagnostic is unavailable, a failing test case records a finding, a passing test case records no finding, and run end yields the terminal status the executor seals the run with ([test](tests/journal-reporter.mapping.l1.test.ts))

### Scenarios

- Given a programmatic Vitest run with the reporter injected over a module holding one passing and one failing case, when the run resolves the cases, then the reporter records a scope event covering the module and a finding for the failing case, and records no finding for the passing case ([test](tests/journal-reporter.scenario.l2.test.ts))

### Compliance

- ALWAYS: the reporter appends scope and finding evidence through its injected `TestRunEvidenceSink` port, never by constructing journal events directly or importing the recorder domain of `spx/34-verification.enabler/32-verify.enabler` — the executor backs that sink with the recorder's evidence-append ports ([audit])
- ALWAYS: the reporter appends each scope and finding event as its corresponding Vitest hook fires, so the run streams to the journal before it completes rather than batching at run end ([test](tests/journal-reporter.compliance.l1.test.ts))
- ALWAYS: the reporter awaits each sink append before its hook returns, so a hook never returns over a pending append; ordering across hooks Vitest dispatches concurrently from parallel workers belongs to the executor's single-writer sink of `spx/34-verification.enabler/43-execute.enabler`, not to the reporter ([test](tests/journal-reporter.compliance.l1.test.ts))
- ALWAYS: when a sink append rejects during a streaming run, the run rejects with that first failure after the Vitest run returns and yields no terminal status, so a run that lost an append is sealed by the executor as interrupted rather than reporting a terminal status over an incomplete journal ([test](tests/journal-reporter.compliance.l1.test.ts), [test](tests/journal-reporter.scenario.l2.test.ts))
- ALWAYS: the reporter is registered on a programmatically started Vitest run through the Node API, not selected by a `--reporter` command flag, so the run exposes its lifecycle hooks to the reporter, and the same run registers the read recorder of `spx/41-test.enabler/21-typescript-test.enabler/32-journal-reporter.enabler/32-read-recorder.enabler` as a setup file in each test worker ([test](tests/journal-reporter.compliance.l1.test.ts), [test](tests/journal-reporter.scenario.l2.test.ts))

### Test.Scenario: multi-project setup files

- [multi-project-setup-files](tests/journal-reporter.scenario.l2.test.ts):
  - Given a product whose `vitest.config.ts` defines inline `test.projects` separating `l1` and `l2` test files
  - When the programmatic Vitest run starter executes tests across those projects
  - Then it injects `setupFiles` (`read-recorder-setup.ts`) and `workerEnv` (`READ_RECORDER_VITEST_ENTRY_ENV`) into every resolved project before `start()` so the read recorder executes in every project's workers and records runtime read paths for every executed test module
