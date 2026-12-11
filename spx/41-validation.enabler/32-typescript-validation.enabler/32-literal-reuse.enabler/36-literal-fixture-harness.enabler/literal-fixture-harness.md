# Literal Fixture Harness

PROVIDES a callback-scoped fixture environment for literal-reuse tests — in memory at level 1 and over [22-test-environment.enabler](spx/22-test-environment.enabler/test-environment.md) at level 2 — with primitives that write the `tsconfig.json` discovery marker, TypeScript source files (`export const NAME = "value";`), TypeScript test files (`expect(v).toBe("value");`), and an orchestrated reuse-and-duplication fixture driven by `LITERAL_TEST_GENERATOR.reuseFixtureInputs()` from `testing/generators/literal/literal.ts`
SO THAT every test under [literal-reuse](spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/literal-reuse.md) — covering detection, fixture classification, value allowlist, path filter, and CLI output modes
CAN exercise `literalCommand` against in-memory fixtures at level 1 and real temp-project fixtures at level 2 while keeping TypeScript fixture construction outside the file-pattern blind spot the validator exempts from cross-file reuse detection — canonical snippet builders live in `testing/generators/literal/`, fixture lifecycle lives in `testing/harnesses/literal/`, and neither concern lives in spec-tree `tests/` directories

## Assertions

### Scenarios

- Given a Config and a callback, when `withLiteralFixtureEnv` starts, then a temp project is materialized via `withTestEnv` and the callback receives an env exposing `productDir` plus the literal-specific writers ([test](tests/literal-fixture-harness.scenario.l1.test.ts))
- Given the harness env, when `writeTsConfigMarker()` is called, then a file at `productDir/${TYPESCRIPT_MARKER}` exists and `detectTypeScript(productDir)` reports present ([test](tests/literal-fixture-harness.scenario.l1.test.ts))
- Given the harness env and a string value sampled from `LITERAL_TEST_GENERATOR.domainLiteral()`, when `writeSourceFile(relativePath, value)` is called, then the file at `productDir/relativePath` declares an `export const` binding whose initializer is the supplied value, and reading the file back returns content containing the value ([test](tests/literal-fixture-harness.scenario.l1.test.ts))
- Given the harness env and a string value sampled from `LITERAL_TEST_GENERATOR.domainLiteral()`, when `writeTestFile(relativePath, value)` is called, then the file at `productDir/relativePath` contains an `expect(...).toBe(...)` matcher invocation whose argument is the supplied value, and reading the file back returns content containing the value ([test](tests/literal-fixture-harness.scenario.l1.test.ts))
- Given a `LiteralReuseFixtureInputs` sample, when `writeReuseFixture(inputs)` is called, then the project state contains the `tsconfig.json` marker, one source file binding the reuse literal, one test file asserting the reuse literal, and two test files each asserting the dupe literal — sufficient input for `literalCommand` invoked against `productDir` to emit one src↔test reuse finding and two test↔test duplication findings (one per test-side occurrence of the dupe literal) ([test](tests/literal-fixture-harness.scenario.l1.test.ts))
- Given a `LiteralSourceReuseFixtureInputs` sample, when `writeSourceReuseFixture(inputs)` is called, then the project state contains the `tsconfig.json` marker, one source file binding the literal, and one test file asserting the literal — sufficient input for `literalCommand` invoked against `productDir` to emit one src↔test reuse finding ([test](tests/literal-fixture-harness.scenario.l1.test.ts))
- Given a `LiteralPathScopedSourceReuseFixtureInputs` sample, when `writePathScopedSourceReuseFixture(inputs)` is called, then the project state contains both the included source-reuse pair and the excluded-prefix source-reuse pair, so path-scope consumers can verify which generated pair participates ([test](tests/literal-fixture-harness.scenario.l1.test.ts))
- Given the callback returns normally, when the harness completes, then the temp directory is removed before the outer test continues ([test](tests/literal-fixture-harness.scenario.l1.test.ts))
- Given the callback throws, when the harness completes, then the temp directory is removed and the original error is rethrown unchanged ([test](tests/literal-fixture-harness.scenario.l1.test.ts))
- Given two harness invocations running concurrently, when both callbacks execute and one writes a sentinel file, then each callback receives a distinct `productDir` and the sentinel never appears in the other invocation's project ([test](tests/literal-fixture-harness.scenario.l1.test.ts))

### Properties

- For every `LiteralReuseFixtureInputs` sample, two harness invocations applying `writeReuseFixture` to that sample produce identical project file sets with byte-equal contents ([test](tests/literal-fixture-harness.property.l1.test.ts))

### Compliance

- ALWAYS: the harness writes the discovery marker at the path bound to `TYPESCRIPT_MARKER` from `@/validation/discovery/index` so `detectTypeScript` reports present without any string literal of the marker filename appearing in the harness or its tests ([test](tests/literal-fixture-harness.compliance.l1.test.ts))
- ALWAYS: the public API is callback-scoped — `withLiteralFixtureEnv(config, callback) → Promise<T>` exposes no caller-owned cleanup handle, matching the test-environment callback pattern per [`spx/22-test-environment.enabler/21-callback-scoped-environment.adr.md`](spx/22-test-environment.enabler/21-callback-scoped-environment.adr.md) ([audit])
- ALWAYS: canonical TypeScript snippet construction lives in `testing/generators/literal/`, reuse-fixture lifecycle and orchestration live in `testing/harnesses/literal/`, and no spec-tree `tests/` file under [literal-reuse](spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/literal-reuse.md) authors a TypeScript fixture template that interpolates a literal value into TS source or test code ([audit])
- NEVER: declare test-owned semantic constants in the harness — variable inputs come from `LITERAL_TEST_GENERATOR` per [21-typescript-conventions.adr.md](spx/41-validation.enabler/32-typescript-validation.enabler/21-typescript-conventions.adr.md) ([audit])

### Audit: fixture storage

- no-module-substitution: NEVER: use `vi.mock()`, `jest.mock()`, `memfs`, or any mechanism that replaces a filesystem module — a level-1 test writes its fixtures to the in-memory file tree, and a level-2 test writes them to a real OS temp directory under `os.tmpdir()`, as [`spx/22-test-environment.enabler/21-callback-scoped-environment.adr.md`](spx/22-test-environment.enabler/21-callback-scoped-environment.adr.md) requires, per [spx/12-test-levels.adr.md](spx/12-test-levels.adr.md)
