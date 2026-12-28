# Issues: verify

## The verify module-structure decision carries no no-mocking rule of its own

The audit of [`spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md`](spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md) at `8942b1e2389757baedd91b6ecf68487993d061a7` returned `REJECTED` with the `missing-testability` finding: its Audit rules demand injected dependencies and set no boundary against mocks, which leaves the TypeScript testability constraint incomplete.

The root decision [`spx/12-test-infrastructure.adr.md`](spx/12-test-infrastructure.adr.md) prohibits `vi.mock()`, `jest.mock()`, framework module replacement, and filesystem replacement in place of the production boundary under test. That rule reaches the verify Node by index. The decision in its 4.0 form names neither the rule nor the root decision. Its audit `2026-12-28_03-17-20-066-dc8d60ec1ce4` approved it without a finding and says nothing on the placement of the rule.

**Impact:** a later audit of the decision that composes the TypeScript standards can reject it again, because the rule stands in the root decision alone.

**Settlement condition:** a Change frames either the auditor's reading of the root rule or a reference to it from this decision, and the audit that follows accepts the placement by name.

## Shared verification harness owns test predicates and unclassified Git doubles

`testing/harnesses/verify/harness.ts` contains behavioral assertions and complete exported `assert*` test bodies. `assertFinishReportMatchesJournal` compares expected projection fields and throws on mismatch; functions such as `assertCallerDrivenRunAdvertisesEvidenceAppendActions` execute `expect` assertions. The executed test files must own those predicates under [`spx/12-test-infrastructure.adr.md`](spx/12-test-infrastructure.adr.md) and the TypeScript test standards.

The same module's `verifyGitDeps` returns canned product-directory, branch, HEAD, and changed-file responses, and a canned changeset head commit through the commit-peel line `if (isCommitPeelQueryFor(args, scenario.head)) return gitSuccess(scenario.rangeHeadCommit);`, which answers `rev-parse --verify --end-of-options <head>^{commit}` without Git. `verifyDeps` installs it for ordinary lifecycle cases without naming a testing-methodology exception. The real temporary Git repository used by `testing/harnesses/verify/audit-fixtures.ts` provides an existing resource pattern to assess for those cases.

Later test-evidence audits cite these sites of `testing/harnesses/verify/harness.ts` as instances of the predicate-ownership class. The sites lie outside the diff of the changesets under audit.

- The `vitest` `expect` import, the exported `assert*` helpers such as `assertFinishReportMatchesJournal`, `assertCallerDrivenRunAdvertisesEvidenceAppendActions`, and `assertSpxDrivenRunAdvertisesNoEvidenceAppendAction`, and expected values built inside the harness. Cited by audit run 1 of [`spx/34-verification.enabler/32-verify.enabler/21-run-context.enabler`](spx/34-verification.enabler/32-verify.enabler/21-run-context.enabler/run-context.md) at `65e35d2b15b8ca92dd8afdc0ee5f4b95bf67d272`, and by the test-evidence audits of [`spx/34-verification.enabler/32-verify.enabler/32-evidence-append.enabler`](spx/34-verification.enabler/32-verify.enabler/32-evidence-append.enabler/evidence-append.md) and [`spx/34-verification.enabler/32-verify.enabler/43-terminal-projection.enabler`](spx/34-verification.enabler/32-verify.enabler/43-terminal-projection.enabler/terminal-projection.md). That run's WARNING `f-009` repeats this entry. That node's other findings are recorded in its own `ISSUES.md`.
- Harness-owned expected diagnostic tokens: `observeRejectedVerificationArgs` takes `expectedDiagnosticToken` and returns it beside the captured standard error, and `observeVerificationLifecycleOutsideRunRejection` and `observeNonNounLocalEvidenceRejection` select the token they pass it. Cited by the test-evidence audits of node [`spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler`](spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler/record-run.md), most recently at `70f9a42a63128bea7607eb5219c42656ad1e8eda`.
- The `expect` import and the `assert*` verdict helpers, reached through the run-list evidence chain: `tests/run-list.scenario.l2.test.ts` and `tests/run-list.compliance.l2.test.ts` import `testing/harnesses/verify/built-cli.ts`, which imports `withChangeRunsRepository` from `testing/harnesses/verify/change-runs.ts`, which imports `createRecordingStreamSink` from this module. The defect lies in this module; the run-list predicates stay in the linked tests. Cited by finding `f-002` of the test-evidence audit of node [`spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler`](spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/verification.md) at `70f9a42a63128bea7607eb5219c42656ad1e8eda`.

Both patterns exist in the base branch of the local Change draft prototype. That changeset's net edit to the shared module removes the unused `finishTestRunWithSuppliedMetadata` helper; it introduces neither pattern. An inspection on 2026-09-08 found 25 test files under `spx/34-verification.enabler/32-verify.enabler` importing the shared module. The product-wide assertion-ownership issue remains in `spx/ISSUES.md`; this entry owns its verification-subtree instance and the related Git-boundary issue.

**Repair scope:** inventory the called assertion functions and their owning tests, move behavioral predicates into those test callbacks, and retain observation and resource APIs in the harness. Use real Git for ordinary lifecycle cases, the changeset head-commit resolution the commit-peel line answers among them, so `isCommitPeelQueryFor` and its canned response leave the harness. Keep a controlled dependency only where a named testing-methodology exception applies, documenting the exception and preserving its typed boundary. Migrate one coherent lifecycle concern at a time; run its focused checks and audits before proceeding.

**Disposition:** the operator approved separate maintenance on 2026-09-08. This broader repair is deferred from the first-use local Change draft prototype. Revisit when scheduling verification-harness maintenance or before a subsequent change extends the affected shared lifecycle harness. The prototype's new real-Git fixture harness remains in use.

## Local Change prototype audit limitations and delivery exception

The inspected source and evidence subject is `c9b565f798325fa11b69e76828f2ca00ee3a8465`. Build, source validation, and 158 focused tests passed. The audit evidence model and terminal-reason evidence audits approved it. The CLI and storage evidence audits rejected the gaps recorded in `spx/25-outcomeeng.enabler/31-changes.enabler/ISSUES.md`.

Implementation audit `2026-09-08_06-18-55-520-09b5a967319d` sealed as `rejected` after recording 95 coverage units and three findings: the shared assertion ownership and Git-double issues above, plus the constant-only draft-command generators. Earlier empty implementation-audit runs establish no coverage.

The audit-run-projection evidence auditor confirmed the selector enumeration repair, then returned an incomplete-audit rejection. It reported 316 resolved dependency modules with unfinished inspection and withdrew unsupported earlier inspection claims. That result is an audit execution limitation, not evidence of a defect in the projection implementation. A later audit must finish the required inspection and record an accurate inventory before claiming approval.

On 2026-09-08 the operator authorized keeping the wider harness repair separate, recording the remaining test issues, and merging the prototype without further test refinement. This is an explicit delivery exception for these recorded rejected and incomplete audits over the unchanged source and test content; it is not an approval verdict. Subsequent coordination-note updates carry the disposition forward. Deterministic failures, new functional or safety defects, changeset review, and the remaining merge and release checks still require their ordinary handling.

**Revisit condition:** before relying on these audits as approval evidence, or when the prototype is retained beyond its first-use evaluation. Complete the missing audit inspection and reassess the deferred evidence against the then-current contract. Keep verification records outside Change bodies and metadata.

## `status` next-actions advertise evidence actions without registered validators

`projectVerifyRun` (`src/domains/verify/verify.ts`) advertises an unsealed run's next actions
through `unsealedNextActionsForDriveMode`: a caller-driven run gets the full static
`UNSEALED_NEXT_ACTIONS` list (including `finding add`), and an spx-driven run drops the caller
evidence-append actions. For a caller-driven run the list is static regardless of verification
type. The public lifecycle rejects unsupported verification types at `start`, and evidence-add
operations reject a started run type that has no registered validator for the requested evidence
kind, so a launcher that followed `status` for such a type would attempt an action the API rejects.

Current verification-type vocabulary (`VERIFY_VERIFICATION_TYPE`) contains `audit`, `review`,
`test`, and `probe`. All four evidence boundaries register `scope`, `finding`, and terminal validators, so
`scope add` and `finding add` are legal for every constructible run and the advertised next
actions are correct. The gap surfaces when an additional caller-driven verification type registers
only part of the evidence-action surface. Decide whether `status` and `render` next actions filter
`scope add` and `finding add` by the run type's registered evidence validators before adding such a
type, and add the covering assertion then.

The spx-driven command path (`spx verification <type> run`, per
[`spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md`](spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md)) raises the same
gap on the command surface rather than the validator registry: spx opens, streams, and seals such a
run within one invocation, so no caller ever appends to it. A run left unsealed by an aborted
invocation would still advertise `scope add` and `finding add` — actions no caller should invoke on
a run spx drives. **Resolved and implemented:** `unsealedNextActionsForDriveMode` filters the next
actions by the run's drive mode, recorded at `start`, so an unsealed spx-driven run advertises no
caller evidence-append action — declared in `run-context.md` of
`21-run-context.enabler` (`start` records drive mode) and in `drive-mode-actions` of `terminal-projection.md` in
`43-terminal-projection.enabler` (status and render filter by it), consumed by
`spx/34-verification.enabler/43-execute.enabler`, and covered by
`spx/34-verification.enabler/32-verify.enabler/43-terminal-projection.enabler/tests/verify-drive-mode.compliance.l1.test.ts`.
Seal-on-abort is best-effort only — a `SIGKILL` runs no cleanup — so the drive-mode filter, not
sealing, is the mechanism.

## A generic journal seal of a verify run desyncs the run's projected sealed state

`projectVerifyRun` (`src/domains/verify/verify.ts`) folds `sealed` from the
presence of a terminal-completion event, as the rules `status-fold` and
`terminal-event-closes-run` of [`spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md`](spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md)
demand: the terminal event closes a run, whether or not the journal's seal marker is
written. The generic `spx journal seal --type <verification-type>
--run <run-token>` verb (`src/interfaces/cli/journal.ts`) can seal a verify run's
journal directly, writing the physical seal marker without a terminal-completion
event. The projection then reports `sealed: false` and lists `finish`,
`scope add`, and `finding add` as legal next actions, yet every one fails at
the journal layer with `JOURNAL_ERROR.SEALED` — the run is permanently unfinishable
while its own projection claims otherwise.

Cross-node, and not fixable inside the projection: `projectVerifyRun` receives only
the event history, and a physically-sealed-without-terminal run is indistinguishable
from an unsealed run from events alone, so detecting the state there would require
reading the physical marker, and `status-fold` lets the projection read the event history alone. The resolution is
a design decision spanning the journal substrate and the verify lifecycle — either
refine the rule `status-fold` and have `resolveExistingRun` treat a physically-sealed,
terminal-event-absent verify run as a distinct diagnosable state, or add and enforce a
rule preventing `spx journal seal` from targeting a verify-owned run scope directly.
Settle it against the journal-surface node (`spx/60-surfaces.enabler/21-cli-surface.enabler/21-journal.enabler`)
and the verify module-structure ADR before implementing. Surfaced by changes-reviewer
on PR #346.

## The verify module names diverge from the command domain they compose

[`spx/14-cli-composition.adr.md`](spx/14-cli-composition.adr.md) places a command domain's three layers at
`src/domains/{domain}/`, `src/commands/{domain}/`, and `src/interfaces/cli/{domain}.ts`. This
domain registers under the name `verification` — its `Domain.name` is the root command name — while
its modules are `src/domains/verify/`, `src/commands/verify/`, and `src/interfaces/cli/verify.ts`,
so `{domain}` and the module segment disagree. [`spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md`](spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md)
records the paths of the domain and the command modules, and
[`spx/34-verification.enabler/18-verification-command-modules.adr.md`](spx/34-verification.enabler/18-verification-command-modules.adr.md)
the path of the descriptor, so both decisions depart from the composition ADR in the same way.

Renaming the three module segments to `verification` reconciles them, and touches every importer of
the verify domain, the CLI registry, and the verify test harness. Settle whether the composition
ADR's `{domain}.ts` rule binds the module segment to the registered domain name, or admits a module
name that differs from the command name, before renaming.

## External values reach the terminal without control-byte escaping

This node's terminal output path passes values that originated outside the product's own source straight to the process streams. [`spx/13-cli.enabler/15-cli-architecture.adr.md`](spx/13-cli.enabler/15-cli-architecture.adr.md) makes escaping a property of the composed value: an externally-originated segment is escaped where it is embedded, through the `src/lib/terminal-text/` primitive, while product-authored segments keep their bytes so styling and line structure survive. This node predates that invariant and has not migrated to it.

**Migrated:** the evidence-payload and terminal-completion rejection path. `src/domains/verify/rejection-report.ts` composes that block through `src/lib/terminal-text/`, escaping the caller-supplied verification type while the labels, the validator reason, and the block's line structure stay product-authored.

**Unescaped sites:**

- `src/interfaces/cli/verify.ts` — every non-rejection result reported through `src/interfaces/cli/lib/stream-report.ts`: the start, input, status, render, and finish reports, carrying git refs, journal file content, and stdin or file payloads
- `src/commands/verify/cli.ts` — the run-not-found, payload-read, and append-failure diagnostics, which interpolate caught-error messages and selector values into a plain string

**Impact:** a value carrying an escape byte (`0x1b`) can reposition the cursor, recolor the terminal, or clear the screen; a value carrying a line feed can forge an additional diagnostic line that reads as if spx emitted it. Whoever controls the named origins controls those bytes.

**Resolution:** compose the remaining terminal-destined text through `src/lib/terminal-text/`, declaring each interpolated value authored or external at the point of composition; then add the node's own compliance assertion and co-located evidence that a control-byte-bearing value renders escaped. [`spx/54-diagnose.domain`](spx/54-diagnose.domain/diagnose.spec.md) carries the migrated shape and its evidence, and `src/domains/verify/rejection-report.ts` now carries it for the rejection path.

**Revisit condition:** before the next changeset touching one of the named unescaped sites.

## The close-audit probe gate reads files, git, and the environment inside the domain layer

`src/domains/verify/probe-close-gate.ts` imports `nodeFileTree` from `src/lib/file-system/file-tree.ts`, `readProductConfigFile` from `src/config`, and `changedPathsForCommittedRange` and `classifyRevisionCommit` from `src/lib/git/`, and reads the product's files and commits through them. `resolveProbeTrustedPublicKey` in the same module reads `process.env`. A caller can supply the file tree, the environment, and the git runner; the module falls back to the real file tree and the real environment where it supplies none. The rule `domain-without-access` of [`spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md`](spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md) forbids a module of `src/domains/verify/` to access the filesystem, a git process, or a process global.

**Impact:** an audit of the code against that rule rejects this module, and a caller that leaves a dependency out gets the real one without a sign.

**Settlement condition:** the module decides from values it receives, and the reads of files, of git, and of the environment stand in `src/commands/verify/` behind injected dependencies.

## The run-set architecture names the wrong decision for the one descriptor

[`spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler/21-run-set-architecture.adr.md`](spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler/21-run-set-architecture.adr.md) says that `src/interfaces/cli/verify.ts` is the sole descriptor of the family per [`spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md`](spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md), and that a surface of its own would create the second descriptor that decision forbids. The rules `one-descriptor` and `no-second-descriptor` stand in [`spx/34-verification.enabler/18-verification-command-modules.adr.md`](spx/34-verification.enabler/18-verification-command-modules.adr.md). The module structure decision points there from `no-command-registration` and forbids no second descriptor itself.

**Impact:** a reader who follows the citation finds the rule only through the pointer.

**Settlement condition:** the run-set architecture names the decision that holds the two rules, at the latest when it takes its 4.0 form.

## The descriptor of the verification family imports constants of the verify domain

`src/interfaces/cli/verify.ts` imports vocabularies and field constants from `src/domains/verify/batch-seal`, `payload-fields`, and `verify`. The rule `one-descriptor` of [`spx/34-verification.enabler/18-verification-command-modules.adr.md`](spx/34-verification.enabler/18-verification-command-modules.adr.md) says that the descriptor imports command handlers rather than domain internals, and does not say whether a vocabulary is an internal.

**Impact:** two audits of the descriptor can reach opposite verdicts on the same imports.

**Settlement condition:** the rule names what of the domain the descriptor may import, and the imports meet it.
