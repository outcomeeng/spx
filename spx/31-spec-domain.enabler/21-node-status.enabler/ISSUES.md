# Open Issues

## The evidence fold admits a runner outcome with no verdict for a listed path and folds it to passed

`EvidenceOutcome` in `src/domains/test/evidence.ts` carries a runner's `pathVerdicts` and does not tie them to the outcome's `testPaths`, so the type admits a runner outcome that lists a test path with no verdict. `buildEvidenceResults` emits one result per recorded verdict only, so a listed path with no verdict yields no result, and `foldEvidenceVerdict` folds the remaining results to `passed` when none fails or is `not-run`. Only the last-run reader (`readPathVerdicts` in `src/test/run-state.ts`, through `validateTestRunState`) excludes that shape, by classifying the whole run as incomplete evidence with `SHAPE_INVALID_STATE`; the fold itself does not.

**Evidence:** `src/domains/test/evidence.ts` (`EvidenceOutcome`, `buildEvidenceResults`, `foldEvidenceVerdict`); `src/commands/spec/node-outcome-resolver.ts` (`createNodeOutcomeResolver` folds the outcomes `readTestingRuns` returns); `src/test/run-state.ts` (`readPathVerdicts`).

**Impact:** a caller that supplies the fold an outcome built outside `readTestingRuns` gets `passed` for a path the runner recorded no verdict for, so absence of a verdict reads as a pass. The only producer today is the reader, which rejects the shape, so the defect is reachable only through a new producer or a change to the reader.

**Settlement condition:** the fold's input type carries one verdict per listed path, or every fold over it treats a listed path with no verdict as `not-run`, shown by evidence that fails when a fold over such an outcome returns `passed`.

## No evidence shows a node at a multi-dot index resolving its spec path and governing decisions

`src/lib/node-status/provider.ts`, `spec-declaration.ts`, `link-format.ts` and `claim-state.ts` take a node directory's slug and index from `parseSpecTreeNodeDirectoryName` and `parseSpecTreeOrderedName` in `src/lib/spec-tree/index.ts`, which read the order forms of every known naming-schema version, so each accepts any number of dot segments.

**Evidence:** no test of `spx/31-spec-domain.enabler/21-node-status.enabler` builds a node at an index such as `20.1.5`. No node in the tree carries a multi-dot index.

**Impact:** a regression that stops a multi-dot index from resolving passes every node-status test.

**Settlement condition:** evidence shows a node at a multi-dot index resolves its spec path, its governing decisions, and its link-format exemption.

## The status report reader carries no evidence of its own

`readNodeStatusReports` (`src/lib/node-status/report.ts`, exported from `src/lib/node-status/index.ts`) builds the per-node report `spx spec status` renders and embeds under `--format json`: each result's verdict, pin, actor and run, and whether its pin is current. No test under `spx/**/tests/` imports `readNodeStatusReports` or `src/lib/node-status/report.ts`.

**Evidence:** the CI review of PR 679 raised this as a DEBT finding; the test-evidence audit of this node on that branch reported it as a non-blocking warning.

**Impact:** the reporting the status-file contract declares — verdict, pin, actor, run and currency per result, for the version-1 and the 4.0 shape — is reached only through the command layer, so a defect in the reader's currency or shape reporting reaches no failing test in this node.

**Settlement condition:** a test in this node exercises `readNodeStatusReports` over a version-1 claim and a 4.0 claim and asserts the currency it reports per result.

## The read path and the write path resolve a node's spec path through different functions `src/lib/node-status/provider.ts` `specPathOf` `consistency`

`specPathOf` in `src/lib/node-status/provider.ts` resolves a node's governing spec path by membership in the git-tracked path set, choosing the canonical path when tracked and the prior-form path otherwise, with no filesystem read. `readNodeSpecDeclaration` in `src/lib/node-status/spec-declaration.ts` resolves the same path by reading the candidates from disk and taking the readable one. `foldTrackedNodeClaims` in `src/lib/node-status/update.ts` (the write path) computes `governingDeclarationPaths` through `readNodeSpecDeclaration`; `classifyClaim` in `provider.ts` (the read path) ignores the claim's recorded `state`, recomputes it through `classifyNodeClaim`, and computes the same `governingDeclarationPaths` through `specPathOf`.

**Evidence:** for a node whose canonical spec exists on disk and is not yet tracked, `specPathOf` returns the prior-form path, which does not exist, while `readNodeSpecDeclaration` finds the canonical file. The two paths can then disagree on `recordedPassingAtOrAfterDeclaration`. `spec status --update --check` compares two calls of the writer path and never reaches `provider.ts`, so it does not expose the disagreement. The PR body names the pairing among the candidates the blocked implementation audit named but did not record. Raised as a DEBT finding by the CI review of PR 679 on head d598cbdb48b7e9d9276843644a4db1e7aa899d71.

**Impact:** for a newly authored, untracked node, the state `spx spec status` prints after `--update`, or without it, can differ from the state written to that node's `spx.status.json`.

**Settlement condition:** one shared function resolves a node's spec path, `foldTrackedNodeClaims` and `classifyClaim` both consume it, and evidence shows an untracked node with an on-disk canonical spec reads the same state on both paths.

## The node-status spec awaits its 4.0 directory and filename migration

`node-status.md` now carries 4.0 YAML front matter and typed slugged sections, while its directory stays `21-node-status.enabler` and its filename stays `node-status.md` until `31-spec-domain.enabler` migrates to 4.0 kinds.

**Evidence:** `spx/31-spec-domain.enabler/21-node-status.enabler/node-status.md` after outcomeeng/changes#1757 (which upgraded `15-status-file-contract.pdr.md` and `node-status.md` body sections to 4.0 form).

**Impact:** the directory suffix and spec filename remain in migrating 3.x form while inbound links from `31-spec-domain.enabler` still target `21-node-status.enabler`.

**Settlement condition:** `21-node-status.enabler` migrates to a 4.0 kind directory with `node-status.spec.md` and updated inbound links.

## An `evidence` pin names only the spec and the tests, so an implementation edit leaves the Evidence result looking current

`spec status --update` (`src/lib/node-status/update.ts`) writes each `evidence` entry's pin from the Node's spec and its `tests/` directory alone. The methodology's projection chapter pins the `evidence` entry to the spec, the `tests/` directory and the implementation files the Node's linked verification reaches, so an edit to such a file invalidates the result.

**Evidence:** the Changeset of outcomeeng/changes#1207 changes `src/lib/spec-tree/index.ts` and `src/lib/spec-tree/evidence-references.ts`, which the committed test pins of 118 Implementation-Malleable Nodes read. After the change, `tsx src/cli.ts spec status --update --check` reports no `evidence` entry as differing from its projection.

**Impact:** an implementation edit leaves every Evidence result its tests reach looking current, so neither the claim nor CI's drift check shows which Nodes need a new Evidence audit.

**Settlement condition:** the `evidence` pin names the implementation files the Node's linked verification reaches, and an edit to one of them makes `spec status --update --check` report that Node's `evidence` entry as stale.

## The sealed-run reader takes its scope from the ambient environment

`readSealedRuns` in `src/commands/spec/node-status-resolvers.ts` resolves the branch scope of the sealed runs it folds with `branchOverride: (deps.processEnv ?? process.env)[SPX_VERIFY_ENV.BRANCH]`. A caller that injects no `processEnv` reads the `SPX_VERIFY_BRANCH` of the process that runs it. This Node's tests inject one. None of these does: `tests/evidence-attribution.mapping.l1.test.ts` and `tests/status-journal-evidence.scenario.l1.test.ts` of `spx/31-spec-domain.enabler/54-spec-cli-commands.enabler`; and `tests/test.compliance.l1.test.ts` of `spx/41-test.enabler`.

**Evidence:** full run 2026-12-09_02-18-00-607-f7b9df11a4d6 at 38b89b422, made with `SPX_VERIFY_BRANCH` set, failed 37 tests in the lockfile-pin, assertion-audit-fold, evidence-attribution, status-journal-evidence and test compliance files, because their fixtures record runs in the scope of the checkout's own branch or head and the reader looked in the scope the variable named. The same commit's full run without the variable passed every one of them.

**Impact:** a level-1 test's result depends on the environment of the process that runs it, and setting the variable to place a run's journal in another scope fails tests that do not concern scope.

**Settlement condition:** each of those tests passes with `SPX_VERIFY_BRANCH` set to any value, because the test supplies the environment the reader resolves its scope from, and the reader's own tests cover the override through an injected environment.

## `spec status --update` drops the `probe` and `eval` entries of a claim

`isEvidenceFile` in `src/lib/spec-tree/index.ts` takes a file as evidence only where it stands directly in `tests/` and carries the name of a test. A `probes/<slug>/probe.md` and an eval therefore never become evidence of their Node. `spec status --update` hands `foldNodeClaim` in `src/lib/node-status/fold.ts` the evidence it found, and the fold builds the `test`, `eval` and `probe` sections anew from that list alone. A committed entry that is not in the list is left out of the written claim.

**Evidence:** the path was read in the code at `7f8444d5f` and not run there. With spx 0.11.0, `spec status --update` removed five `not-run` entries of the `probe` section from the claim of one Node of another product, whose spec links Probes that all stand in the tree.

**Impact:** each update deletes committed Probe results and declared Probes from the claim. The composite pin that [`spx/31-spec-domain.enabler/21-node-status.enabler/15-status-file-contract.pdr.md`](spx/31-spec-domain.enabler/21-node-status.enabler/15-status-file-contract.pdr.md) governs is never written, because the fold receives no Probe path.

**Settlement condition:** the Probes and evals a spec links reach the fold, `spec status --update` keeps or renews each of their entries, and a test proves it with a Node that links one of each.

## The drift gate leaves out the four settings files that get the light run

`light_run` in `scripts/check.sh` skips the verification suite and `spx spec status --update --check` when every changed path is Markdown outside the gated folders or one of four settings files at the product root: `.claude/settings.json`, `.pi/claude-plugins.json`, `.editorconfig`, and `renovate.json`. The rule `light-run` of [`spx/21-infrastructure.enabler/43-github-ci.enabler/github-ci.md`](spx/21-infrastructure.enabler/43-github-ci.enabler/github-ci.md) names the four files.

**Evidence:** the rule `ci-status-drift-gate` of `node-status.md` admits the light run only where every changed path is a `.md` file outside the gated folders. The rule `ci-regeneration-gate` of [`spx/31-spec-domain.enabler/21-node-status.enabler/15-status-file-contract.pdr.md`](spx/31-spec-domain.enabler/21-node-status.enabler/15-status-file-contract.pdr.md) says the same. The audit `2026-12-27_13-13-08-238-f9dd53f8912a` of the rows of `node-status.md` rejected them for it.

**Impact:** by the two rules a change of `renovate.json` alone runs the full gate, and it gets the light run. An audit of either rule against the script rejects it.

**Settlement condition:** both rules name the four settings files, or point to `light-run` for what a light run is, and an audit of the rows does not raise the finding.

## A Node reads `passing` although an Audit Assertion of its spec has no result

An Assertion line that ends in a plain `[audit]` tag carries no slug, so `spec status --update` writes no entry for it in the claim's `audit` section. `lacksRequiredArtifacts` in `src/lib/node-status/fold.ts` finds nothing missing once the Node links at least one test, eval or probe. A Node that links one and whose recorded results all hold therefore reads `passing`, and nothing in its claim shows that such a line was never judged.

**Evidence:** counted at `169a9870f` over the specs beside each `spx.status.json`, decision records left out: 60 of the 161 Nodes whose claim records `passing` hold such lines, 139 lines in all. The scenario in `node-status.md` asks for a result for "each audit rule slug", so the spec leaves these lines out as well. The Nodes, each with its number of lines:

- `spx/16-config.enabler`: 3
- `spx/17-file-inclusion.enabler/21-ignore-source.enabler/21-test-harness.enabler`: 2
- `spx/17-file-inclusion.enabler/32-path-predicates.enabler/21-test-harness.enabler`: 3
- `spx/17-file-inclusion.enabler/43-scope-resolver.enabler/21-test-harness.enabler`: 1
- `spx/17-file-inclusion.enabler`: 4
- `spx/18-state.enabler/32-worktree-topology.enabler`: 1
- `spx/18-state.enabler/43-record-store.enabler/21-test-harness.enabler`: 2
- `spx/18-state.enabler/71-appendable-journal-store.enabler`: 2
- `spx/21-infrastructure.enabler/21-result-delivery.enabler`: 2
- `spx/21-infrastructure.enabler/43-code-quality-analysis.enabler`: 9
- `spx/21-infrastructure.enabler/43-github-ci.enabler/21-artifact-journal-store.enabler`: 1
- `spx/21-infrastructure.enabler/43-github-ci.enabler/21-snapshot-adapter.enabler`: 1
- `spx/23-spec-tree.enabler/48-skill-conformance-oracle.enabler`: 1
- `spx/23-spec-tree.enabler`: 1
- `spx/25-outcomeeng.enabler/31-methodology-plugin.enabler`: 3
- `spx/26-release.enabler/24-release-test-generators.enabler`: 3
- `spx/26-release.enabler/32-documentation-sync.enabler`: 1
- `spx/26-release.enabler/32-release-notes.enabler`: 1
- `spx/26-release.enabler/43-publish-dispatch.enabler`: 2
- `spx/26-release.enabler`: 3
- `spx/31-spec-domain.enabler/32-spec-cli-rendering.enabler`: 1
- `spx/31-spec-domain.enabler/43-context-ingestion.enabler/54-read-set-projection.enabler`: 1
- `spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-understand-payload.enabler`: 2
- `spx/31-spec-domain.enabler/43-context-ingestion.enabler/76-multi-target-composition.enabler`: 1
- `spx/31-spec-domain.enabler/43-context-ingestion.enabler`: 1
- `spx/31-spec-domain.enabler/54-spec-cli-commands.enabler`: 4
- `spx/34-verification.enabler/21-verification-context.enabler`: 2
- `spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler`: 2
- `spx/34-verification.enabler/32-verify.enabler/65-audit.enabler`: 1
- `spx/34-verification.enabler/32-verify.enabler/65-review.enabler/32-review-run-projection.enabler`: 2
- `spx/34-verification.enabler/43-execute.enabler`: 1
- `spx/36-session.enabler/43-session-store.enabler/21-test-harness.enabler`: 2
- `spx/36-session.enabler/43-session-store.enabler`: 2
- `spx/36-session.enabler/54-auto-injection.enabler`: 3
- `spx/36-session.enabler/54-session-reconciliation.enabler`: 1
- `spx/36-session.enabler/76-session-cli.enabler`: 2
- `spx/36-session.enabler/87-session-pick.enabler`: 4
- `spx/41-test.enabler/17-test-generators.enabler`: 3
- `spx/41-test.enabler/21-python-test.enabler/32-test-harness.enabler`: 4
- `spx/41-test.enabler/21-python-test.enabler`: 2
- `spx/41-test.enabler/21-typescript-test.enabler/32-journal-reporter.enabler/32-test-harness.enabler`: 8
- `spx/41-test.enabler/21-typescript-test.enabler/32-test-harness.enabler`: 4
- `spx/41-test.enabler/21-typescript-test.enabler`: 2
- `spx/41-test.enabler/32-test-config.enabler`: 3
- `spx/41-test.enabler/43-last-run-evidence.enabler`: 1
- `spx/41-test.enabler/90-targeted-execution.enabler`: 2
- `spx/41-test.enabler/95-changed-set-planning.enabler`: 2
- `spx/41-test.enabler`: 11
- `spx/41-validation.enabler/13-validation-test-generators.enabler`: 3
- `spx/41-validation.enabler/32-typescript-validation.enabler/32-ast-enforcement.enabler`: 1
- `spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/21-detection.enabler/21-test-harness.enabler`: 2
- `spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/21-fixture-classification.enabler/21-test-harness.enabler`: 2
- `spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/21-fixture-classification.enabler`: 1
- `spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/32-path-filter.enabler`: 1
- `spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/32-value-allowlist.enabler/21-allowlist-existing.enabler/21-test-harness.enabler`: 1
- `spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/32-value-allowlist.enabler`: 1
- `spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/36-literal-fixture-harness.enabler`: 3
- `spx/41-validation.enabler/76-formatting.enabler`: 1
- `spx/60-surfaces.enabler/21-cli-surface.enabler/21-journal.enabler`: 2
- `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-execute-run.enabler`: 1

**Impact:** `spx spec status` and the committed claim call a Node passing while a rule of its spec has no verdict. A reader who relies on the State takes the rule as verified.

**Settlement condition:** the spec states what an Audit Assertion without a slug does to the State of its Node, the writer and the reader follow it, and a test holds a Node with a passing linked test beside a plain `[audit]` line. Or no spec holds a plain `[audit]` line any more, and validation rejects a new one.

## `spec status --update` writes a parent of variants with its own results and the State they give

`foldTrackedNodeClaims` in `src/lib/node-status/update.ts` folds every tracked Node alike and does not know which Node is a parent of variants. The claim it writes for a parent carries an entry for each Assertion of the parent's own spec, and the State follows from those entries.

**Evidence:** the case `variant-copy` in the Mapping `claim-shape` of [`spx/31-spec-domain.enabler/21-node-status.enabler/15-status-file-contract.pdr.md`](spx/31-spec-domain.enabler/21-node-status.enabler/15-status-file-contract.pdr.md) says that a parent carries the State derived across its variants and no results, and `parent-derives-across-variants` in `node-status.md` says that its own claim carries no results. A test written for this entry and not kept ran the update over a parent and its variants whose specs hold two Audit rows each, with passed results for the parent and failed ones for every variant. The parent's claim held two `passed` entries and `state: passing`, and each variant's claim held `state: specified`. The test of `parent-derives-across-variants` does not show it, because the spec of its parent holds no Assertion.

**Impact:** `spx spec status` derives the parent from its variants and reads `specified`, while the committed file says `passing`. A consumer that reads the file, and the history that decides on `failing`, take the wrong State. No `.variant` directory stands in this tree, so no committed claim is affected.

**Settlement condition:** `spec status --update` writes a parent of variants without results and with the State its variants derive, and a test proves it with a parent whose spec holds Assertions of its own.

## `spec status --update` pins a result to the checked-out commit, not to the commit of its run

`foldEntry` in `src/lib/node-status/fold.ts` writes `commit` from the head that `foldNodeClaim` reads once, when the status is updated. `NodeAttributedResult`, `NodeProbeResult` and `NodeReadPathResolver`, through which a recorded run reaches the fold, carry no commit of the run.

**Evidence:** the scenario `rejected-run-folds-per-row` of `node-status.md` pins each entry to the commit at which the run was sealed, and three cases of its Mapping `assertion-audit-fold`, `approved-run`, `rejected-run-clean-unit` and `finding-on-unit`, pin to the run's commit. Their tests make no commit between the run and the update, so the two commits are one and the tests pass. A `probe` entry is the exception: `probeCoverage` in the same file folds it only where the manifest's `commitSha` is the head. The evidence audit of this Node at `eddf75a45` rejected both tests for it.

**Impact:** where a commit follows the run and touches no path the run read, the claim names a commit the run never saw. The entry's currency stays right, because `resolveReadPaths` and `attributedResults` in `src/commands/spec/node-status-resolvers.ts` admit no run whose read paths changed since its own commit. A reader who takes the pin for the state that was verified is misled.

**Settlement condition:** the fold receives the commit of each run and pins the entry to it, and a test with an unrelated commit between the run and the update fails when the pin names the later commit. Or `node-status.md` says that an entry is pinned to the commit checked out at the update.
