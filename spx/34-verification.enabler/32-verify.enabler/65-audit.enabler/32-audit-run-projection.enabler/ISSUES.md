# Open Issues

## An evidence Audit rejects the linked tests with eleven findings

**Evidence:** the evidence Audit `2026-12-28_10-10-02-754-554332fc4dec` judged the linked tests at `9719bc8d4` and rejected them with 11 blocking findings. All of them stand in the tests; none says that the code is wrong.

1. `tests/audit-rollup.mapping.l1.test.ts:77` (`mutation-falsifiability`): The no-units mapping case cannot detect removal of the zero-units rule.
   - Observed: The only zero-unit case uses a file-scoped selector with no events. The file-root check rejects that input on its own, so deleting `auditScopes.length === 0` from expectedAuditTerminalStatus leaves every linked test passing, while a changeset-scoped run with no scope units would then be approved.
   - Expected: A zero-unit case whose rejection depends on the absence of units alone, such as a changeset-scoped selector with no events.
2. `tests/audit-rollup.mapping.l1.test.ts:223` (`case-provenance`): The several-review-units mapping case does not isolate the review-unit count as the cause of rejection.
   - Observed: The case takes arbitraryChangesetCoherenceScenario().reviewUnitEvents, whose required units draw coverage statuses from the whole AUDIT_COVERAGE_STATUS vocabulary (testing/generators/verify/audit.ts:923); four of the six values reject a required unit on their own. Whether the single pinned draw holds only covered units is decided by the seed, not by the case.
   - Expected: A mapping case whose review units all carry covered statuses, so that only the count of review units can reject the run.
3. `tests/audit-probe-close-gate.compliance.l1.test.ts:580` (`mutation-falsifiability`): No case shows that every required Probe must be verified: no input mixes a verified Probe with an unverified one.
   - Observed: The rollup test passes at most one requiredProbes entry, the close-gate harness declares one Probe row per Node, and finishAuditOverSpecs records no Probe evidence, so all of its rows are missing. A gate that approves once any one required Probe is verified, or that evaluates only the first linked row of a Node, passes every linked test.
   - Expected: A case with two or more required Probes, at least one verified and at least one not, that refuses approval and names the unverified one.
4. `tests/audit-probe-close-gate.compliance.l1.test.ts:517` (`mutation-falsifiability`): Coverage of a Node through the merged Changeset's changed paths is never observed through audit finish.
   - Observed: The merged-path source of coverage is asserted only by calling coveredNodeIdsOfAuditRun directly. In every finish case the refused Node is also named by a scope unit, so dropping `input.mergedChangesetPaths` from the coveredNodeIdsOfAuditRun call in evaluateCloseAuditRequiredProbes leaves every linked test passing.
   - Expected: A finish case in which a Node with a required Probe is covered only by a path the merged Changeset changed, and approval is refused.
5. `tests/audit-probe-close-gate.compliance.l1.test.ts:478` (`mutation-falsifiability`): The merge-commit form of the merged Changeset range is not exercised.
   - Observed: Every close-gate case finishes at a single-parent head commit; the scripted repository the harness uses builds single-parent commits. A range resolution that is right for a single-parent head and wrong or empty for a two-parent head passes every linked test.
   - Expected: A case whose close-audit head is a merge commit, showing that coverage and freshness come from headCommit^1..headCommit.
6. `tests/audit-probe-close-gate.compliance.l1.test.ts:94` (`test-infrastructure-ownership`): The executed test file owns a dependency bag and a run lifecycle.
   - Observed: finishAuditOverSpecs builds VerifyCliDeps with an in-memory file tree, a state store and a generated key, writes spec files, starts a run, appends its scope units and finishes it; specDeclaringProbes and committedProbeClaim build reusable input data beside it.
   - Expected: [`spx/12-test-infrastructure.adr.md`](spx/12-test-infrastructure.adr.md): executed test files register cases without owning reusable data, dependency bags or resource lifecycle; this setup lives under testing/.
7. `tests/audit-probe-close-gate.compliance.l1.test.ts:581` (`case-provenance`): Domain inputs are written by hand in the test file instead of drawn from a generator.
   - Observed: Node spec paths (spx/21-first.enabler/first.md, spx/32-second.enabler/second.md), Probe slugs (first-row, second-row, other-row), a run token (line 61), decision file names (line 536) and the prose markers passed to the harness (lines 621 and 624) are literals.
   - Expected: spx/local/typescript-tests.md: every string that represents domain input, such as a file path or a node name, comes from a generator under testing/generators/.
8. `tests/audit-terminal-metadata.compliance.l1.test.ts:29` (`predicate-seam`): The evidence for `audit finish rejects supplied terminal metadata` never runs finish.
   - Observed: Both cases call validateAuditTerminal directly, and no linked test passes terminalMetadata or a run payload to verifyFinishCommand. A finish command that drops supplied metadata before validation and seals the run passes every linked test.
   - Expected: A case that gives finish supplied terminal metadata for an audit run and observes the refusal with no terminal event recorded.
9. `tests/audit-scope.scenario.l1.test.ts:42` (`scenario-fidelity`): The filed-stale-approved scenario never observes a sealed approved projection.
   - Observed: The case asks validateAuditTerminal whether approved is accepted, then projects only the scope and finding events. It runs no finish and asserts neither sealed nor terminalStatus, so a finish or terminal fold that fails to seal an approved run holding only filed or stale findings passes.
   - Expected: Finish derives the terminal status of such a run, and the projection is asserted sealed and approved with each finding retained under its disposition.
10. `tests/audit-run-projection.scenario.l2.test.ts:10` (`scenario-fidelity`): The real-boundary scenario records no finding evidence.
    - Observed: finishAuditRunsInRepository appends only scope units to both runs; the defectFinding and invalidFinding that sampleAuditBoundaryEvidence draws are never recorded on either run.
    - Expected: The scenario's Given: one file-scoped and one changeset-scoped audit run with the same scope and finding evidence.
11. `tests/audit-run-projection.scenario.l2.test.ts:23` (`mutation-falsifiability`): Nothing asserts that the changeset-scoped run finishes or projects a terminal status.
    - Observed: Apart from equality between the two repositories, the changeset run is checked only for a non-empty scope list. A finish that fails for every changeset-scoped audit run in both repositories yields equal readings and passes. The run's review unit also draws its coverage status from the whole vocabulary, so an approved finish may be refused in both without any assertion observing it.
    - Expected: The changeset run's finish exit code and terminal status are asserted, over review-unit evidence constructed to permit that status.

**Impact:** where a finding names a wrong program that survives, that program passes the linked tests. The others break the rules on where test data and setup live. Meanwhile `spx.status.json` reads `passed` from an older approval.

**Settlement condition:** each finding is repaired in the tests or their support, and a new evidence Audit of the Node is approved without a finding.

## An Audit that recorded nothing seals as `rejected`

**Evidence:** `spx verification run finish --terminal-status rejected` seals an audit run that holds no scope unit and no finding. The case `no-units` of [terminal-rollup](tests/audit-rollup.mapping.l1.test.ts) asks for that status, and `expectedAuditTerminalStatus` in `src/domains/verify/verify.ts` follows it. Tried on December 28, 2026 with spx 0.11.0 on a file-scoped run in an empty repository: `approved` is refused and the run stays unsealed; `rejected` is accepted, with a finding count of 0. The driver of run `2026-12-28_13-30-48-960-c92b13b55dc6` reported the same in real work, after spx had refused each unit and finding it offered.

**Impact:** a run in which nothing was judged reads like a real rejection. Whoever counts the sealed rejected runs of a Change counts it as a Round. A sealed run cannot be marked as void.

**Settlement condition:** the rule says whether `finish` refuses a run without a unit or seals it under a status of its own, and a case that fails without that rule covers it for a file-scoped and a changeset-scoped run.
