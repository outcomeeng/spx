# Issues

## Release consumes evidence reachability from a node indexed above it

`src/commands/release/product-context.ts` imports the testing registry from `@/test/registry` and takes two things from each language descriptor: `matchesTestFile`, the per-language test-file naming pattern, and `relatedTestPaths`, the TypeScript import-graph reachability analysis that decides which changed paths a committed test file reaches. Both are governed by [`spx/41-test.enabler/95-changed-set-planning.enabler`](spx/41-test.enabler/95-changed-set-planning.enabler/changed-set-planning.md), index 41, above this node's 26.

**Evidence:** the changeset review of the release product-context branch at `a3f90bc60dfd626d29151a0a0a8461055c1fea95` (review run `2026-09-20_21-06-22-273-9ddbc84f0bb1`, finding F-001); `git grep "@/test/registry" -- src/commands/release src/domains/release` lists the one import.

**Impact:** the numeric-index dependency order is violated — release consumes a provider indexed above it while every domain depends on release by vertical slice — so the release decisions can name the evidence-reachability provider only by contract, not by the node that owns it.

**Settlement condition:** a substrate node indexed below 26 under `spx/21-infrastructure.enabler` owns the language-neutral `relatedTestPaths` contract and the TypeScript reachability implementation; `95-changed-set-planning` and release both consume it; and no file under `src/commands/release` or `src/domains/release` imports `@/test/registry`.
