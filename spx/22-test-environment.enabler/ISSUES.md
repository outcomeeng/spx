# Issues — Test Environment

## FOLLOW-UP [evidence]: cleanup-failure path of `withTempDir` is unobserved

**Reference:** [`test-environment.md`](test-environment.md) Scenarios — "the callback's result is returned unchanged." [`21-callback-scoped-environment.adr.md`](21-callback-scoped-environment.adr.md) requires callback result return or error rethrow after cleanup without defining cleanup-failure precedence.

**Evidence:** `testing/harnesses/with-temp-dir.ts` swallows cleanup failure via `removeTempDir(dir).catch(() => {})` in `withTempDir`'s `finally`. No test in [`tests/temp-dir.scenario.l1.test.ts`](tests/temp-dir.scenario.l1.test.ts) exercises the path where cleanup fails *after a successful callback* to confirm the callback's result still propagates.

**Impact:** Low. The swallow is defensive against an `rm` I/O error on the return path; the creation-side guard (`createTempDir` refusing prefixes that escape `os.tmpdir()`) and the basename prefixes all live callers pass mean the in-`finally` `removeTempDir` guard never throws in practice. The contract "result returned unchanged" is covered for the success-with-clean-cleanup path; only the success-with-failing-cleanup path is unobserved.

**Resolution (deferred):** Closing this cleanly requires a seam the primitive does not expose — simulating an `rm` failure needs either a forbidden filesystem mock (`vi.mock`/`memfs`, barred by the ADR NEVER), a non-portable immutable-flag trick that will not run on Linux CI runners, or an injected-remover parameter that changes the ADR-declared `withTempDir(prefix, callback)` signature. None is worth the cost relative to the impact. Revisit if `withTempDir` ever grows a dependency-injection seam for its remover for another reason.

## Three `[audit]` compliance assertions are statically enforceable

[`test-environment.md`](test-environment.md) Compliance carries three ALWAYS/NEVER rules whose subject is an import or call-site boundary a static rule can decide, so their verification mechanism is `[test]` against violating fixtures rather than `[audit]` judgment:

- "every test harness that needs a temp directory composes on the shared temp-directory primitive ... no harness creates or removes a temp directory directly" — a `mkdtemp` or temp-directory `rm` reference outside `testing/harnesses/with-temp-dir.ts`.
- "NEVER: `vi.mock()`, `jest.mock()`, `memfs`, or any filesystem-mocking mechanism".
- "NEVER: read from the production `src/config/registry.ts`".

The other three `[audit]` Compliance rules keep that mechanism correctly. Two assert API shape rather than a decidable source boundary: that both entrypoints take a caller-supplied `Config` and expose `productDir`, and that neither returns a manual-cleanup handle. The third — that cleanup runs exactly once from a `finally` block wrapping the callback, with no opt-out — is partly decidable and partly not: a cleanup call appearing in a user test body is a source boundary a rule could decide, while the cardinality has no observable consequence, since `removeTempDir` runs `rm` with `force` and a second cleanup leaves identical state. Splitting it would separate clauses the decision record states together, so it stays whole under `[audit]` until the enforcement rules below exist and can carry the decidable half.

**Impact:** Keeping statically decidable behavior under `[audit]` weakens the spec-test map, and the boundary holds only while a reviewer notices a violation.

**Scope:** The evidence belongs to [`spx/41-validation.enabler/32-typescript-validation.enabler/32-ast-enforcement.enabler`](spx/41-validation.enabler/32-typescript-validation.enabler/32-ast-enforcement.enabler/ast-enforcement.md), which owns the enforcement rules and their violating-fixture tests. [`spx/13-cli.enabler`](spx/13-cli.enabler/cli.md) already carries this shape: its "asynchronous `child_process.spawn` imports outside `src/lib/process-lifecycle/`" mapping assertion links evidence in that node.

**Resolution:** author one enforcement rule per boundary in the AST-enforcement node, then retag each of the three assertions `[test]` with a link to the rule's mapping evidence. That node already carries a `vi.mock()` rule, so the mocking boundary needs `jest.mock` and `memfs` added rather than a rule from scratch.

## Sibling generator samplers draw without the seed their contract promises

[`spx/local/typescript-tests.md`](spx/local/typescript-tests.md) documents the single-draw sampler as drawing "one value with a fixed seed so the test is deterministic". Many generator modules under `testing/generators/` declare their own `sample*TestValue`, and a subset call `fc.sample(arbitrary, { numRuns: 1 })` with no seed, so each run draws a different case and a failing draw carries no replay path. The unseeded ones observed so far:

- `testing/generators/literal/literal.ts` `sampleLiteralTestValue`
- `testing/generators/config/descriptors.ts` `sampleConfigTestValue`
- `testing/generators/spec-tree/spec-tree.ts` `sampleSpecTreeTestValue`

`testing/generators/sample.ts` holds the one seeded `sampleGeneratedValue` the overlay names. This node's tests still draw case values from the unseeded samplers: `tests/temp-dir.scenario.l1.test.ts` through `sampleConfigTestValue` and `sampleLiteralTestValue`, and `tests/safety.compliance.l1.test.ts` lines 56 and 68 through `sampleLiteralTestValue` for the violating path segment.

**Impact:** a scenario that fails on an unlucky draw cannot be reproduced, and one documented contract maps to many implementations that disagree about determinism.

**Scope:** [`spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler`](spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/literal-reuse.md) owns the literal generator, [`spx/16-config.enabler`](spx/16-config.enabler/config.md) owns the config descriptors, and [`spx/23-spec-tree.enabler`](spx/23-spec-tree.enabler/spec-tree.md) owns the spec-tree generator, so none of those files belongs to this node.

**Resolution:** repoint each per-module sampler's call sites at `sampleGeneratedValue` and delete the sampler, in its owning node's changeset, taking the unseeded ones first.

## The sibling-survival safety test owns directory setup inline

**Evidence:** `tests/safety.compliance.l1.test.ts` line 27 creates and removes a directory directly (`mkdirSync`, `rmSync`, and a `Date.now` and `randomBytes` name under `os.tmpdir()`) inside the test body. The rule is cross-assertion setup and lifecycle policy that `spx/22-test-environment.enabler/test-environment.md` assigns to the shared temp-directory primitive and its harnesses.

**Impact:** the test carries the directory policy the primitive exists to own, and a later test copies the inline form.

**Settlement condition:** a harness composing on `createTempDir` and `removeTempDir` supplies the sibling directory handle, and the test receives the handle and states only its survival predicate.

## The nesting scenario hand-picks its thrown error message

**Evidence:** `tests/nesting.scenario.l1.test.ts` line 50 throws the literal `"outer-fail"` and line 52 repeats it, while the lifecycle cases draw their values from a generator.

**Impact:** the case value is author-chosen test data, repeated at two sites, with no generator behind it.

**Settlement condition:** the thrown message comes from a seeded generator draw and both sites use that one value.

## Test assertion flow lives in harnesses instead of executed test files

**Local Change prototype delivery exception (2026-09-15).** The operator approved extending the prototype deferral to `spx/23-spec-tree.enabler/32-spec-tree-source.enabler`. Its test-evidence audit at `66af1894f74ee251d4d20439e29322e9ed6f0b7e` returned `REJECTED`, findings `f-001` through `f-006`: all four linked test files delegate their six asserted behaviors to `testing/harnesses/spec-tree/spec-tree-source.ts`. The verdict remains rejected. This exception permits prototype delivery with that assertion-ownership defect; it does not waive deterministic failures, new functional or safety defects, review, or CI. Revisit when the source-adapter harness is migrated to test-owned predicates or when the prototype is retained beyond its current phase. The CI filename collision was separately repaired in the same checkpoint: the negative evidence case uses the product-document suffix, and all 13 node tests plus source validation pass.

Some executed `spx/.../tests/*.test.ts` files delegate their assertion flow to `register*()` or `assert*()` functions in `testing/harnesses/`. The issue includes register-suite modules such as `testing/harnesses/session/session-identity-scenarios.ts` and `testing/harnesses/process-lifecycle/compliance.ts`, plus assertion functions in `testing/harnesses/verify/harness.ts`.

The verification-subtree instance, its related canned Git responses, repair scope, and operator-approved separation from the local Change draft prototype are recorded in `spx/34-verification.enabler/32-verify.enabler/ISSUES.md`. The 2026-09-08 inspection found 25 verification test files importing that shared module; this is a subtree inventory, not a product-wide count.

[`spx/12-test-infrastructure.adr.md`](spx/12-test-infrastructure.adr.md) requires executed spec-tree test files to own the assertion flow, and the `what-goes-where` methodology reference states test infrastructure does not contain test assertion code. The register-suite-in-harness shape inverts that boundary: the harness owns the suite and the `tests/` file owns nothing. Sibling nodes such as [`spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/21-detection.enabler`](spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/21-detection.enabler) keep `describe`/`it`/`expect` directly in their `tests/*.test.ts` files, so the pattern is inconsistent product-wide.

**Impact:** Each node's `tests/` directory no longer carries the node's evidence; assertion titles and structure sit one indirection away from the node. Cross-file duplication analysis reads test-suite duplication as harness duplication.

**Skills:** `/author-typescript-test`, `/audit-typescript-test`, `/apply`.

**Scope:** Product-wide, repaired one owning subtree at a time. Move each `register*()` or `assert*()` function's behavioral predicates into the node's executed `tests/*.test.ts` callbacks. Keep resource lifecycle, operation observations, and seed and run-count machinery in the harness; inspect expected-value construction for independent ownership. Retire redundant scenario/compliance duplicates as encountered, and run each node's tests plus its test-evidence audit after the move. Recount the affected callers when selecting a subtree rather than treating an earlier inventory as the current scope.
