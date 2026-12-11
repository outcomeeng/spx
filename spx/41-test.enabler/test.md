# Test

PROVIDES the `spx test` command and a registry-based per-node run surface — discovers test files by walking `spx/**/tests/`, groups them by file extension, dispatches each group to the supported runner adapter registered for that language, runs a single node's tests through the same registry on request, records last-run evidence for status reporting, reports a recorded passed run's verdicts in place of re-running identical selection and inputs, offers agent output capture without changing runner selection, and selects a focused subset of the suite from explicit caller operands
SO THAT developers, agents, and recorded-evidence consumers
CAN run spec-tree tests with a single command, honor configured passing-scope exclusions declared in `spx.config.{toml,json,yaml}`, obtain a node's pass/fail outcome through the multi-language registry without naming a runner, read recorded status without re-running tests, receive a repeat request's recorded result without a runner invocation, run only the tests for a named node or file through the same dispatch pipeline, and inspect failures through compact agent summaries and captured output artifacts

## Assertions

### Scenarios

- Given a terminal run with status `passed` covers every test file `spx test` selects with a `passed` verdict for each, its four staleness digests and head commit equal the current values, git identity resolves for both the run and the checkout, and the worktree holds no staged, unstaged, or untracked git-visible change, when `spx test` runs, then it invokes no runner and reports that run's verdicts as its result ([test](tests/recorded-run-reuse.scenario.l1.test.ts))
- Given `spx test` reports a result taken from a recorded run, then the report names that run ([test](tests/recorded-run-reuse.scenario.l1.test.ts))
- Given the command API requires execution of the selection while a recorded run satisfies it, when `spx test` runs, then it dispatches the selection and records a new run ([test](tests/recorded-run-reuse.scenario.l1.test.ts))
- Given `spx test --agent` selects files a recorded run satisfies, when it runs, then it reports the reused result in its compact summary and invokes no runner ([test](tests/recorded-run-reuse.scenario.l1.test.ts))
- Given a test file appears in the spec tree after a request began reading its recorded runs, when `spx test` runs, then a dispatch covers only the files the request selected before the file appeared, and a reused result reports only those files ([test](tests/recorded-run-reuse.scenario.l1.test.ts))
- Given a spec tree with tests in multiple languages, when `spx test` runs, then each language's testing enabler is invoked on the files matching its registered extension pattern ([test](tests/test.scenario.l1.test.ts))
- Given `spx.config.{toml,json,yaml}` excludes a node path from the passing test scope, when `spx test passing` runs, then test files under that node are filtered out before any runner invocation ([test](tests/execution-recording.scenario.l1.test.ts))
- Given `spx.config.{toml,json,yaml}` excludes a node path from the passing test scope, when `spx test` runs without `passing`, then test files under that node are still invoked ([test](tests/execution-recording.scenario.l1.test.ts))
- Given a passing-scope exclusion that is not a full product-root path (a bare node path), when `spx test passing` runs, then it matches no discovered file and excludes nothing ([test](tests/execution-recording.scenario.l1.test.ts))
- Given a passing scope that excludes a node path, when the test dispatch applies that scope, then files under that node are filtered out before runner invocation while files outside it are dispatched, and with no scope supplied every discovered file is dispatched ([test](tests/test.scenario.l1.test.ts))
- Given a run in which one test file fails and another passes, when `spx test` records the run, then the recorded run holds `failed` for the first file and `passed` for the second ([test](tests/execution-recording.scenario.l1.test.ts))
- Given `spx test` dispatches test files, then it records last-run evidence covering the dispatched files for fast status reporting ([test](tests/execution-recording.scenario.l1.test.ts))
- Given a testing language descriptor declares a root product input path or a covered-path-derived product input path, when `spx test` records a run before and after that path appears or changes, then the recorded product input digest changes ([test](tests/execution-recording.scenario.l1.test.ts))
- Given `spx test --changed --staged` records a run while the worktree product input differs from the staged product input, then the recorded product input digest reflects the staged snapshot ([test](tests/execution-recording.scenario.l1.test.ts))
- Given `spx test` records a run before and after a covered test file's content changes, when staleness is checked against recomputed current inputs, then the first recorded run is stale and the second recorded run is fresh ([test](tests/execution-recording.scenario.l1.test.ts))
- Given `spx test` has recorded valid last-run evidence, when a status command reads that evidence, then the status output reports observed results and staleness without invoking a test runner ([audit])
- Given a caller requests one node's outcome through the registry-based per-node run, when matching tests exist, then that node's tests execute through the registered runner for each matching extension and fresh last-run evidence is recorded ([test](tests/execution-recording.scenario.l1.test.ts))
- Given test files whose extension does not match any registered testing enabler, when `spx test` runs, then those files are reported, skipped, and make the command fail ([test](tests/test.scenario.l1.test.ts))
- Given a file co-located under a node's `tests/` directory whose extension a registered language owns but whose name does not match that language's test-file pattern, when `spx test` runs, then the file is reported as unmatched and makes the command fail while the directory's matching test files still dispatch to their runner ([test](tests/test.scenario.l1.test.ts))
- Given one dispatched runner exits non-zero while another exits zero, when `spx test` completes, then the command exits non-zero ([test](tests/test.scenario.l1.test.ts))
- Given every selected test file matches a registered language whose runner is gated out by language detection, when `spx test` runs, then no runner is invoked and the command exits non-zero ([test](tests/test.scenario.l1.test.ts))
- Given an unresolved changed-source report accompanies an otherwise passing targeted run, when `spx test` aggregates dispatch results, then the report remains available and the command exits zero ([test](tests/test.scenario.l1.test.ts))
- Given an unresolved changed-source report accompanies an otherwise passing CLI run, when `spx test` reports the result, then stderr names the unresolved source and the command exits zero ([test](tests/test.scenario.l1.test.ts))
- Given product input changes select the recursive full tree and changed source files remain unresolved, when `spx test` reports the result, then unresolved changed-source diagnostics are suppressed because every spec-tree test is already selected ([test](tests/test.scenario.l1.test.ts))
- Given `spx test --changed --staged` runs while the worktree config differs from the index, then it resolves testing config from the staged snapshot ([test](tests/test.scenario.l1.test.ts))
- Given `spx test --changed --staged` runs while a staged changed path has additional worktree edits, an unstaged/untracked test file falls under an explicit selected target, or a product-input change selects the recursive root while a spec-tree test file is dirty, then it rejects before runner execution; unrelated dirty files outside the selected execution scope do not prevent runner execution ([test](tests/test.scenario.l1.test.ts))
- Given `spx test --changed` runs through the command entrypoint, when related-test dependencies are absent, then the command rejects before changed-set planning runs ([test](tests/test.scenario.l1.test.ts))
- Given selected registered-language test groups include a runner gated out by language detection, when `spx test` runs in operator mode, then the command reports the skipped runner group and selected files even when another selected runner makes the aggregate exit code zero ([test](tests/test.scenario.l1.test.ts))

### Mappings

- Given a recorded run that is `failed`, `interrupted`, incomplete or stale, or a selection that no single recorded run covers, when `spx test` runs, then it dispatches its selection ([test](tests/recorded-run-reuse.mapping.l1.test.ts))
- Each language provides its supported test runner adapter via a leaf enabler child registered per [`spx/19-language-registration.adr.md`](spx/19-language-registration.adr.md) and [`spx/41-test.enabler/11-test-runner-environments.pdr.md`](spx/41-test.enabler/11-test-runner-environments.pdr.md) ([test](tests/test.mapping.l1.test.ts))
- Extension-based dispatch: test files route to the testing enabler whose registered extension pattern matches ([test](tests/test.mapping.l1.test.ts))

### Properties

- The testing registry exposes one language-neutral evidence contract that maps each recorded result to its evidence reference, its verdict and, when the adapter supplies them, the paths it read ([test](tests/evidence-contract.property.l1.test.ts))
- Test discovery is deterministic: the same spec tree structure always produces the same set of test files grouped by runner ([test](tests/test.property.l1.test.ts))
- Exit code aggregation: `spx test` exits non-zero if any dispatched runner exits non-zero, any selected test file matches no registered runner, any target operand resolves to no discovered test file, or every selected registered-language runner is gated out by language detection, zero otherwise ([test](tests/test.property.l1.test.ts))
- Last-run state is evidence, not product truth: deleting the state never changes which tests are in passing scope, only whether fast status has cached observations available ([audit])

### Compliance

- ALWAYS: each registered adapter declares whether it supplies read paths, and the status fold names no language ([test](tests/test.compliance.l1.test.ts))
- ALWAYS: `spx test passing` reads passing-scope exclusions through the config descriptor system for `spx.config.{toml,json,yaml}` — no duplicate parsing logic ([audit])
- ALWAYS: persisted testing state records observed runner results, timestamps, input path sets, input content digests, and staleness metadata; config remains the source for passing-scope policy ([audit])
- ALWAYS: the testing config digest is computed from config-owned canonical descriptor JSON for the resolved testing config descriptor section after defaults are applied per [`spx/16-config.enabler/21-descriptor-registration.adr.md`](spx/16-config.enabler/21-descriptor-registration.adr.md); unrelated descriptor sections and raw file formatting do not affect testing state staleness ([audit])
- ALWAYS: runner invocation is gated on language presence per [`spx/19-language-registration.adr.md`](spx/19-language-registration.adr.md) ([audit])
- ALWAYS: the registry-based per-node run reaches each language only through the testing registry per [`spx/19-language-registration.adr.md`](spx/19-language-registration.adr.md), and records fresh last-run evidence when it executes ([audit])
- ALWAYS: supported runners are declared explicitly per language, and unsupported language or runner selections fail with a diagnostic naming the unsupported selection per [`spx/41-test.enabler/11-test-runner-environments.pdr.md`](spx/41-test.enabler/11-test-runner-environments.pdr.md) ([audit])
- NEVER: write to product configuration files (`pyproject.toml`, `package.json`, `tsconfig.json`, `vitest.config.ts`) — exclusion applies via runner flags at invocation time ([audit])
- NEVER: infer runner identity from the selected output environment; environment selection changes output handling and reporting only per [`spx/41-test.enabler/11-test-runner-environments.pdr.md`](spx/41-test.enabler/11-test-runner-environments.pdr.md) ([audit])
- NEVER: infer passing scope from persisted last-run state — state accelerates reporting but does not decide policy ([audit])

### Test.Scenario: real boundary

- agrees-with-built-cli ([test](tests/test.scenario.l2.test.ts)):
  - Given a product with one passing TypeScript test file, once in the in-memory file tree with the recording process runner and once as a temporary product that the built CLI runs in
  - When `spx test` runs over each
  - Then both run exactly that file, and both exit zero
