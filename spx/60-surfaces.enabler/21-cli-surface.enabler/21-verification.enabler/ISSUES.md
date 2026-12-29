# Known Issues

> Coordination note, not product truth. Reconcile against `verification.md`, the children's specs, [`spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md`](spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md), [`spx/14-cli-composition.adr.md`](spx/14-cli-composition.adr.md), and `spx/ISSUES.md` before acting. The issues below are sustainable to fix only inside the spec-tree restructuring `spx/PLAN.md` coordinates; each names the change that unblocks it.

## The verification command family spans four spellings of one domain name

[`spx/14-cli-composition.adr.md`](spx/14-cli-composition.adr.md) composes each command domain from one `{domain}` name across `src/domains/{domain}/`, `src/commands/{domain}/`, and `src/interfaces/cli/{domain}.ts`. The verification family names that domain four ways:

| Layer                   | Path                                                                     | Name           |
| ----------------------- | ------------------------------------------------------------------------ | -------------- |
| domain                  | `src/domains/verify/`                                                    | `verify`       |
| handlers                | `src/commands/verify/` and `src/commands/verification-exec/`             | both           |
| descriptor              | `src/interfaces/cli/verify.ts`                                           | `verify`       |
| registered root command | `VERIFICATION_RUN_CLI_SURFACE.rootCommandName` in that descriptor        | `verification` |
| governing PDR filename  | `13-verify-command-surface.pdr.md`, governing the `verification` surface | `verify`       |

The descriptor contradicts itself: it declares `forbiddenRootCommandName: "verify"` while living in `verify.ts`, and the record-run compliance evidence imports it from `@/interfaces/cli/verify`.

**Impact:** every new command path in this family chooses a spelling, and the split between `src/commands/verify/` and `src/commands/verification-exec/` hides that the caller-driven and spx-driven handlers are one command domain.

**Resolution:** one domain name, `verification`, across the three layers: `git mv src/domains/verify → src/domains/verification`, fold `src/commands/verification-exec/` into `src/commands/verification/`, `git mv src/interfaces/cli/verify.ts → src/interfaces/cli/verification.ts`, and `git mv` the PDR to `13-verification-command-surface.pdr.md`, updating every import and the record-run evidence in the same change. Do this after the layer-name decision in `spx/ISSUES.md` ("CLI source layers carry the pre-surfaces layer names") so the descriptor moves once, not twice.

## CLI source layers carry the pre-surfaces layer names

Product-wide; recorded in [`spx/ISSUES.md`](spx/ISSUES.md). It gates the naming resolution above because that resolution moves files under `src/interfaces/cli/`.

## External values reach the terminal without control-byte escaping

This node's terminal output path passes values that originated outside the product's own source straight to the process streams. [`spx/13-cli.enabler/15-cli-architecture.adr.md`](spx/13-cli.enabler/15-cli-architecture.adr.md) makes escaping a property of the composed value: an externally-originated segment is escaped where it is embedded, through the `src/lib/terminal-text/` primitive, while product-authored segments keep their bytes so styling and line structure survive. This node predates that invariant and has not migrated to it.

**Unescaped sites:**

- `src/interfaces/cli/verify.ts` — the caller-driven `spx verification run` command paths' output — git refs and journal file content; the spx-driven `spx verification <type> run` path composes its warning and diagnostics through the primitive and serializes its structured result through the primitive's JSON composition, so it carries none of this debt

**Impact:** a value carrying an escape byte (`0x1b`) can reposition the cursor, recolor the terminal, or clear the screen; a value carrying a line feed can forge an additional diagnostic line that reads as if spx emitted it. Whoever controls the named origins controls those bytes.

**Resolution:** compose this node's terminal-destined text through `src/lib/terminal-text/`, declaring each interpolated value authored or external at the point of composition; then add the node's own compliance assertion and co-located evidence that a control-byte-bearing value renders escaped. [`spx/54-diagnose.domain`](spx/54-diagnose.domain/diagnose.spec.md) carries the migrated shape and its evidence.

**Revisit condition:** before the next changeset touching this node's terminal output path.

## The production descriptor declares names that exist only for evidence to assert absent

**Class:** source-ownership (test-evidence audit findings `f-001` and `f-002`).

**Evidence:** the test-evidence audit of this node, run 1 at `65e35d2b15b8ca92dd8afdc0ee5f4b95bf67d272`, rejected `src/interfaces/cli/verify.ts` (originally lines 49 to 51, now lines 95 to 97): `VERIFICATION_RUN_CLI_SURFACE.forbiddenRunCommandNames` (`journal`, `event`, `append-scope`, `append-finding`) and `VERIFICATION_RUN_CLI_SURFACE.forbiddenRootCommandName` (`verify`) are vocabulary no production code registers or reads, kept in a production module so tests can assert the names are absent. Line 96 of the same range, `forbiddenRunHelpTerms`, has the same shape. This node's `tests/verification.compliance.l1.test.ts` no longer reads them; the remaining readers are `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler/tests/record-run.compliance.l1.test.ts` and `testing/generators/verify/verify.ts`. The naming entry above covers a different defect: its subject is the `verify` spelling of the descriptor, not what the descriptor carries.

**Impact:** the production command surface carries a list of commands it does not have. A reader of the descriptor cannot tell registered vocabulary from test vocabulary. The negative evidence in `21-record-run.enabler` also checks only the names on that list, so a journal-mechanics command path the list omits passes unnoticed.

**Settlement condition:** `VERIFICATION_RUN_CLI_SURFACE` carries only vocabulary that the CLI registers or consumes. The forbidden names live with the evidence that asserts their absence, and a test-evidence audit of this node and of `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler` reports no source-ownership finding on the descriptor.

## The NEVER-`spx verify` behavioral test cannot catch an existing top-level command reaching verification handlers

**Class:** coupling and falsifiability (narrowed pre-existing gap from test-evidence audit finding `f-003`).

**Evidence:** `verification.md` states `no-top-level-verb`: "NEVER: a top-level verb command such as `spx verify` manages verification runs". That gap is older than this branch: `b8badaca5` introduced the row with no test (`[audit]`), `a3cd013f0` linked it to the compliance test without checking other top-level commands' handler reach, and `de018e0f9` carried the row and test into `21-verification.enabler`. `tests/verification.compliance.l1.test.ts` now compares all registered top-level command names and aliases of `createCliProgram()` against a closed list in `testing/fixtures/verify/verification-surface.ts` and checks the root program's own options and action, so any newly added top-level command or root option/action fails the linked L1 test. What remains shown by no test is an existing top-level command already in that closed list whose action reaches `src/commands/verify/*` or `src/commands/verification-exec/*` under non-flagged option names.

**Impact:** an existing non-`verification` top-level command whose action reaches verification-run handlers without `--verification-type` or `--change`+`--run` leaves the linked L1 test green.

**Settlement condition:** either the CLI domain boundary exposes a program-wide handler injection seam that lets a behavioral test verify existing top-level commands, or the row's scope aligns with what behavioral tests enforce, and a test-evidence audit of this node reports no finding on `no-top-level-verb`.

## The shared verification harness carries test predicates into this node's evidence

**Class:** assertion ownership (test-evidence audit finding `f-004`, WARNING). The shared-harness defect is recorded in `spx/34-verification.enabler/32-verify.enabler/ISSUES.md` under "Shared verification harness owns test predicates and unclassified Git doubles".

**Node-local fact:** all four test files in this node transitively reach `testing/harnesses/verify/harness.ts` — a shared harness module that imports and calls `expect`: `tests/run-compare-arguments.compliance.l1.test.ts`, `tests/verification.compliance.l1.test.ts`, and `tests/verification.conformance.l1.test.ts` reach it through `testing/harnesses/verify/in-memory-cli.ts` → `in-memory-repository.ts` → `finish-repository.ts` → `harness.ts`, and `tests/verification.scenario.l2.test.ts` reaches it through `testing/harnesses/verify/built-cli.ts` → `repository.ts` → both `change-runs.ts` and `finish-repository.ts` → `harness.ts` as well as directly through `change-runs.ts` → `harness.ts`. Many other Nodes rest on `testing/harnesses/verify/harness.ts`, so removing `expect` from it belongs to that shared settlement rather than this Node's evidence repair.

**Settlement condition:** the shared entry settles, or every transitive harness path from all four test files of this node (`in-memory-cli.ts` / `in-memory-repository.ts` / `finish-repository.ts`, `built-cli.ts` / `repository.ts`, and `change-runs.ts`) stops importing `testing/harnesses/verify/harness.ts`, so no test in this node reaches a harness module carrying `expect` or assertion predicates.

## Assertion count above the decomposition trigger

**Evidence:** `verification.md` holds 12 assertions against the decomposition trigger of about 7. Its run-inspection command paths — `status`, `render`, `list`, and `compare` of `spx verification run` — form a concern separable from the family's vocabulary boundary; `PLAN.md` of this node records those command paths as family-level, held in the parent rather than in either child.

**Impact:** one spec carries the vocabulary boundary and every inspection command path's contract, so each added inspection rule grows a node whose concerns already exceed one coherent declaration, and its evidence and status attribute to the family rather than to the inspection concern.

**Settlement condition:** a decomposition of `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler` places the inspection command paths in an inspection child node.

## Descriptor evidence runs through recording handlers in place of the real handlers

**Evidence:** `createRecordingVerifyHandlers` in `testing/harnesses/verify/harness.ts` builds handlers that record their options and return an empty result, and three harness functions pass them to `registerVerifyCommands` in place of the real command handlers: `observeRejectedVerificationArgs` (currently with no test callers), `recordVerificationRunHandlerOptions`, and `recordVerifyStartOptions` (`observeVerificationRunStartChange` and `observeVerificationRunStartVerifier` invoke the real `verifyStartCommand` and use recording handlers only for unused sibling handlers). This node's `tests/run-compare-arguments.compliance.l1.test.ts` now drives the descriptor over the real `compare` handler, and `observeVerificationRunComparisonParse` has been removed. Two test files in `21-record-run.enabler` still reach those recording-only helpers:

- `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler/tests/record-run.compliance.l1.test.ts`
- `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler/tests/file-scope.mapping.l1.test.ts`

Separately, three test files reach `countingVerifyHandlers` via `observeVerificationInvocation` in `testing/harnesses/verify/rejected-invocation.ts`:

- `spx/34-verification.enabler/32-verify.enabler/21-run-context.enabler/tests/verify-drive-mode.compliance.l1.test.ts`
- `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler/tests/batch-sealing.compliance.l1.test.ts`
- `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler/tests/record-run.compliance.l1.test.ts`

[`spx/14-cli-composition.adr.md`](spx/14-cli-composition.adr.md) rules: "NEVER: a descriptor is verified by mocking or stubbing its command handlers, or a handler by mocking its domain functions — each layer is exercised with the real layer beneath it (domain logic in isolation, handlers against injected in-memory collaborators at level 1 or temporary fixtures at level 2, and descriptors in-process over their real command handlers with injected collaborators at level 1 alongside built-executable boundary agreement at level 2 per [`spx/12-test-levels.adr.md`](spx/12-test-levels.adr.md)), so the split removes the need to mock".

**Impact:** the remaining descriptor tests in those other nodes evidence argument parsing, rejection, and option mapping against handlers that never run, so a descriptor that passes options the real handlers mishandle, or that reaches the wrong handler, leaves those tests green.

**Settlement condition:** the remaining descriptor-argument cases run in-process over their real command handlers with injected collaborators at L1 (alongside L2 boundary agreement per [`spx/12-test-levels.adr.md`](spx/12-test-levels.adr.md)), and `createRecordingVerifyHandlers`, the recording helpers built on it, and `countingVerifyHandlers` are removed.

## The table of run command paths leaves out `spx verification run batch`

The table `run-command-paths` of [`spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md`](spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md) says that `spx verification run` exposes one command path for each caller action and lists eleven of them. `spx verification run batch` is not among them.

**Evidence:** the assertion `batch-command-surface` in `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-record-run.enabler/record-run.md` declares `spx verification run batch --manifest <file|stdin>`, and `src/interfaces/cli/verify.ts` registers it.

**Impact:** a reader who takes the table as the whole command surface does not learn that a caller can seal several runs from one manifest.

**Settlement condition:** the table names `spx verification run batch` as a case, and the test evidence of the table covers it.

## Built-CLI verification fixtures manage temp directories by hand

**Class:** temp-directory lifecycle (test-evidence audit run `2026-12-29_14-09-14-111-9593b9107576`, `no-hand-rolled-temp-dir` and `removal-under-temp-root` of [`spx/22-test-environment.enabler/21-callback-scoped-environment.adr.md`](spx/22-test-environment.enabler/21-callback-scoped-environment.adr.md)).

**Evidence:** `testing/harnesses/verify/built-cli.ts` — imported by `tests/verification.scenario.l2.test.ts` (and `21-record-run.enabler/tests/record-run.scenario.l2.test.ts`) — imports `mkdtemp` and `rm` from `node:fs/promises` and `tmpdir` from `node:os`, and both handle-returning fixtures (`createBuiltVerificationRunsFixture` and `createBuiltRecordRunFixture`) create `workspaceRoot` with `mkdtemp(join(tmpdir(), ...))` and delete it in `dispose()` with `rm(workspaceRoot, { recursive: true, force: true })` instead of `createTempDir` and `removeTempDir` from `testing/harnesses/with-temp-dir.ts`. This defect already stood on `main` at `4b8b850ec` (lines 10, 11, 225, 270, 308, and 394; unchanged on this branch at lines 10, 11, 239, 294, 331, and 418).

**Impact:** if either fixture fails partway through setup after `mkdtemp`, the temporary directory leaks because no `try`/`catch` cleans it up; and calling `rm(..., { recursive: true, force: true })` directly bypasses the `os.tmpdir()` containment check before removal.

**Settlement condition:** both `createBuiltVerificationRunsFixture` and `createBuiltRecordRunFixture` obtain their temporary directories through `createTempDir` and remove them through `removeTempDir` from `testing/harnesses/with-temp-dir.ts`, cleaning up on setup failure as well as in `dispose()`, with the direct `mkdtemp`, `tmpdir`, and `rm` usage removed from `testing/harnesses/verify/built-cli.ts`.
