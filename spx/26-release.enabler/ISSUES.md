# Issues

## Release consumes evidence reachability from a node indexed above it

`src/commands/release/product-context.ts` imports the testing registry from `@/test/registry` and takes two things from each language descriptor: `matchesTestFile`, the per-language test-file naming pattern, and `relatedTestPaths`, the TypeScript import-graph reachability analysis that decides which changed paths a committed test file reaches. Both are governed by [`spx/41-test.enabler/95-changed-set-planning.enabler`](spx/41-test.enabler/95-changed-set-planning.enabler/changed-set-planning.md), index 41, above this node's 26.

**Evidence:** the changeset review of the release product-context branch at `a3f90bc60dfd626d29151a0a0a8461055c1fea95` (review run `2026-09-20_21-06-22-273-9ddbc84f0bb1`, finding F-001); `git grep "@/test/registry" -- src/commands/release src/domains/release` lists the one import.

**Impact:** the numeric-index dependency order is violated — release consumes a provider indexed above it while every domain depends on release by vertical slice — so the release decisions can name the evidence-reachability provider only by contract, not by the node that owns it.

**Settlement condition:** a substrate node indexed below 26 under `spx/21-infrastructure.enabler` owns the language-neutral `relatedTestPaths` contract and the TypeScript reachability implementation; `95-changed-set-planning` and release both consume it; and no file under `src/commands/release` or `src/domains/release` imports `@/test/registry`.

## Linked-test ownership and batched reachability tests have no Assertions in `release.md`

`tests/endpoint-grammar.compliance.l1.test.ts` exercises two compliance suites (`ownership of a changed file through a linked test` and `reachability requests of one release context`) proving rules that `release.md` does not state: changed-file ownership reads linked tests in both 3.x (`[test](...)` tags, multi-tag lines, and tags outside `## Assertions`) and 4.0 (row slug links and Mapping heading links) forms according to each endpoint's declared grammar, rejects non-local (`../` and tree-absolute) test links, retains every owner when multiple nodes link one shared test or reach the same file through distinct branches, and runs at most one reachability search per language per endpoint for all changed files together while counting each test only for the changed files it reaches.

**Evidence:** CI review `2026-12-29_09-32-27-644-91ddba260bce` on `0189b0994d5ee8cc2b3beeb526a7b0454a0f7654` (`DEBT`, `seq 207`). `release.md` links `tests/endpoint-grammar.compliance.l1.test.ts` only from its missing-`methodology.version` and per-endpoint grammar Assertions; because `release.md` still stands in the 3.2 form and a Change that touches it must move the Node whole into the 4.0 form, `outcomeeng/changes#2036` kept `Frame: none` and left `release.md` untouched.

**Impact:** the linked-test ownership and batched reachability compliance cases in `tests/endpoint-grammar.compliance.l1.test.ts` exercise behavior with no declared Assertion in `release.md` until the Node moves to the 4.0 form.

**Settlement condition:** [outcomeeng/changes#2070](https://github.com/outcomeeng/changes/issues/2070) states these rules in `release.spec.md` under rows `test-links-by-grammar`, `every-linked-test-owner`, and `one-reachability-scan` and links `tests/endpoint-grammar.compliance.l1.test.ts` from them.

## The 3.x test-link scan matches links inside code spans and fenced code blocks

`threeXLinkedTestClaims` in `src/domains/release/product-context.ts` runs `TEST_LINK_PATTERN` across the entire specification text under any methodology selection that admits the 3.x grammar (`3.2`, or `4.0` migrating from `3.2`), without skipping inline code spans or fenced code blocks.

**Evidence:** CI review `2026-12-29_09-32-27-644-91ddba260bce` on `0189b0994d5ee8cc2b3beeb526a7b0454a0f7654` (`DEBT`, `seq 197`, `src/domains/release/product-context.ts:241`). On `main` at `4b8b850ec6d35a9345104e9216991c44ff9bddee`, `linkedTestOwners` (`src/domains/release/product-context.ts:216-225`) scanned `specification.content.matchAll(TEST_LINK_PATTERN)` in the same way, so this is a pre-existing defect rather than a regression.

**Impact:** a `[test](tests/...)` link quoted as an example inside an inline code span or fenced code block under an endpoint admitting 3.x claims ownership for that node, which adds unrelated release context and can suppress the unresolved-path diagnostic for a changed file that no real assertion covers.

**Settlement condition:** `threeXLinkedTestClaims` in `src/domains/release/product-context.ts` ignores `[test](...)` links inside inline code spans and fenced code blocks, and a test in `spx/26-release.enabler/tests/endpoint-grammar.compliance.l1.test.ts` proves that a `[test](...)` link quoted in a code span or fenced code block claims no owner.
