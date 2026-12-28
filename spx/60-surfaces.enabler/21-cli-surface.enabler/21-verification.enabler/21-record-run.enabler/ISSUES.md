# Issues: record run

## Record-run evidence imports a harness that holds assertion code

**Evidence:** test-evidence audit run 1 of this node at `65e35d2b15b8ca92dd8afdc0ee5f4b95bf67d272` returned `REJECTED`. One of its findings on `testing/harnesses/verify/harness.ts` still stands: the module imports `expect` from `vitest`, and five test files of this node import the module directly, `tests/file-scope.mapping.l1.test.ts`, `tests/record-run.compliance.l1.test.ts`, `tests/verifier.scenario.l1.test.ts`, `tests/verifier.compliance.l1.test.ts`, and `tests/change-identity.scenario.l1.test.ts`. A later evidence audit, run `2026-12-24_23-17-58-084-00d533a9c39c` at `1e3ba7c28`, approved the node and carried the finding as already filed. The subtree-wide form of the class stands in [`spx/34-verification.enabler/32-verify.enabler/ISSUES.md`](spx/34-verification.enabler/32-verify.enabler/ISSUES.md) under "Shared verification harness owns test predicates and unclassified Git doubles".

**Impact:** while the shared module keeps its `expect` import, any test that imports it reaches assertion code in test infrastructure, and a test-evidence audit of this node can raise the finding against the five test files.

**Settlement condition:** `testing/harnesses/verify/harness.ts` imports no `expect`, and a test-evidence audit of this node does not raise the finding.

## The verification-run descriptor carries test-only vocabulary

**Evidence:** test-evidence audit run 1 of this node at
`65e35d2b15b8ca92dd8afdc0ee5f4b95bf67d272`, class source-ownership, on
`src/interfaces/cli/verify.ts`, outside the `origin/main..HEAD` diff of that head. The descriptor defect — `VERIFICATION_RUN_CLI_SURFACE` declaring
`forbiddenRootCommandName`, `forbiddenRunHelpTerms`, and
`forbiddenRunCommandNames`, read by no module under `src/` — is recorded in
[`spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/ISSUES.md`](spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/ISSUES.md)
under "The production descriptor declares names that exist only for evidence to
assert absent". The facts that differ for this node: the same rule was raised
by this node's own audit run, and this node reads all three fields — the
noun-local case of `tests/record-run.compliance.l1.test.ts` reads
them directly, and its non-noun-local rejection case draws its commands from
`verifyNonNounLocalEvidenceCases` in `testing/generators/verify/verify.ts`,
which maps `forbiddenRunCommandNames`.

**Impact:** this node's rejection cases and its absence checks both take their
command names from the module whose command surface they verify, so neither
can catch a forbidden command path that the descriptor's own list omits.

**Settlement condition:** the parent entry settles, and a test-evidence audit
of this node raises no source-ownership finding on the descriptor.

## Payload-source options resolve relative paths against different bases `src/interfaces/cli/verify.ts` `evidenceDeps` `run-payload-option`

**Source:** the CI review of PR 748 at head `15bd4cc552cbc4fa47cddfb0680d1f310b0911b8`,
category consistency, label DEBT, accepted by the Methodology Director's ruling in
place of the SPX Maintainer. The rule is `run-payload-option` in
[`spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md`](spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md).

`evidenceDeps` in `src/interfaces/cli/verify.ts` resolves a relative `--payload`
path against the effective invocation directory, so `scope add` and
`finding add` follow `-C <path>`. `run-payload-option` and this node's
`run-payload-option-grammar` both state that base. `finish` reads
`--terminal-metadata` through `deps()`, and the `--input` sources read the same
way, so a relative path there resolves against the process directory. No line
of the record states the base of `--terminal-metadata` or `--input`.

**Impact:** under `-C <path>`, one relative path names different files on
sibling verbs of one run: `scope add --payload x.json` reads `<path>/x.json`,
while `finish --terminal-metadata x.json` reads `x.json` in the process
directory.

**Settlement condition:** every payload-source option of the
`spx verification run` verbs resolves a relative path against one base, and the
record states that base for each option.
