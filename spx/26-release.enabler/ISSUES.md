# Issues

## Release consumes evidence reachability from a node indexed above it

`src/commands/release/product-context.ts` imports the testing registry from `@/test/registry` and takes two things from each language descriptor: `matchesTestFile`, the per-language test-file naming pattern, and `relatedTestPaths`, the TypeScript import-graph reachability analysis that decides which changed paths a committed test file reaches. Both are governed by [`spx/41-test.enabler/95-changed-set-planning.enabler`](spx/41-test.enabler/95-changed-set-planning.enabler/changed-set-planning.md), index 41, above this node's 26.

**Evidence:** the changeset review of the release product-context branch at `a3f90bc60dfd626d29151a0a0a8461055c1fea95` (review run `2026-09-20_21-06-22-273-9ddbc84f0bb1`, finding F-001); `git grep "@/test/registry" -- src/commands/release src/domains/release` lists the one import.

**Impact:** the numeric-index dependency order is violated — release consumes a provider indexed above it while every domain depends on release by vertical slice — so the release decisions can name the evidence-reachability provider only by contract, not by the node that owns it.

**Settlement condition:** a substrate node indexed below 26 under `spx/21-infrastructure.enabler` owns the language-neutral `relatedTestPaths` contract and the TypeScript reachability implementation; `95-changed-set-planning` and release both consume it; and no file under `src/commands/release` or `src/domains/release` imports `@/test/registry`.

## Release resolves evidence reachability once per changed path

`resolveEndpointOwnership` in `src/commands/release/product-context.ts` maps every changed path to its own `resolveEndpointPathOwnership` call, and `resolveLanguageClaims` invokes `language.relatedTestPaths` with `sourcePaths` holding that single path, so each language resolver runs once per changed path per endpoint. `RelatedTestRequest.sourcePaths` accepts a batch, and the changed-set planner under [`spx/41-test.enabler/95-changed-set-planning.enabler`](spx/41-test.enabler/95-changed-set-planning.enabler/changed-set-planning.md) passes its whole source set in one call per language. The release resolver cannot: `RelatedTestResolution` reports `testPaths` and `resolvedSourcePaths` for the batch as a whole, with no mapping from a test path to the source paths it reaches, and `reduceEndpointClaims` needs the claim per changed path to attribute unresolved paths and candidate nodes. The memoized endpoint reader removes repeated file reads across those calls; the reachability walks repeat.

**Evidence:** the current-head CI review of PR #589 at `7393eec777dce6128412d6f11cf16336b93a41cf` (review comment of 2026-09-20T23:50:31Z, DEBT finding at `src/commands/release/product-context.ts:291`); the per-path `resolveLanguageClaims` call at `src/commands/release/product-context.ts:281-299`; `relatedTestPaths` in `src/test/languages/typescript.ts:374-406`, which allocates a fresh `moduleTextCache` and `reachabilityCache`, re-resolves the path mappings, and walks every candidate test's import graph on each call.

**Impact:** a release over N changed paths runs N full candidate-test reachability scans per language per endpoint, current and previous-tag endpoints alike, where one batched scan per language per endpoint covers the same inputs; a release over this changeset's 69 files runs 69 scans per language per endpoint.

`Promise.all` in `resolveEndpointOwnership` starts all those scans together, and each keeps its own caches until it ends, so the memory in use grows with the number of changed paths. On 2026-12-24 `spx release notes` and `spx release docs sync` ran for 0.12.0 at `64a71e08f`, over the 1,816 changed paths since `v0.11.0`. Both ended with exit code 134, out of memory at the 4 GB heap limit of Node. The log of `spx release notes` shows the end after more than 856 seconds. Neither changed a file. In a separate measurement of `readReleaseProductContext`, with garbage collection forced every five seconds, 24 changed TypeScript files under `src/` and `testing/` reached 168 MB. All 420 of them had reached 411 MB after 75 seconds, when the measurement stopped before the read had ended.

**Settlement condition:** `RelatedTestResolution` carries a per-source-path result, or one batched call fans its result out per changed path with the ownership properties under [`18-release-architecture.adr.md`](18-release-architecture.adr.md) and the linked tests unchanged; then `resolveEndpointOwnership` calls `language.relatedTestPaths` once per language per endpoint.

## Release finds no owner for a file whose tests a 4.0 spec links

`TEST_LINK_PATTERN` in `src/domains/release/product-context.ts` matches `[test](<path>)`, the test link of the 3.x form. A spec in 4.0 form links a test by its slug, as `[environment-cleaned](tests/git-command-test-harness.scenario.l1.test.ts)`. `linkedTestOwners` finds no link in such a spec, so a file that only its tests reach gets no owner. `readReleaseProductContext` then fails with `Unresolved release implementation paths`, before any agent runs.

**Evidence:** on 2026-12-24 at `64a71e08f`, `readReleaseProductContext` ran for the range since `v0.11.0` with 24 of its 420 changed TypeScript files under `src/` and `testing/`. It failed and named, among others, `testing/harnesses/agent-environment/agent-config-env.ts`, which tests of [`43-agent-config.substrate`](spx/33-harness-environment.substrate/43-agent-config.substrate/agent-config.spec.md) import. A run with eight files named `testing/harnesses/git-command-observations.ts`, which a test of [`21-git-command-test-harness.enabler`](spx/22-test-environment.enabler/32-git-worktree.enabler/21-git-command-test-harness.enabler/git-command-test-harness.md) imports. Both specs link their tests by slug and hold no `[test]` link. The full list of unresolved files is not known.

**Impact:** `spx release notes` and `spx release docs sync` cannot run for 0.12.0, even with enough memory. Every Node that moves to the 4.0 form can add files without an owner.

**Settlement condition:** release takes the test links of a spec from the grammar of its endpoint, in the 3.x form and in the 4.0 form, and a linked test shows an owner found through a slug link.
