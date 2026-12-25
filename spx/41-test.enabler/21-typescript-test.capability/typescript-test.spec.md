---
id: 01a2ad8a-7ca0-7dd5-9c13-5afe779d604b
---

# TypeScript Test

PROVIDES the TypeScript Vitest runner adapter for TypeScript test files in `spx/**/tests/` — a CLI-flag run and a journal-streaming run that hosts the reporter of `spx/41-test.enabler/21-typescript-test.capability/32-journal-reporter.enabler` — and the resolution of changed files to the tests that reach them
SO THAT `spx test`, `spx test --changed` and `spx test passing`, the release product context, and the spx-driven verification executor of `spx/34-verification.enabler/43-execute.enabler` that drives this product's TypeScript test runner through the testing registry,
CAN execute this product's TypeScript tests with exclusion flags derived from `spx.config.{toml,json,yaml}` without modifying `vitest.config.ts`, `tsconfig.json`, or `package.json`, find for each test the changed files it reaches, and drive per-module scope and per-failing-case evidence into an injected sink without naming Vitest or TypeScript

## Assertions

### Test.Scenario: path verdicts

- [symlinked-product-directory](tests/typescript-test.scenario.l1.test.ts):
  - Given a product directory reached through a symbolic link and a Vitest JSON report whose entries name the resolved product directory joined with the supplied test path
  - When the typescript-testing runner completes
  - Then the returned runner outcome reports the verdict of that entry for the supplied path
- [failing-and-passing-path](tests/typescript-test.scenario.l1.test.ts):
  - Given a CLI-flag run over one failing and one passing TypeScript test file
  - When the typescript-testing runner completes
  - Then the returned runner outcome reports `failed` for the failing path and `passed` for the passing path
- [omitted-path-not-run](tests/typescript-test.scenario.l1.test.ts):
  - Given a CLI-flag run over two TypeScript test files whose Vitest JSON report omits one
  - When the typescript-testing runner completes
  - Then the returned runner outcome reports `not-run` for the omitted path
- [unreadable-report](tests/typescript-test.scenario.l1.test.ts):
  - Given a CLI-flag run whose Vitest JSON report is missing or unreadable
  - When the typescript-testing runner completes
  - Then the returned runner outcome carries no path verdicts and a non-zero exit code

### Test.Scenario: invocation

- [passing-run-exclusion](tests/typescript-test.scenario.l1.test.ts):
  - Given an excluded node path in `spx.config.{toml,json,yaml}`
  - When `spx test passing` runs
  - Then vitest is invoked with `--exclude=spx/{node}/**` for that node
- [typescript-absent](tests/typescript-test.scenario.l1.test.ts):
  - Given a product where language detection reports TypeScript absent
  - When `spx test` runs
  - Then vitest is not invoked

### Test.Scenario: real Vitest

- [listed-paths-executed](tests/typescript-test.scenario.l2.test.ts):
  - Given TypeScript test files in `spx/**/tests/*.test.ts`
  - When the typescript-testing runner is invoked with a list of paths
  - Then vitest executes against those paths and exits zero for passing tests
- [missing-import-fails](tests/typescript-test.scenario.l2.test.ts):
  - Given a TypeScript test imports a module that does not exist
  - When vitest runs against that file without exclusion
  - Then vitest exits non-zero
- [real-path-verdicts](tests/typescript-test.scenario.l2.test.ts):
  - Given one failing and one passing TypeScript test file in a real product
  - When the CLI-flag run drives the installed Vitest over both
  - Then the returned runner outcome reports `failed` for the failing path and `passed` for the passing path
- [real-journal-run](tests/typescript-test.scenario.l2.test.ts):
  - Given a request that supplies an evidence sink and no Vitest starter
  - When the journal-streaming run drives the installed Vitest
  - Then per-module scope and per-failing-case evidence reach the sink

### Test.Mapping: [test-file-patterns](tests/typescript-test.mapping.l1.test.ts)

A file under `spx/**/tests/` is a Vitest target when its name matches a TypeScript test-file pattern.

| Case          | File name            | Result        |
| ------------- | -------------------- | ------------- |
| ts-test-file  | matches `*.test.ts`  | Vitest target |
| tsx-test-file | matches `*.test.tsx` | Vitest target |

### Test.Mapping: [exclusion-flag](tests/typescript-test.mapping.l1.test.ts)

Each excluded node path that `spx.config.{toml,json,yaml}` names maps to one Vitest flag.

| Case          | Excluded node path | Vitest flag                  |
| ------------- | ------------------ | ---------------------------- |
| excluded-node | `{segment}`        | `--exclude=spx/{segment}/**` |

### Test.Mapping: [shard-stratum](tests/typescript-test.mapping.l1.test.ts)

Each TypeScript test file maps to one shard stratum, exposed through the testing registry descriptor so sharding stays language-agnostic.

| Case       | File name                                                                                  | Stratum   |
| ---------- | ------------------------------------------------------------------------------------------ | --------- |
| level-one  | `*.l1.test.ts` or `*.l1.test.tsx`                                                          | `l1`      |
| level-two  | `*.l2.test.ts` or `*.l2.test.tsx`                                                          | `l2`      |
| other-file | every other matching TypeScript test file, an unlevelled `*.test.ts` or `*.test.tsx` included | `default` |

### Test.Compliance: verdict source

- [exact-report-entry](tests/typescript-test.compliance.l1.test.ts): NEVER: a supplied test path takes the verdict of a reported file whose path ends with that test path but is not the product directory, as supplied or resolved through the filesystem's real path, joined with it.
- [verdict-from-report](tests/typescript-test.compliance.l1.test.ts): NEVER: a path verdict derives from the exit code of the Vitest process that covered the path — the Vitest JSON report states it.

### Test.Compliance: detection and journal-streaming run

- [detection-gates-vitest](tests/typescript-test.compliance.l1.test.ts): ALWAYS: Vitest invocation is gated on the TypeScript testing descriptor's detection result.
- [journal-streaming-run](tests/typescript-test.compliance.l1.test.ts): ALWAYS: the TypeScript testing descriptor exposes a journal-streaming run alongside its CLI-flag run — a programmatic Vitest run hosting the reporter of `spx/41-test.enabler/21-typescript-test.capability/32-journal-reporter.enabler` — enumerated through the testing registry per [`spx/19-language-registration.adr.md`](spx/19-language-registration.adr.md) and gated on the descriptor's detection result so an absent language yields a gated-out run with no Vitest invoked, so a language-neutral consumer drives per-module scope and per-failing-case evidence into an injected sink without naming Vitest or TypeScript.

### Test.Compliance: Vitest resolution

- [vitest-of-the-product](tests/vitest-resolution.compliance.l1.test.ts): ALWAYS: the journal-streaming run resolves the Vitest Node API against the product directory under test and imports the resolved module, so the run starts the Vitest that product selected.
- [unresolvable-vitest-named](tests/vitest-resolution.compliance.l1.test.ts): ALWAYS: an unresolvable Vitest Node API surfaces as a runner outcome naming the product directory searched, so a product without the runner is distinguishable from a run that started and failed.
- [no-vitest-dependency](tests/vitest-resolution.compliance.l1.test.ts): NEVER: this adapter's own package declares Vitest a runtime dependency to satisfy the journal-streaming run — the runner belongs to the product under test.

### Audit: adapter boundary

- tool-calls-in-adapter: ALWAYS: TypeScript runner command construction, explicit test-file arguments, exclusion arguments, and tool invocation stay inside the selected TypeScript adapter per [`spx/41-test.enabler/11-test-runner-environments.pdr.md`](spx/41-test.enabler/11-test-runner-environments.pdr.md).
- no-config-writes: NEVER: write vitest configuration into `vitest.config.ts`, `tsconfig.json`, or `package.json` — exclusion flags pass at invocation time.

### Test.Compliance: related tests

- changed-files-per-test: ALWAYS: one related-test request for several changed files selects every candidate test that reaches one of them and reports, for each, the changed files it reaches; the result for a test depends neither on the other changed files nor on the other candidate tests of the request, modules that import each other included.
- shared-module-reads: NEVER: one related-test request reads a module again because it carries several changed files.
- related-test-result: ALWAYS: a related-test request reports the selected tests in the order of its candidates and, for the whole request, each changed file that a selected test reaches once; a candidate that is missing or is no TypeScript test file is left out, a product without TypeScript yields an empty result, and a module read that fails for another reason than a missing file fails the request.

### Audit: related tests

- one-walk-per-test: ALWAYS: one related-test request walks the imports a candidate test reaches once for all its changed files together; a walk for each changed file fails.

### Test.Scenario: multi-project exclusion

- [multi-project-exclusion-propagation](tests/typescript-test.scenario.l2.test.ts):
  - Given a product whose `vitest.config.ts` declares inline `test.projects` separating `l1` and `l2` test files and an excluded node path in `spx.config.{toml,json,yaml}`
  - When `typescriptTestingLanguage.runTests` (without pre-filtering the excluded node out of `testPaths`) and `spx test passing` run with invocation-time `--exclude=spx/{node}/**` flags
  - Then Vitest executes zero test files under the excluded node across every inline project while `vitest.config.ts` holds no static node exclusion list

### Test.Compliance: bounded multi-project pools

- [vitest-pool-and-worker-bounds](tests/typescript-test.compliance.l1.test.ts): ALWAYS: this product's `vitest.config.ts` declares inline `test.projects` (`extends: true`) isolating `l1` (`spx/**/*.l1.test.ts`, `sequence.groupOrder: 0`, bounded `maxWorkers`, `pool: "threads"` with capped `pool: "forks"` fallback only if a `threads` incompatibility cannot be isolated) from `l2` (`spx/**/*.l2.test.ts`, `sequence.groupOrder: 1`, `pool: "forks"`, `maxWorkers <= 3`) so L1 and L2 never contend simultaneously and full runs bound host load
- [vitest-ci-worker-tuning](tests/typescript-test.compliance.l1.test.ts): ALWAYS: this product's `vitest.config.ts` derives project `maxWorkers` from `CI === "true"` alone — setting `l1` to `Math.max(1, cpus)` and `l2` to `Math.min(2, Math.max(1, Math.floor(cpus / 2)))` when `CI === "true"`, and preserving the local host caps (`l1`: `Math.max(2, Math.floor(cpus / 2))`, `l2`: `Math.min(2, Math.max(1, Math.floor(cpus / 4)))`) whenever `CI !== "true"` — so CI runners utilize available cores while local runs keep host load bounded
