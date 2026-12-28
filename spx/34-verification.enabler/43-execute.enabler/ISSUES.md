# Open Issues

## An evidence Audit rejects the linked tests with twelve findings

**Evidence:** the evidence Audit `2026-12-28_10-02-46-171-4f2d770e6c44` judged the linked tests at `9719bc8d4` and rejected them with 12 blocking findings. All of them stand in the tests; none says that the code is wrong.

1. `tests/execute.compliance.l1.test.ts:469` (`oracle-independence`): The manifest test computes the expected journal digest with the production sha256Hex that the export and the import both use, so a wrong digest function survives every linked test.
   - Observed: expected sha256 is sha256Hex(exported jsonl), imported from @/commands/verification-exec; a sha256Hex that returns one constant string passes this test, the SHA-256 mismatch case (manifest set to 64 zeros), the truncated-JSONL case and the level-2 parity case.
   - Expected: an expected digest derived independently of the code under test (for example node:crypto createHash('sha256') in test infrastructure, or a known vector), so the Assertion 'sha256 of the aggregate JSONL' can fail.
2. `tests/execute.compliance.l1.test.ts:566` (`mutation-falsifiability`): The duplicate-shard-index case is rejected whether or not the importer detects duplicates, and no case exercises the 'every index 1..total exactly once' requirement on its own.
   - Observed: shard-2's manifest is relabelled index 1 while it records module b; partition 1 holds module a, so SCOPE_MISMATCH rejects it with the seenIndices checks removed. Only the exit code is asserted, and no case removes a bundle.
   - Expected: a duplicate (and a missing) index set in which every other check passes, such as a shard count with an empty partition, or at least an assertion on DUPLICATE_SHARD_INDEX and the missing-index or count diagnostic.
3. `tests/execute.compliance.l1.test.ts:544` (`mutation-falsifiability`): The truncated-JSONL case replaces the whole journal with one unparsable line, so a parser that drops a truncated tail survives; no case supplies an unsealed journal.
   - Observed: journal content is '{bad-json\n'. With parseStrictJournalLines skipping bad lines, it yields zero events and is still rejected. Every seeded journal carries a terminal event.
   - Expected: a complete sealed, passed journal followed by a truncated line, asserted rejected with INVALID_JSONL, and a journal without a terminal event, asserted rejected with UNSEALED_OR_FAILED_RUN.
4. `tests/execute.compliance.l1.test.ts:331` (`mutation-falsifiability`): The only bundle listing is taken when the store holds exactly one run, so 'exports only the single newly sealed run' cannot fail.
   - Observed: seedExportedShards exports shard-1 before the second run is written, and only /export/shard-1 is listed; an export that copies every run in the runs directory passes every linked test.
   - Expected: an export taken while the store already holds another sealed run (for example the listing of /export/shard-2), asserting that the other run's files are absent.
5. `tests/execute.mapping.l1.test.ts:50` (`mutation-falsifiability`): The partition Mapping is evidenced by hand-picked cases that all use total 2, as does every other linked test, so round-robin across 1..total is not falsified.
   - Observed: five author-chosen paths with hand-computed expected partitions at total 2 (and four at total 2 in the classification case). Replacing 'cursor % total' with 'cursor % 2' in partitionAllTestPathsByStratum passes all four linked files.
   - Expected: generated path sets and totals (including 1 and values above 2, and totals above the path count) checking disjointness, union, per-stratum balance and the carried cursor.
6. `tests/execute.mapping.l1.test.ts:100` (`mutation-falsifiability`): No linked test runs a valid shard together with path operands, so 'after operand selection' is unevidenced for the run command.
   - Observed: every executeRunCommand call that carries a shard passes operands [] (scenario 2/2, mapping 5/4 refusal, level-2 1/2 and 2/2); partitioning 'discovered' instead of 'selectedTestPaths' passes all of them.
   - Expected: a run with operands that select a proper subset and a shard, asserting the runner receives the partition of the selected set.
7. `tests/execute.scenario.l1.test.ts:52` (`mutation-falsifiability`): 'Reporting the run locator the recorder returns' is never compared with the locator the recorder's open returned.
   - Observed: the test asserts a non-empty runToken, the verificationType and the scopeIdentity; an executor that returns the locator with an altered backendIdentity or scopeType passes every linked test.
   - Expected: the observation exposes the locator returned by open and the test asserts result.run equals it.
8. `tests/execute.scenario.l1.test.ts:73` (`mutation-falsifiability`): The scope and finding Scenario counts events only; no linked test compares a recorded finding's payload with the failing unit the runner reported.
   - Observed: toHaveLength on scope and finding events. The serialization property compares units at the recorder-operations interface, above the adapter; an appendFinding adapter that records the finding with its errors emptied or its testName replaced passes all four files.
   - Expected: the rendered scope and finding event payloads equal the unit and the finding the controlled runner streamed.
9. `tests/execute.compliance.l2.test.ts:61` (`predicate-seam-purity`): The executed test file owns the fixture lifecycle, execution setup and runner double, and hand-rolls its temp directory.
   - Observed: mkdtemp at line 61 and rm at line 209, spec and config and source file writes, git init, add and commit, a repository copy, a stubRunner and environment construction inside the test body, plus projectStatusClaims in the test file.
   - Expected: [`spx/22-test-environment.enabler/21-callback-scoped-environment.adr.md`](spx/22-test-environment.enabler/21-callback-scoped-environment.adr.md) no-hand-rolled-temp-dir and [`spx/12-test-infrastructure.adr.md`](spx/12-test-infrastructure.adr.md): a harness owns lifecycle and setup (withTempDir), generators or fixtures own the data, and the test file holds assertion flow.
10. `tests/execute.compliance.l2.test.ts:51` (`one-level-two-file`): The Node's level-2 file does not build its fixture once and run every case against it.
    - Observed: the first case builds a temp product through observeProductionRegistryDrive; the second builds a separate source and destination repository under its own mkdtemp.
    - Expected: [`spx/12-test-levels.adr.md`](spx/12-test-levels.adr.md) one-level-two-file: the file builds its product or repository fixture once and runs every case against it.
11. `tests/execute.compliance.l1.test.ts:232` (`case-provenance`): The import and export cases are authored in the executed test file, with hand-written journal records and restated bundle file names, instead of drawn from a generator and harness.
    - Observed: lines 232-329 and 384-416 hold shard tokens, head SHA, module paths, hand-built journal events, an importer dependency bag and a git double; lines 506-575 spell 'sealed.marker', 'created.marker' and 'manifest.json' although SHARD_BUNDLE_FILES is imported.
    - Expected: [`spx/12-test-infrastructure.adr.md`](spx/12-test-infrastructure.adr.md): generators own the case data, a harness owns the seeding through production lifecycle and the dependency bag, and the test imports source-owned file names and holds assertion flow.
12. `tests/execute.scenario.l1.test.ts:231` (`case-provenance`): The scenario file hand-authors journal records, module paths and a recorder double, duplicating the compliance file's seeding.
    - Observed: lines 231-310 build journal events, markers and export calls in the test body; lines 138-181 hand-write a recorder and a locator whose run path '.spx/branches/.../runs/test/' restates, and differs from, the product's path grammar.
    - Expected: [`spx/12-test-infrastructure.adr.md`](spx/12-test-infrastructure.adr.md): the harness and generators own seeding, doubles and case data, and paths come from the source-owned builders.

**Impact:** where a finding names a wrong program that survives, that program passes the linked tests. The others break the rules on where test data and setup live. Meanwhile `spx.status.json` reads `passed` from an older approval.

**Settlement condition:** each finding is repaired in the tests or their support, and a new evidence Audit of the Node is approved without a finding.
