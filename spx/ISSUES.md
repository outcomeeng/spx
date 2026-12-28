# Open Issues

## A CLI descriptor escapes a caught-error message through the bounded operand sanitizer

[`spx/13-cli.enabler/15-cli-architecture.adr.md`](spx/13-cli.enabler/15-cli-architecture.adr.md) requires a caught-error message to be escaped where it is embedded into terminal-destined text, through the `src/lib/terminal-text/` composition primitive, never at the process-stream write site. `sanitizeCliArgument` escapes and bounds an echoed operand to `MAX_CLI_ARGUMENT_DISPLAY_LENGTH`, so an error message written through it is cut to a prefix. The release descriptors now compose their failure diagnostic through terminal text. This entry covers caught-error messages written through the sanitizer only. A descriptor that sanitizes an argv operand it echoes — an invalid path operand, an unknown subcommand, an unknown hook event — uses the sanitizer for the purpose the ADR assigns it, and its bounded display is the declared behavior. A descriptor that hands a caught-error message to the write boundary with no composition at all — `handleError` in `src/interfaces/cli/agent.ts`, `src/interfaces/cli/session.ts`, `src/interfaces/cli/worktree.ts`, and the caught-error writes in `src/interfaces/cli/test.ts` — belongs to the unescaped-write class [`spx/13-cli.enabler/ISSUES.md`](spx/13-cli.enabler/ISSUES.md) tracks under "The CLI write boundary still accepts unescaped strings", with each owning node's `ISSUES.md` naming its sites. A caught-error message still written through the sanitizer remains at:

- `src/interfaces/cli/diagnose.ts` — `handleError` writes `Error: ${sanitizeCliArgument(error)}`. Owned by [`spx/54-diagnose.domain`](spx/54-diagnose.domain/diagnose.spec.md), whose spec declares the echoed manifest path and check names "sanitized before the diagnostic echo" and proves the escaping with `tests/diagnose-cli.scenario.l1.test.ts`.

**Impact:** a diagnose failure whose message exceeds 120 characters — a long manifest path, or several check names — reaches the operator truncated.

**Resolution:** in the diagnose node's own changeset, compose the diagnostic through terminal text, restate the spec assertion as escaping without a length bound, extend the l2 evidence with a long message, and remove the site from this list.

## CLI source layers carry the pre-surfaces layer names

[`spx/14-cli-composition.adr.md`](14-cli-composition.adr.md) and [`spx/13-cli.enabler/15-cli-architecture.adr.md`](spx/13-cli.enabler/15-cli-architecture.adr.md) bind every Commander descriptor to `src/interfaces/cli/{domain}.ts` and every shared capability library to `src/lib/`. The spec tree governs those same descriptors from [`spx/60-surfaces.enabler/21-cli-surface.enabler`](spx/60-surfaces.enabler/21-cli-surface.enabler/cli-surface.md), and the area projection in `spx/PLAN.md` separates Interfaces (stable consumption contracts over domains or capabilities) from Surfaces (concrete CLI, MCP, web API, and UI interaction boundaries) and names Capabilities as its own area. A descriptor — command names, option grammar, help, exit diagnostics — is a surface under that taxonomy; the source spells the layer `interfaces`, and spells the capabilities layer `lib`.

**Impact:** every new descriptor lands in a directory the taxonomy supersedes, and every rename inside `src/interfaces/cli/` (the verification family's `verify` → `verification` correction in [`spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/ISSUES.md`](spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/ISSUES.md) is the pending instance) is a move that repeats when the layer itself moves.

**Scope:** product-wide — the two ADRs, every `src/interfaces/cli/*.ts` descriptor, the CLI registry, and the `src/lib/` libraries whose capability nodes the projection lists.

**Resolution:** truth flows down, so the two ADRs change first: rename the descriptor layer to the surfaces layer and state the capabilities layer's home, reviewed as a `decompose-next` projection and passed through `adr-auditor`; then move `src/interfaces/cli/` and settle `src/lib/` in one pass with `git mv` and import updates. Until the ADRs change, new descriptors follow them as they stand. Re-enter after `spx/PLAN.md`'s configured node-kind support lands, because the surfaces area is not a valid node kind before it.

## Subprocess wrappers report a missing exit code as success

Execa leaves `exitCode` undefined when a subprocess could not be spawned or was terminated by a signal. Wrappers that normalize that value with `result.exitCode ?? 0` report such a run as a successful exit-code-zero completion to every caller that only checks `exitCode !== 0`. The release publication runner (`src/lib/release-publication/runner.ts`) and the release git-runner harness now fail such a run; the same normalization remains at:

- `src/lib/git/root.ts` — the production git runner default. Owned by [`spx/18-state.enabler`](spx/18-state.enabler/state.md).
- `testing/harnesses/with-git-env.ts`, `testing/harnesses/testing/typescript-runner.ts`, and `testing/harnesses/git/changed-paths.ts` — harness runners whose owning nodes govern their evidence.

**Impact:** a spawn failure or signal kill of `git` or a test runner can read as a clean run wherever only the exit code is inspected.

**Resolution:** in each owning node's own changeset, make the wrapper fail (or expose a distinct incomplete state) when `exitCode` is undefined, add the violating case to that node's evidence, and remove the site from this list.

## The product declares 4.0.0 with 3.2 half-applied

**Evidence:** `spx.config.yaml` declares `version: 4.0.0` and
`migratingFrom: 3.2.0`. Methodology 3.2.0 (`versions/3.2/README.md` of
`outcomeeng/methodology`) adds the per-node status claim and removes
`spx/EXCLUDE`. This tree carries 200 `spx.status.json` files and still carries
`spx/EXCLUDE` with 18 entries. The claim shape stores an `overall` field per
mechanism; 3.2 stores only per-reference outcomes and derives the mechanism
verdict when read. 114 assertions carry the 3.0 `([review])` tag.

**Impact:** the tree's own artifacts lag the declared migration source: the
status projector, the CI gate, and the excluded-node classification each run
against a mixture of pre-3.2 and 3.2 rules, and the `([review])` tags predate
both.

**Settlement condition:** `spx/EXCLUDE` is deleted after every
evidence-bearing node carries a claim seeded from a green run; the claim
writer stops storing `overall`; the `([review])` tags are rewritten to the
current audit tag; the migration source is removed when the earlier-version
inventory reaches zero.

## The managed router block names a sentinel the config rejects

**Evidence:** the `<!-- SPEC-TREE -->` router block in `CLAUDE.md` and
`AGENTS.md`, regenerated from the spec-tree plugin's instruction template,
states that when `methodology.version` is the sentinel `installed` "the
repository declares no methodology version". `src/config/methodology.ts`
accepts only an exact `MAJOR.MINOR` or `MAJOR.MINOR.PATCH` value for that
field and rejects `installed` as malformed configuration, per
[`spx/13-agent-capability-lifecycle.pdr.md`](spx/13-agent-capability-lifecycle.pdr.md).

**Impact:** an agent following the router's literal guidance treats a config
carrying `methodology.version: installed` as a valid undeclared state, while
config resolution fails before any command reads it.

**Resolution:** the sentence lives in the plugin's instruction template, so the
correction is a template change in `outcomeeng/plugins` that drops the
sentinel clause; both guides are then rendered again.
Hand-editing the generated block is not a fix: the next regeneration restores
the template text.

## Session and worktree specs assert the retired handoff and pickup flows

**Evidence:** the installed plugins ship neither a handoff nor a pickup
flow; the router's Change Lifecycle section routes continuation through the
Transitions of the Change.
Specs, a decision, and tests under `spx/36-session.enabler` and
`spx/38-worktree.domain` still name the two flows as the ones the product
serves: `spx/36-session.enabler/session.md` and
`spx/38-worktree.domain/worktree.spec.md` name them in their `SO THAT` clauses;
`spx/36-session.enabler/87-session-pick.enabler/session-pick.md` asserts that
`spx session pick` launches an agent with a `pickup <reference>` prompt;
`spx/38-worktree.domain/43-worktree-cli.capability/worktree-cli.spec.md` describes
them as the flows that invoke `spx worktree release` and `status`;
[`spx/36-session.enabler/43-session-store.enabler/21-list-json-contract.adr.md`](spx/36-session.enabler/43-session-store.enabler/21-list-json-contract.adr.md)
cites the pickup flow as a convention driver; the co-located tests under
`spx/36-session.enabler/43-session-store.enabler`,
`54-auto-injection.enabler`, `65-session-claim.enabler`, and
`76-session-cli.enabler` carry the same names. The current-head review of the
instruction-file change that retired the names from `CLAUDE.md` and
`AGENTS.md` surfaced the gap.

**Impact:** those nodes declare product behavior built on flows no installed
plugin provides, while the instruction files route continuation elsewhere; a
reader of either surface receives a different account of how a session hands
off and resumes.

**Settlement condition:** the session and worktree nodes declare their
handoff and resume behavior against the Change lifecycle and the Handoff the
`release` Transition of a Change writes, or against an SPX-owned session flow named without
the retired names, and their tests follow.

## Source-graph containment property fails on some generated inputs

`spx/25-outcomeeng.enabler/31-spec-tree.enabler/21-graph.enabler/43-source.enabler/tests/source.compliance.l1.test.ts`
— "rejects fact paths that escape or never enter the product directory" — failed after
34 runs under seed `2488147906` and passed on the next run with a fresh seed. The failure
reproduces on demand:

```bash
SPX_PROPERTY_SEED=2488147906 tsx src/cli.ts test spx/25-outcomeeng.enabler/31-spec-tree.enabler/21-graph.enabler/43-source.enabler
```

**Impact:** the containment property holds for most generated paths and fails for a shape
the generator reaches rarely, so the gate passes or fails depending on the seed. Either
the containment rule rejects a path it should accept, or it accepts one it should reject;
the seed names the exact case.

**Resolution:** replay the seed, read the shrunk counterexample, and decide whether the
defect is in the containment rule under `src/outcomeeng/spec-tree/graph/source/` or in the
generator's path domain. Fix the owning side and keep the counterexample as a scenario
alongside the property.

## Locale-dependent ordering remains in projection and listing paths

`String.prototype.localeCompare` without a pinned locale orders by the host locale and ICU build, so equal input can project in different orders across machines. The spec-context manifest (`src/lib/spec-tree/context-manifest.ts`, `src/lib/spec-tree/context-target.ts`) orders ordinally via `compareSpecContextOrdinal`; the same class remains at:

- `testing/harnesses/agent/resume.ts` — the expected resume candidate order sorts by `localeCompare`, while production resume ordering compares by code unit through `compareAgentSessionText`.

**Impact:** ordering can differ across hosts for names where locale collation disagrees with code-unit order (hyphen and dot weighting); committed projections and CI comparisons assume one order.

**Resolution:** replace each site with an ordinal code-unit comparator in the owning node's own changeset — a pinned `Intl.Collator` locale is not sufficient, because the ICU collation tables still vary by Node build independent of the locale argument. Remove this entry when the last site is ordinal.

## Validation warning baseline remains noisy

`pnpm run validate` passed on June 25, 2026 while emitting 89 ESLint warnings across source modules and testing helpers. The warning classes include `sonarjs/cognitive-complexity`, `@typescript-eslint/no-unnecessary-condition`, and `unicorn/prefer-code-point`.

Observed command:

```bash
pnpm run validate
```

Impact: the local gate succeeds, but the warning stream makes validation output harder to scan and can hide new warnings inside a large baseline.

Resolution condition: group the warnings by rule and owning node, then clear or deliberately downgrade them in coherent scoped changes. Keep each cleanup isolated from behavior changes and run the current local validation gate after each batch.

## Worktree-management PDR names git plumbing in its decision content

[`spx/15-worktree-management.pdr.md`](spx/15-worktree-management.pdr.md) carries a "Git mechanism" column in its state-class table and several `### Audit` rules that name specific git commands (`git rev-parse --git-common-dir`, `git rev-parse --show-toplevel`, `git config --get core.bare`) and a code-naming constraint (root-resolution helper-name alignment). A PDR audit argued these describe how root resolution is implemented rather than what users observe, and belong in [`spx/17-state.adr.md`](17-state.adr.md).

**Impact:** Contestable. The PDR/ADR boundary is product-relative (`what-goes-where`): for a developer harness whose observable contract is where shared state resolves across worktrees, pinning the resolution rule in the PDR is defensible. The same content passed property-quality, consistency, atemporal-voice, and tag-mechanics checks. This established structure applies across capabilities.

**Scope:** Product-root PDR + `17-state.adr.md`; belongs to a dedicated methodology-cleanup change.

**Resolution:** Decide whether the git-mechanism naming stays as the PDR's observable resolution contract or moves into [`spx/17-state.adr.md`](spx/17-state.adr.md), then either close this note or re-home the mechanism content across the PDR and the state ADR in one coherent pass and re-run the PDR and ADR audits.

## Enabled tests still contain manifest-tracked test-owned named constants

The TypeScript testing guidance forbids test-owned named constants. Several enabled tests still carry them. `spx/no-test-owned-domain-constants` now catches this class, and `eslint.test-owned-constant-debt-nodes.json` downgrades existing debt nodes to warnings during migration. Examples observed during the strict lint cleanup:

- `spx/41-validation.enabler/32-typescript-validation.enabler/tests/support.ts` exports `TYPESCRIPT_VALIDATION_TEST_FILE`
- `spx/41-validation.enabler/32-typescript-validation.enabler/32-lint.enabler/tests/lint.integration.test.ts` declares output marker constants

The spec-tree fixture support now lives in `testing/generators/spec-tree.ts`; audit that generator as source-side test-data API debt, separate from enabled-test constant cleanup.

Observed while verifying the spec-tree boundary correction on May 1, 2026: `pnpm run validate` passed and reported 231 `spx/no-test-owned-domain-constants` warnings from the existing debt manifest.

**Resolution:** Convert each case to source-owned constants, source-side test-data generators, or inline assertion data as required by the testing guidance, then remove the owning node from `eslint.test-owned-constant-debt-nodes.json`.

## Literal-reuse and test-owned literal cleanup remains

Literal-reuse cleanup spans product config, CLI help text, value allowlist tests, and enabled spec-tree test files. Current `spx.config.yaml` uses the `validation` section and no longer carries the retired literal allowlist structure. The `--allowlist-existing` CLI description and value-allowlist test titles now name `validation.literal.values.include`.

One concern remains:

1. **ADR-21 test literal ownership** — Some findings reflect test-owned semantic constants per [21-typescript-conventions.adr.md](spx/41-validation.enabler/32-typescript-validation.enabler/21-typescript-conventions.adr.md): output markers, CLI flag strings, and spec-tree file-extension constants. ADR-21 requires source-owned values or generated fixture data instead of duplicated test-owned constants.

**Scope:** Multi-node; clean up one owning subtree at a time.

**Resolution:** For each finding, classify the literal — source-owned value, generator input, or fixture data. Export source-owned values from the owning module, generate variable inputs through `fast-check`, or move durable real-world data to fixture files. Validate each owning subtree end-to-end after cleanup.

## PDR-11 scope does not cover testing

[`spx/41-validation.enabler/11-tool-based-validation.pdr.md`](spx/41-validation.enabler/11-tool-based-validation.pdr.md) governs aggregate-vs-leaf tool naming under the validation subtree. The same principle applies to `41-test.enabler/` (aggregate tool-agnostic, leaves name tools — pytest, vitest), but the PDR's explicit scope excludes testing.

**Resolution:** Either move the PDR to product root with broader scope ("every spec under `41-validation.enabler/` and `41-test.enabler/`"), or author a sibling PDR for testing. Scope: follow-up work.

## Product-level audit assertions need testability review

PR #138 migrates product-level assertions in [spx.spec.md](spx.spec.md) from the legacy `[review]` marker to `[audit]`. Review identified product-level compliance assertions whose mechanism may be deterministic `[test]` evidence instead: CLI latency after process startup, deterministic spec-tree context ingestion, `spx.config.{toml,json,yaml}` governance, persisted execution state, product-root resolution via `git rev-parse` with `$PWD` fallback, and no network access for core operations.

**Impact:** Keeping testable product behavior under `[audit]` weakens the spec-test map and conflicts with the rule that `[audit]` is judgment evidence, not a placeholder for behavior the product can verify.

**Resolution:** Revisit each product-level `[audit]` assertion and reclassify any deterministic behavior to `[test]` with co-located product-root evidence. Start with the CLI latency, deterministic context ingestion, config governance, persisted execution state, `git rev-parse` fallback, and no-network core-operations assertions. Keep judgment-only product properties as `[audit]`.

## Test assertion flow lives in harnesses instead of executed test files

**Local Change prototype delivery exception (2026-09-15).** The operator approved extending the prototype deferral to `spx/23-spec-tree.enabler/32-spec-tree-source.enabler`. Its test-evidence audit at `66af1894f74ee251d4d20439e29322e9ed6f0b7e` returned `REJECTED`, findings `f-001` through `f-006`: all four linked test files delegate their six asserted behaviors to `testing/harnesses/spec-tree/spec-tree-source.ts`. The verdict remains rejected. This exception permits prototype delivery with that assertion-ownership defect; it does not waive deterministic failures, new functional or safety defects, review, or CI. Revisit when the source-adapter harness is migrated to test-owned predicates or when the prototype is retained beyond its current phase. The CI filename collision was separately repaired in the same checkpoint: the negative evidence case uses the product-document suffix, and all 13 node tests plus source validation pass.

Some executed `spx/.../tests/*.test.ts` files delegate their assertion flow to `register*()` or `assert*()` functions in `testing/harnesses/`. The issue includes register-suite modules such as `testing/harnesses/literal/output-modes-scenario.ts`, `testing/harnesses/session/session-identity-scenarios.ts`, and `testing/harnesses/process-lifecycle/compliance.ts`, plus assertion functions in `testing/harnesses/verify/harness.ts`.

The verification-subtree instance, its related canned Git responses, repair scope, and operator-approved separation from the local Change draft prototype are recorded in `spx/34-verification.enabler/32-verify.enabler/ISSUES.md`. The 2026-09-08 inspection found 25 verification test files importing that shared module; this is a subtree inventory, not a product-wide count.

[`spx/12-test-infrastructure.adr.md`](12-test-infrastructure.adr.md) requires executed spec-tree test files to own the assertion flow, and the `what-goes-where` methodology reference states test infrastructure does not contain test assertion code. The register-suite-in-harness shape inverts that boundary: the harness owns the suite and the `tests/` file owns nothing. Sibling nodes such as [`spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/21-detection.enabler`](spx/41-validation.enabler/32-typescript-validation.enabler/32-literal-reuse.enabler/21-detection.enabler) keep `describe`/`it`/`expect` directly in their `tests/*.test.ts` files, so the pattern is inconsistent product-wide.

**Impact:** Each node's `tests/` directory no longer carries the node's evidence; assertion titles and structure sit one indirection away from the node. Cross-file duplication analysis reads test-suite duplication as harness duplication.

**Scope:** Product-wide, repaired one owning subtree at a time. Move each `register*()` or `assert*()` function's behavioral predicates into the node's executed `tests/*.test.ts` callbacks. Keep resource lifecycle, operation observations, and seed and run-count machinery in the harness; inspect expected-value construction for independent ownership. Retire redundant scenario/compliance duplicates as encountered, and run each node's tests plus its test-evidence audit after the move. Recount the affected callers when selecting a subtree rather than treating an earlier inventory as the current scope.

## The shipped passing-scope list definition is narrower than this product's EXCLUDE practice

`methodology/4.0/{coding-agent}/spec-tree/skills/understand/references/status-claims.md`
(`<passing_scope_list>`, line 55) defines the passing-scope list as "a committed
file naming nodes whose evidence exists while their implementation is absent".
All fourteen entries in [spx/EXCLUDE](EXCLUDE) are Declared instead: none carries
a file under its `tests/` directory, and several link tests their spec names but
that do not exist on disk, among them
[spx/33-harness-environment.substrate/54-plugin-bootstrap.substrate](spx/33-harness-environment.substrate/54-plugin-bootstrap.substrate)
and [spx/57-methodology-lifecycle.enabler](spx/57-methodology-lifecycle.enabler).
This product's own EXCLUDE header already states the broader rule: entries are
omitted "while implementation or referenced evidence is absent".

**Impact:** the shipped definition and this product's practice disagree about
which node states the list admits, so the file reads as fourteen conformance
violations against a contract it was never written to satisfy.

**Resolution:** the definition lives in the methodology tree fetched verbatim
from `outcomeeng/plugins`, held byte-identical by the conformance assertion of
[spx/25-outcomeeng.enabler/31-methodology-plugin.enabler](spx/25-outcomeeng.enabler/31-methodology-plugin.enabler),
so it is never corrected in this repository. Either the upstream definition
widens to admit nodes without evidence and arrives through a later fetch, or each
entry gains the evidence its spec links and graduates. Graduating an entry
regenerates the committed `spx.status.json` through the projector; never
hand-write the outcome values.

## The agent-harness placement rules carry no implementing evidence

[spx/33-harness-environment.substrate/15-agent-harness.pdr.md](spx/33-harness-environment.substrate/15-agent-harness.pdr.md) states four placement
rules as `Test.Compliance` rows: every write spx makes of a
marketplace, plugin, or skill targets the agent home spx sets; spx never
writes into an agent harness's user scope; a plugin, plugin cache, or marketplace
clone found under the repository is reported as a defect naming the path and the
agent home it belongs in; and no repository ignore rule admits installed plugin,
skill, or marketplace content as tracked.

**Impact:** each row names testable evidence, and none of the four rules has an
implementing spec assertion backed by a test. A reader takes the rules for
verified behavior when only the fourth is even exercised, and then only
incidentally, by the removal of the `.codex/skills/*` ignore exception.

**Resolution:** the capability writes belong to
[spx/33-harness-environment.substrate/54-plugin-bootstrap.substrate](spx/33-harness-environment.substrate/54-plugin-bootstrap.substrate),
whose implementation is absent and whose node is excluded, and the repository
scan belongs to
[spx/54-diagnose.domain/43-marketplace-install.capability](spx/54-diagnose.domain/43-marketplace-install.capability),
whose [`ISSUES.md`](spx/54-diagnose.domain/43-marketplace-install.capability/ISSUES.md) records it as a pending item. Both nodes carry the work. Retagging
the rules `[audit]` would misclassify deterministic behavior, so they stay
`[compliance]` and the implementing nodes supply the evidence when their packets
run. The tracked-content rule is the cheapest to close first: it reads the
repository's own ignore rules and needs no new capability.

## The load wait sits outside the commands that need it

Every test, evaluation, build, and validation command is preceded by a separate
waiter the agent harness invokes, and nothing in spx enforces that. The waiter
belongs inside the product: `spx test` and `spx validation` wait for the host to
be ready before dispatching work, and a `spx wait-for-load` command exposes the
same wait for callers that need it on its own, so a harness-side waiter becomes a
thin call rather than the enforcement point.

**Impact:** the wait is advisory. An agent that forgets it starts a heavy run on a
saturated host, and no command refuses. Placing the check outside the commands
also puts the readiness policy where the product cannot verify it.

**Resolution:** author the wait as product behavior under `spx/41-test.enabler`
and `spx/41-validation.enabler`, with the command surface under
`spx/13-cli.enabler`. The readiness predicate reads more than load averages: a
waiter that observes only the one-, five-, and fifteen-minute averages against
the logical CPU count reports ready while memory is exhausted, and a run started
on that signal is killed rather than slowed.

## The README's release procedure has no governing node

`README.md` "Publishing a Release" states the operator-facing release procedure — the four phases `spx/local/merging.md` declares under Deploy and Release. No spec assertion or linked test governs that prose: [`spx/26-release.enabler/32-documentation-sync.enabler`](spx/26-release.enabler/32-documentation-sync.enabler/documentation-sync.md) names the README only as the default target of `spx release docs sync`, whose contract is rewriting product release-version references, and no other node names the file.

**Impact:** an overlay change that alters the release sequence invalidates the README's guidance with no verification that exposes the drift; the two are kept aligned by hand under the touched-file rule.

**Scope:** `README.md` "Publishing a Release"; `spx/local/merging.md` Deploy and Release; [`spx/15-worktree-management.pdr.md`](spx/15-worktree-management.pdr.md).

**Resolution:** decide which node owns the human-facing release procedure — a release node whose assertion names `README.md` "Publishing a Release" as the human form of the overlay's Release sequence, or an audit rule on the PDR — and link it, so a later overlay change reaches the README through governed context instead of a manual sweep.

## The file-not-found predicate is declared in every module that needs it

`ENOENT` is compared, and an error-code predicate declared, module by module: `src/lib/state-store/index.ts` exports `hasErrorCode` and `ERROR_CODE_NOT_FOUND`, while `src/config/index.ts`, `src/lib/spec-tree/index.ts`, `src/lib/methodology/tree-resource.ts`, `src/commands/release/release-notes-filesystem.ts`, `src/commands/release/product-context.ts`, `src/test/languages/typescript.ts`, `src/domains/session/types.ts`, `src/domains/agent-environment/runtime-config.ts`, and `testing/harnesses/release/agent-runner.ts` each declare the code or the predicate again.

**Impact:** a change to how a missing file is recognized — the code set, the narrowing — is repeated in every module, and a module can drift from the others without any test noticing.

**Settlement condition:** one product-owned home exports the not-found code and the error-code predicate, every listed module imports it, and no module under `src/` or `testing/` declares the code or the predicate again.

## The managed router promises an undeclared author command

**Evidence:** the managed "Product Commands" section in both `AGENTS.md` and
`CLAUDE.md` says the product's own instructions declare an `author` command
to rebuild or regenerate artifacts after a spec, test, or implementation file
changes. Neither root guide declares that command. The guides name build and
validation commands without assigning one to the author phase.

**Impact:** a workflow that requires the product's author command cannot resolve
which command fulfills that phase from the root instructions.

**Settlement condition:** the product declares its author-phase command in the
shared authored instructions, or the plugin's router contract is revised and
both managed blocks are regenerated so their command promise matches the
product's declarations.

## Changed testing modules reach no owning-node evidence audit

**Evidence:** the approval of `spx/23-spec-tree.enabler/32-spec-tree-source.enabler` at `f5801f4f3` (`0c29211f4` rebased) judged an earlier content of `testing/generators/spec-tree/naming-schema-version.ts`, which its residual-retention tests import and which a later round on `spx/54-diagnose.domain/43-methodology-context.capability` rewrote. The module's owner is `spx/23-spec-tree.enabler/29-filename-grammar.enabler`, whose evidence audit judges its current content. No evidence audit judges the config generators under `testing/generators/config/`, because their owning node `spx/16-config.enabler` declares `malleability: spec` and carries no evidence audit of them. The owning-node reading is that a changed `testing/` module is judged by the evidence audit of the node that owns the behavior it mediates, and by the changes review where no such audit exists.

**Impact:** a change to a testing module can read as judged when the approval that judged it belonged to a different node and to an earlier content of the module, and a module under a spec-malleable node is judged by no evidence audit.

**Settlement condition:** each changed `testing/` module names the node whose audit judges it, the spec-malleable config node either carries evidence audited under its own node or its generators are recorded as judged by the changes review, and an approval records which module contents it judged.

## 19 evidence approvals of December 24, 2026 are copies of older judgments

**Evidence:** between 23:17 and 23:19 UTC, 19 evidence judgments were sealed at `1e3ba7c28` by copying the verdict of an older run. The files were compared with the judged text, and no test was judged anew. The `spx.status.json` of each Node below cites the copy, on `main` at `c1a2960e3`.

| Node                                                                                                   | Run the status file cites              | Run it was copied from                 |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------- | -------------------------------------- |
| `spx/13-cli.enabler`                                                                                   | `2026-12-24_23-17-47-091-8663d7e7104d` | `2026-12-24_22-30-26-830-a6ea9edc2d43` |
| `spx/31-spec-domain.enabler/21-node-status.enabler`                                                    | `2026-12-24_23-18-09-749-c18ad86a458a` | `2026-12-24_20-27-02-823-e5fcd77e9e84` |
| `spx/31-spec-domain.enabler/21-node-status.enabler/32-node-status-test-support.enabler`                | `2026-12-24_23-18-08-942-679147c3c9b1` | `2026-12-24_20-33-26-682-ac2b8adbb378` |
| `spx/34-verification.enabler/32-verify.enabler/37-scope-reconciliation.enabler`                        | `2026-12-24_23-18-12-108-8e11f9ddd3de` | `2026-12-24_20-02-17-494-3ac08a899117` |
| `spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/21-audit-evidence-model.enabler`       | `2026-12-24_23-18-00-484-1b540d81326d` | `2026-12-24_20-58-39-077-f1db488a0620` |
| `spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/32-audit-run-projection.enabler`       | `2026-12-24_23-17-53-515-3ca1222186f0` | `2026-12-24_22-30-34-052-b9617481a67b` |
| `spx/34-verification.enabler/32-verify.enabler/65-probe-evidence-model.enabler`                        | `2026-12-24_23-18-02-286-23b2f75baf97` | `2026-12-24_20-58-36-571-e05af9d5ee0b` |
| `spx/34-verification.enabler/32-verify.enabler/65-review.enabler/32-review-run-projection.enabler`     | `2026-12-24_23-17-55-311-d55e643d37d2` | `2026-12-24_22-30-36-063-ec8ed5399950` |
| `spx/34-verification.enabler/32-verify.enabler/65-test-evidence-model.enabler`                         | `2026-12-24_23-18-03-752-481e65d7feec` | `2026-12-24_20-35-53-263-e63831bb80d5` |
| `spx/34-verification.enabler/32-verify.enabler/76-batch-sealing.enabler`                               | `2026-12-24_23-17-56-796-cddeb55803a9` | `2026-12-24_22-30-37-672-76c7bd700efa` |
| `spx/34-verification.enabler/43-execute.enabler`                                                       | `2026-12-24_23-17-52-289-398222626612` | `2026-12-24_22-30-32-562-e636d81f348e` |
| `spx/41-test.enabler`                                                                                  | `2026-12-24_23-18-05-085-46c8ec9e0a5f` | `2026-12-24_21-13-47-791-6371fc092ced` |
| `spx/41-test.enabler/21-typescript-test.enabler`                                                       | `2026-12-24_23-18-13-954-55b347ecc805` | `2026-12-24_20-34-26-859-e28e1e05bb14` |
| `spx/41-test.enabler/43-last-run-evidence.enabler`                                                     | `2026-12-24_23-18-18-323-a03a5ea6ae12` | `2026-12-24_20-26-45-787-a76e220d5b5d` |
| `spx/41-test.enabler/85-agent-test-output.enabler`                                                     | `2026-12-24_23-18-20-342-4f1fd75bd0c8` | `2026-12-24_20-33-33-958-bd3fc6046bd0` |
| `spx/41-test.enabler/90-targeted-execution.enabler`                                                    | `2026-12-24_23-17-51-188-6e6e52772f19` | `2026-12-24_22-30-31-324-adf7887e08a7` |
| `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-execute-run.enabler`        | `2026-12-24_23-18-07-105-8a26332c3bd9` | `2026-12-24_20-58-33-858-70e57ef06db6` |
| `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler`         | `2026-12-24_23-17-58-084-00d533a9c39c` | `2026-12-24_22-30-39-076-b96d21afed42` |
| `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-verification-input.enabler` | `2026-12-24_23-18-08-050-68e647220f36` | `2026-12-24_20-35-55-113-cf8bcc859ddb` |

Four of these Nodes have had a new evidence Audit since, and all four were rejected:

- `spx/34-verification.enabler/43-execute.enabler`: run `2026-12-28_10-02-46-171-4f2d770e6c44`, judged on `main` at `9719bc8d4`, 12 blocking findings, all in the tests.
- `spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/32-audit-run-projection.enabler`: run `2026-12-28_10-10-02-754-554332fc4dec`, judged on `main` at `9719bc8d4`, 11 blocking findings, all in the tests.
- `spx/31-spec-domain.enabler/21-node-status.enabler`: run `2026-12-28_11-00-36-589-139ca7b1a655`, judged on the branch `apply/1055` at `b837dde76`, 8 blocking findings.
- `spx/31-spec-domain.enabler/21-node-status.enabler/32-node-status-test-support.enabler`: run `2026-12-28_10-57-04-847-40fa3f600e1b`, judged on the branch `apply/1055` at `b837dde76`, 3 blocking findings.

The code faults behind five of the last eleven findings are the subject of outcomeeng/changes#2163. One finding, on the case list of the readable-slug property, concerns the branch alone. The other five gaps stand in the tests on `main` too:

- `tests/assertion-audit-fold.mapping.l1.test.ts` of `spx/31-spec-domain.enabler/21-node-status.enabler`: every recorded finding is a blocking one, so a fold that fails a unit for any finding passes.
- `tests/claim-comparison.compliance.l1.test.ts` of the same Node: a differing read set only ever gains a path, and no case has a `compositePin` on one side alone.
- `tests/node-status.property.l1.test.ts` of the same Node: all generated cases of the pinned-entry property share one repository, and the expected value comes from the claim that earlier cases wrote.
- `tests/node-status-test-support.property.l1.test.ts` of `spx/31-spec-domain.enabler/21-node-status.enabler/32-node-status-test-support.enabler`, the status-writer tree: `toEqual` ignores a key whose value is `undefined`, so a resolver that returns a stale reference as `undefined` passes.
- The same file, the classification tree: the resolver is asked only after the evidence is recorded, so one that never reads the recorded evidence passes.

Whether the other 15 originals missed a fault is not checked.

**Impact:** a copy carries the date, the commit and the word `approved` of a new Audit, so a reader of the status file takes it for one. No report may lean on these approvals.

**Settlement condition:** each Node has a new evidence Audit that read its tests, their support and the code; its row leaves this table then.
