# TypeScript Test

PROVIDES the TypeScript Vitest runner adapter for TypeScript test files in `spx/**/tests/` — a CLI-flag run and a journal-streaming run that hosts the reporter of `spx/41-test.enabler/21-typescript-test.enabler/32-journal-reporter.enabler`
SO THAT `spx test` and `spx test passing`, and the spx-driven verification executor of `spx/34-verification.enabler/43-execute.enabler` that drives this product's TypeScript test runner through the testing registry,
CAN execute this product's TypeScript tests with exclusion flags derived from `spx.config.{toml,json,yaml}` without modifying `vitest.config.ts`, `tsconfig.json`, or `package.json`, and drive per-module scope and per-failing-case evidence into an injected sink without naming Vitest or TypeScript

## Assertions

### Scenarios

- Given a product directory reached through a symbolic link and a Vitest JSON report whose entries name the resolved product directory joined with the supplied test path, when the typescript-testing runner completes, then the returned runner outcome reports the verdict of that entry for the supplied path ([test](tests/typescript-test.scenario.l1.test.ts))
- Given a CLI-flag run over one failing and one passing TypeScript test file, when the typescript-testing runner completes, then the returned runner outcome reports `failed` for the failing path and `passed` for the passing path ([test](tests/typescript-test.scenario.l1.test.ts), [test](tests/typescript-test.scenario.l2.test.ts))
- Given a CLI-flag run over two TypeScript test files whose Vitest JSON report omits one, when the typescript-testing runner completes, then the returned runner outcome reports `not-run` for the omitted path ([test](tests/typescript-test.scenario.l1.test.ts))
- Given a CLI-flag run whose Vitest JSON report is missing or unreadable, when the typescript-testing runner completes, then the returned runner outcome carries no path verdicts and a non-zero exit code ([test](tests/typescript-test.scenario.l1.test.ts))
- Given TypeScript test files in `spx/**/tests/*.test.ts`, when the typescript-testing runner is invoked with a list of paths, then vitest executes against those paths and exits zero for passing tests ([test](tests/typescript-test.scenario.l2.test.ts))
- Given an excluded node path in `spx.config.{toml,json,yaml}`, when `spx test passing` runs, then vitest is invoked with `--exclude=spx/{node}/**` for that node ([test](tests/typescript-test.scenario.l1.test.ts))
- Given a TypeScript test imports a module that does not exist, when vitest runs against that file without exclusion, then vitest exits non-zero ([test](tests/typescript-test.scenario.l2.test.ts))
- Given a product where language detection reports TypeScript absent, when `spx test` runs, then vitest is not invoked ([test](tests/typescript-test.scenario.l1.test.ts))

### Mappings

- TypeScript test file patterns: `*.test.ts` and `*.test.tsx` — any file matching these patterns under `spx/**/tests/` is a vitest target ([test](tests/typescript-test.mapping.l1.test.ts))
- Config-driven exclusion flag generation: an excluded node path `{segment}` maps to vitest flag `--exclude=spx/{segment}/**` ([test](tests/typescript-test.mapping.l1.test.ts))
- TypeScript shard stratum classification: exposed through the testing registry descriptor so sharding stays language-agnostic — `*.l1.test.ts` / `*.l1.test.tsx` map to stratum `l1`, `*.l2.test.ts` / `*.l2.test.tsx` map to stratum `l2`, and all other matching TypeScript test files (including unlevelled `*.test.ts` and `*.test.tsx`) map to stratum `default` ([test](tests/typescript-test.mapping.l1.test.ts))

### Compliance

- NEVER: a supplied test path takes the verdict of a reported file whose path ends with that test path but is not the product directory, as supplied or resolved through the filesystem's real path, joined with it ([test](tests/typescript-test.compliance.l1.test.ts))
- NEVER: a path verdict derives from the exit code of the Vitest process that covered the path — the Vitest JSON report states it ([test](tests/typescript-test.compliance.l1.test.ts))
- ALWAYS: Vitest invocation is gated on the TypeScript testing descriptor's detection result ([test](tests/typescript-test.compliance.l1.test.ts))
- ALWAYS: one related-test request for several changed files selects every candidate test that reaches at least one of them and no other, and reports, for each selected test, the exact changed files it reaches; a test reaches a file when a static import or re-export in it, or in a module of the product's source roots that it reaches, can resolve to that path, whether or not the file still exists; the result for a test depends neither on the other changed files nor on the other candidates, modules that import each other included ([test](tests/typescript-test.compliance.l1.test.ts))
- NEVER: one related-test request reads a module more than once, reads a module that no candidate test reaches, or reads other modules for several changed files together than for one of them alone ([test](tests/typescript-test.compliance.l1.test.ts))
- ALWAYS: a related-test request reports each selected candidate once in the order of its first appearance among the candidates, even when the request repeats it, and names each reached changed file once for each test, and once in the list of all reached files; a candidate that is missing or is no TypeScript test is left out ([test](tests/typescript-test.compliance.l1.test.ts))
- ALWAYS: a related-test request for a product without TypeScript, or without changed files, has an empty result and reads no file ([test](tests/typescript-test.compliance.l1.test.ts))
- ALWAYS: a read of a candidate test or an imported module during a related-test request that fails for another reason than a missing file fails the request with the error of that read ([test](tests/typescript-test.compliance.l1.test.ts))
- ALWAYS: the TypeScript testing descriptor exposes a journal-streaming run alongside its CLI-flag run — a programmatic Vitest run hosting the reporter of `spx/41-test.enabler/21-typescript-test.enabler/32-journal-reporter.enabler` — enumerated through the testing registry per [`spx/19-language-registration.adr.md`](spx/19-language-registration.adr.md) and gated on the descriptor's detection result so an absent language yields a gated-out run with no Vitest invoked, so a language-neutral consumer drives per-module scope and per-failing-case evidence into an injected sink without naming Vitest or TypeScript ([test](tests/typescript-test.compliance.l1.test.ts), [test](tests/typescript-test.scenario.l2.test.ts))
- ALWAYS: the journal-streaming run resolves the Vitest Node API against the product directory under test and imports the resolved module, so the run starts the Vitest that product selected ([test](tests/vitest-resolution.compliance.l1.test.ts))
- ALWAYS: an unresolvable Vitest Node API surfaces as a runner outcome naming the product directory searched, so a product without the runner is distinguishable from a run that started and failed ([test](tests/vitest-resolution.compliance.l1.test.ts))
- NEVER: this adapter's own package declares Vitest a runtime dependency to satisfy the journal-streaming run — the runner belongs to the product under test ([test](tests/vitest-resolution.compliance.l1.test.ts))
- ALWAYS: TypeScript runner command construction, explicit test-file arguments, exclusion arguments, and tool invocation stay inside the selected TypeScript adapter per [`spx/41-test.enabler/11-test-runner-environments.pdr.md`](spx/41-test.enabler/11-test-runner-environments.pdr.md) ([audit])
- NEVER: write vitest configuration into `vitest.config.ts`, `tsconfig.json`, or `package.json` — exclusion flags pass at invocation time ([audit])

### Test.Scenario: multi-project exclusion

- [multi-project-exclusion-propagation](tests/typescript-test.scenario.l2.test.ts):
  - Given a product whose `vitest.config.ts` declares inline `test.projects` separating `l1` and `l2` test files and an excluded node path in `spx.config.{toml,json,yaml}`
  - When `typescriptTestingLanguage.runTests` (without pre-filtering the excluded node out of `testPaths`) and `spx test passing` run with invocation-time `--exclude=spx/{node}/**` flags
  - Then Vitest executes zero test files under the excluded node across every inline project while `vitest.config.ts` holds no static node exclusion list

### Test.Compliance: bounded multi-project pools

- [vitest-pool-and-worker-bounds](tests/typescript-test.compliance.l1.test.ts): ALWAYS: this product's `vitest.config.ts` declares inline `test.projects` (`extends: true`) isolating `l1` (`spx/**/*.l1.test.ts`, `sequence.groupOrder: 0`, bounded `maxWorkers`, `pool: "threads"` with capped `pool: "forks"` fallback only if a `threads` incompatibility cannot be isolated) from `l2` (`spx/**/*.l2.test.ts`, `sequence.groupOrder: 1`, `pool: "forks"`, `maxWorkers <= 3`) so L1 and L2 never contend simultaneously and full runs bound host load
- [vitest-ci-worker-tuning](tests/typescript-test.compliance.l1.test.ts): ALWAYS: this product's `vitest.config.ts` derives project `maxWorkers` from `CI === "true"` alone — setting `l1` to `Math.max(1, cpus)` and `l2` to `Math.min(2, Math.max(1, Math.floor(cpus / 2)))` when `CI === "true"`, and preserving the local host caps (`l1`: `Math.max(2, Math.floor(cpus / 2))`, `l2`: `Math.min(2, Math.max(1, Math.floor(cpus / 4)))`) whenever `CI !== "true"` — so CI runners utilize available cores while local runs keep host load bounded
