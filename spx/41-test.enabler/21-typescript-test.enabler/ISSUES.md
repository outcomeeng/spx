# Issues: TypeScript Test Runner

## The exclusion-flag mapping draws one sampled node-path pair

The mapping "Config-driven exclusion flag generation: an excluded node path `{segment}` maps to vitest flag `--exclude=spx/{segment}/**`" links `tests/typescript-test.mapping.l1.test.ts`. Its case `maps excluded node %s to the independent CLI flag oracle` in `tests/typescript-test.mapping.l1.test.ts` exercises the node paths of one pair sampled from `TYPESCRIPT_RUNNER_TEST_GENERATOR.nodePathPair()`, an open generated domain. A mapping declares a correspondence over a complete finite source-owned domain; a correspondence over an open node-segment domain is a property-type quantifier. A test-evidence audit reported this as a warning (mapping domain not finite). The expected flag is built independently by `oracleTypescriptExcludeFlag`, so oracle independence holds for this case. This is older text.

**Impact:** The evidence samples a few members of an open domain under an assertion type whose quantifier is a finite set, so the assertion type does not match the quantifier the mapping states.

**Scope:** The exclusion-flag mapping and its case in `tests/typescript-test.mapping.l1.test.ts`; the file-pattern mappings in the same file are unaffected.

**Settlement condition:** the correspondence is held by evidence of the assertion type its quantifier names, and this node's tests and its test-evidence audit pass.

## Changed-scope selection aborts on an import of a JSON module

`relatedTestPaths` in `src/test/languages/typescript.ts` expands every import specifier that carries no TypeScript source extension into the specifier itself, the specifier with each TypeScript source extension appended, and its index candidates (`expandedImportCandidates`). An import of `./child.json` therefore yields candidates such as `child.json/index.ts`. `readCandidateModule` and `readCandidateTest` treat only `ENOENT` as a missing candidate (`NOT_FOUND_ERROR_CODE`). Reading a path below a regular file fails with `ENOTDIR`, which they rethrow.

**Impact:** `spx test --changed` aborts before any test runs whenever a test in the changed scope imports a JSON module, for example `ENOTDIR: not a directory, open '.../testing/fixtures/verify/audit/child.json/index.ts'`. A Changeset can then verify its changed scope only by removing the JSON import.

**Scope:** the two candidate readers in `src/test/languages/typescript.ts`. Full runs, which select no related tests, are unaffected.

**Settlement condition:** a candidate path that cannot name a file, because a component of it is a regular file, reads as a missing candidate, and a changed-scope run over a test that imports a JSON module selects that test. This node's tests cover the case, and its test-evidence audit passes.

## Multi-project exclusion depends on an unnamed product plugin and unexercised `configureVitest` hook

The scenario `multi-project-exclusion-propagation` in `typescript-test.md` states a product whose `vitest.config.ts` declares inline `test.projects` separating `l1` and `l2` test files and expects invocation-time `--exclude=spx/{node}/**` flags to exclude the node across every inline project. Vitest does not propagate CLI `--exclude` patterns into inline projects on its own; `tests/typescript-test.scenario.l2.test.ts` passes only because its fixture `vitest.config.ts` embeds a custom `spx:propagate-cli-excludes` plugin with a `configureVitest` hook that the scenario's Given does not name. In this repository's real `vitest.config.ts`, `tests/typescript-test.compliance.l1.test.ts` checks only that a plugin named `spx:propagate-cli-excludes` is registered and calls the exported `propagateProjectExcludes` helper directly, without invoking the plugin's `configureVitest` hook.

**Impact:** A product matching the scenario's Given without that plugin does not exclude inline-project test files, and emptying `configureVitest` in the real `vitest.config.ts` passes every test in this node.

**Scope:** `tests/typescript-test.scenario.l2.test.ts`, `tests/typescript-test.compliance.l1.test.ts`, `vitest.config.ts`, and `multi-project-exclusion-propagation` in `typescript-test.md`.

**Settlement condition:** either the adapter propagates exclusions across inline projects without requiring a product-side plugin or the spec names the required plugin contract, and a test invokes the real `vitest.config.ts` plugin's `configureVitest` hook so an empty hook fails.
