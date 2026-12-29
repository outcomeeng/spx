# Issues: TypeScript Test Runner

## The missing-import scenario is backed by a test-failure fixture

The scenario "Given a TypeScript test imports a module that does not exist, when vitest runs against that file without exclusion, then vitest exits non-zero" links `tests/typescript-test.scenario.l2.test.ts`. The case that runs real Vitest against a failing product in `registerTypescriptRunnerScenarioL2Tests` (`testing/harnesses/testing/typescript-runner.ts`) writes `VITEST_FIXTURE.FAILING`, a test file whose assertion fails, and asserts a non-zero exit code. No fixture imports a module that does not exist.

**Impact:** The assertion fixture exercises a failing test, not an unresolvable import, so the evidence does not distinguish the claimed missing-import condition from any other cause of a non-zero exit.

**Scope:** One scenario of this node; the per-path verdict scenarios added beside it observe the Vitest report and leave this case unchanged.

**Resolution:** add a fixture whose test file imports a nonexistent module, run it through the same real-Vitest path, and observe the failure the import produces beyond the exit code, so the case fails when the exit code is non-zero for another reason, then re-run this node's tests and its test-evidence audit.

## The exclusion-flag mapping draws one sampled node-path pair

The mapping "Config-driven exclusion flag generation: an excluded node path `{segment}` maps to vitest flag `--exclude=spx/{segment}/**`" links `tests/typescript-test.mapping.l1.test.ts`. Its case `maps excluded node %s to the independent CLI flag oracle` in `registerTypescriptRunnerMappingTests` (`testing/harnesses/testing/typescript-runner.ts`) exercises the node paths of one pair sampled from `TYPESCRIPT_RUNNER_TEST_GENERATOR.nodePathPair()`, an open generated domain. A mapping declares a correspondence over a complete finite source-owned domain; a correspondence over an open node-segment domain is a property-type quantifier. A test-evidence audit reported this as a warning (mapping domain not finite). The expected flag is built independently by `oracleTypescriptExcludeFlag`, so oracle independence holds for this case. This is older text.

**Impact:** The evidence samples a few members of an open domain under an assertion type whose quantifier is a finite set, so the assertion type does not match the quantifier the mapping states.

**Scope:** The exclusion-flag mapping and its case in `registerTypescriptRunnerMappingTests`; the file-pattern mappings in the same file are unaffected.

**Settlement condition:** the correspondence is held by evidence of the assertion type its quantifier names, and this node's tests and its test-evidence audit pass.

## Changed-scope selection aborts on an import of a JSON module

`relatedTestPaths` in `src/test/languages/typescript.ts` expands every import specifier that carries no TypeScript source extension into the specifier itself, the specifier with each TypeScript source extension appended, and its index candidates (`expandedImportCandidates`). An import of `./child.json` therefore yields candidates such as `child.json/index.ts`. `readCandidateModule` and `readCandidateTest` treat only `ENOENT` as a missing candidate (`NOT_FOUND_ERROR_CODE`). Reading a path below a regular file fails with `ENOTDIR`, which they rethrow.

**Impact:** `spx test --changed` aborts before any test runs whenever a test in the changed scope imports a JSON module, for example `ENOTDIR: not a directory, open '.../testing/fixtures/verify/audit/child.json/index.ts'`. A Changeset can then verify its changed scope only by removing the JSON import.

**Scope:** the two candidate readers in `src/test/languages/typescript.ts`. Full runs, which select no related tests, are unaffected.

**Settlement condition:** a candidate path that cannot name a file, because a component of it is a regular file, reads as a missing candidate, and a changed-scope run over a test that imports a JSON module selects that test. This node's tests cover the case, and its test-evidence audit passes.
