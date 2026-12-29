# Issues: TypeScript Test Runner

## Linked tests delegate their assertion flow to harness suites

`tests/typescript-test.scenario.l1.test.ts`, `tests/typescript-test.scenario.l2.test.ts`, `tests/typescript-test.mapping.l1.test.ts`, `tests/typescript-test.compliance.l1.test.ts`, and `tests/typescript-test.compliance.l2.test.ts` each call `registerHarnessTestCases` over cases collected from `testing/harnesses/testing/typescript-runner.ts`, so the `describe`/`it`/`expect` flow for the assertions those cases cover lives in the harness. A test-evidence audit of this node rejects each of those assertions on predicate ownership. The per-path verdict cases in `tests/typescript-test.scenario.l1.test.ts`, `tests/typescript-test.compliance.l1.test.ts`, and `tests/typescript-test-verdicts.scenario.l2.test.ts` own their predicates in the executed test file.

**Scope:** one instance of the product-wide shape recorded in [`spx/ISSUES.md`](spx/ISSUES.md) under "Test assertion flow lives in harnesses instead of executed test files"; unwinding it is that entry's work, one owning subtree at a time, and does not belong to a changeset that leaves the delegating cases untouched.

**Resolution:** move each registered suite's body into the linked test file, leaving the temporary-product and recording-runner setup and the fixture writers in the harness as setup and observation, then re-run this node's tests and its test-evidence audit.

## The missing-import scenario is backed by a test-failure fixture

The scenario "Given a TypeScript test imports a module that does not exist, when vitest runs against that file without exclusion, then vitest exits non-zero" links `tests/typescript-test.scenario.l2.test.ts`. The case that runs real Vitest against a failing product in `registerTypescriptRunnerScenarioL2Tests` (`testing/harnesses/testing/typescript-runner.ts`) writes `VITEST_FIXTURE.FAILING`, a test file whose assertion fails, and asserts a non-zero exit code. No fixture imports a module that does not exist.

**Impact:** The assertion fixture exercises a failing test, not an unresolvable import, so the evidence does not distinguish the claimed missing-import condition from any other cause of a non-zero exit.

**Scope:** One scenario of this node; the per-path verdict scenarios added beside it observe the Vitest report and leave this case unchanged.

**Resolution:** add a fixture whose test file imports a nonexistent module, run it through the same real-Vitest path, and observe the failure the import produces beyond the exit code, so the case fails when the exit code is non-zero for another reason, then re-run this node's tests and its test-evidence audit.

## The file-pattern mapping compares the descriptor against the production constant

The mapping "TypeScript test file patterns: `*.test.ts` and `*.test.tsx`" links `tests/typescript-test.mapping.l1.test.ts`. Its case `declares every spec-defined TypeScript test-file pattern` in `registerTypescriptRunnerMappingTests` (`testing/harnesses/testing/typescript-runner.ts`) asserts that `typescriptTestingLanguage.testFilePatterns` equals `TYPESCRIPT_TEST_FILE_PATTERNS`, the constant the descriptor is built from, and the parameterized cases iterate that same constant.

**Impact:** The expected values come from the implementation under test, so a change to the constant changes the descriptor and the expectation together and the mapping cannot fail when the patterns drift from the spec's `*.test.ts` and `*.test.tsx`.

**Scope:** The two mapping cases that read `TYPESCRIPT_TEST_FILE_PATTERNS`; the exclusion-flag mapping in the same file is unaffected.

**Resolution:** state the two spec-declared patterns as the test's independent expected values and assert the descriptor and the routing against them, then re-run this node's tests and its test-evidence audit.

## The test file selects the property run-count class

`tests/typescript-test.compliance.l1.test.ts` passes `{ level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL }` to `assertProperty` in three properties: `maps a TypeScript path to passed from the Vitest report despite a non-zero process exit` (line 76), `reports not-run for a supplied path whose only matching report entry is a file whose path ends with it` (line 110), and `reports the verdict of the entry for the supplied path when a file whose path ends with it is reported first` (line 129). `PROPERTY_CLASSIFICATION.SMALL_L1` in `testing/harnesses/property/property.ts` names that exact pair, so the test file selects the run-count class where the property harness owns the classification. A test-evidence audit reported this as a warning (test-owned configuration), not a rejection. The call sites are text the Change that added the exact-path compliance case and the per-path verdict assertions wrote.

**Impact:** A change to the run-count class of linked property evidence requires editing each call site in the test file, and the file can drift from the classification the harness defines.

**Scope:** The three `assertProperty` calls in `tests/typescript-test.compliance.l1.test.ts`.

**Settlement condition:** the property calls in `tests/typescript-test.compliance.l1.test.ts` take their classification from `PROPERTY_CLASSIFICATION`, and this node's tests and its test-evidence audit pass.

## The exclusion-flag mapping draws one sampled node-path pair

The mapping "Config-driven exclusion flag generation: an excluded node path `{segment}` maps to vitest flag `--exclude=spx/{segment}/**`" links `tests/typescript-test.mapping.l1.test.ts`. Its case `maps excluded node %s to the independent CLI flag oracle` in `registerTypescriptRunnerMappingTests` (`testing/harnesses/testing/typescript-runner.ts`) exercises the node paths of one pair sampled from `TYPESCRIPT_RUNNER_TEST_GENERATOR.nodePathPair()`, an open generated domain. A mapping declares a correspondence over a complete finite source-owned domain; a correspondence over an open node-segment domain is a property-type quantifier. A test-evidence audit reported this as a warning (mapping domain not finite). The expected flag is built independently by `oracleTypescriptExcludeFlag`, so oracle independence holds for this case. This is older text.

**Impact:** The evidence samples a few members of an open domain under an assertion type whose quantifier is a finite set, so the assertion type does not match the quantifier the mapping states.

**Scope:** The exclusion-flag mapping and its case in `registerTypescriptRunnerMappingTests`; the file-pattern mappings in the same file are unaffected.

**Settlement condition:** the correspondence is held by evidence of the assertion type its quantifier names, and this node's tests and its test-evidence audit pass.

## Changed-scope selection aborts on an import of a JSON module

`relatedTestPaths` in `src/test/languages/typescript.ts` expands every import specifier that carries no TypeScript source extension into the specifier itself, the specifier with each TypeScript source extension appended, and its index candidates (`expandedImportCandidates`). An import of `../contracts/journal-event.schema.json` therefore yields candidates such as `journal-event.schema.json/index.ts`. `readModule` treats only `ENOENT` as a missing candidate (`NOT_FOUND_ERROR_CODE`). Reading a path below a regular file fails with `ENOTDIR`, which `readModule` rethrows.

**Impact:** `spx test --changed` aborts before any test runs whenever a test in the changed scope imports a JSON module — for example `spx/15-agent-run-journal.enabler/tests/agent-run-journal.conformance.l1.test.ts` importing `../contracts/journal-event.schema.json`, which fails with `ENOTDIR: not a directory, open '.../spx/15-agent-run-journal.enabler/contracts/journal-event.schema.json/index.ts'`. A Changeset can then verify its changed scope only by removing the JSON import.

**Scope:** `readModule` in `src/test/languages/typescript.ts`. Full runs, which select no related tests, are unaffected.

**Settlement condition:** a candidate path that cannot name a file, because a component of it is a regular file, reads as a missing candidate, and a changed-scope run over a test that imports a JSON module selects that test. This node's tests cover the case, and its test-evidence audit passes.

## Related-test compliance tests have no Assertions in `typescript-test.md`

`tests/typescript-test.compliance.l1.test.ts` exercises seven related-test compliance cases (the `related tests of several changed files` and `result of a related-test request` suites) proving three rules that `typescript-test.md` does not state: one related-test request selects every candidate test reaching a changed file and reports the changed files each reaches independently of other changed files or candidate tests (cyclic imports included); each module is read at most once per request and the same modules are read for several changed files together as for one alone; and a request reports each matching candidate once in candidate order (even when repeated), skips missing and non-test candidates, names each reached changed file once across the request, returns an empty result reading nothing when TypeScript is absent or no changed files are supplied, and fails naming the path on a non-`ENOENT` read error of either a candidate test file or an imported module.

**Evidence:** CI review `2026-12-29_09-32-27-644-91ddba260bce` on `0189b0994d5ee8cc2b3beeb526a7b0454a0f7654` (`DEBT`, `seq 207`). `typescript-test.md` still stands in the 3.2 form, and a Change that touches it must move the Node whole into the 4.0 form, so `outcomeeng/changes#2036` kept `Frame: none` and left `typescript-test.md` untouched.

**Impact:** the seven related-test cases in `tests/typescript-test.compliance.l1.test.ts` exercise behavior with no declared Assertion in the Node's specification until the Node moves to the 4.0 form.

**Settlement condition:** [outcomeeng/changes#2093](https://github.com/outcomeeng/changes/issues/2093) states these related-test rules as Assertions in the 4.0 `typescript-test.spec.md` and links `tests/typescript-test.compliance.l1.test.ts` from them.
