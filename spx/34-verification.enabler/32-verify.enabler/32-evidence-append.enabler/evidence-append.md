# Evidence Append

PROVIDES evidence-payload validation, run-relative payload resolution contained in the run's payload directory, verification-type scope and finding validation, judged-path validation against the run's head commit, judged-deletion validation against the run's recorded change inventory, and caller-supplied idempotency for verification-run evidence operations
SO THAT a started verification run
CAN record inspected scope, the files and deletions it judged, and typed findings exactly once per caller intent before terminal projection renders the run

## Assertions

### Compliance

- ALWAYS: scope evidence that names judged deletions in its type-neutral `judgedDeletions` payload field, beside the type-neutral `judgedPaths` field that names its judged files, records each product-relative path, rejects a path the run's recorded change inventory does not list as deleted, and rejects every judged deletion in a run that recorded no change inventory ([test](tests/verify-judged-deletions.compliance.l1.test.ts))
- ALWAYS: scope evidence and finding evidence validate the evidence payload against the selected verification type and evidence kind before appending a journal event ([test](tests/verify-finding.compliance.l1.test.ts))
- ALWAYS: a rejected scope or finding evidence payload reports the verification-type validation reason naming the failing payload field path or the unmet structural requirement ([test](tests/verify-finding.compliance.l1.test.ts))
- ALWAYS: the `review` verification type validates finding payloads at the finding-evidence boundary so callers do not carry review-specific schema validation outside SPX ([test](tests/verify-finding.compliance.l1.test.ts))
- ALWAYS: scope evidence and finding evidence require an evidence payload source and reject reuse of the run input as an evidence payload channel ([test](tests/verify-payload.compliance.l1.test.ts))
- ALWAYS: repeated evidence operations with the same caller-supplied idempotency key return the existing journal sequence instead of duplicating scope or finding evidence ([test](tests/verify-idempotency.compliance.l1.test.ts))
- ALWAYS: scope evidence and finding evidence require a caller-supplied idempotency key for every evidence payload ([test](tests/verify-idempotency.compliance.l1.test.ts))
- ALWAYS: scope evidence and finding evidence reject a run carrying a terminal-completion event ([test](tests/verify-terminal-rejection.compliance.l1.test.ts))
- ALWAYS: an evidence append rejects when the run's recorded drive mode is spx-driven, so a caller holding the run token cannot add scope or finding evidence to a run spx opens, streams, and seals ([test](tests/verify-drive-mode.compliance.l1.test.ts))
- ALWAYS: scope evidence that names judged files records each product-relative path, rejects a path the run's head commit does not hold, and rejects every judged path in a run that recorded no head commit ([test](tests/verify-judged-paths.compliance.l1.test.ts))

### Test.Compliance: run-relative payloads

- [run-relative-evidence-payload](tests/verify-run-payload.compliance.l1.test.ts): ALWAYS: scope evidence and finding evidence whose payload a run-relative name selects read the file of that name in the run's payload directory, from whichever worktree the run is continued, and reject a name whose path, resolved through symbolic links, lies outside that directory before any read or journal append

### Audit: payload directory

- payload-directory-addressing: ALWAYS: scope evidence and finding evidence resolve a run-relative payload name against the run's payload directory, which they obtain from the state module's branch scope addressing under the run's opening namespace, and reject a name whose path, resolved through symbolic links by the injected filesystem, lies outside that directory before any read; an evidence operation that composes the payload directory's path itself, or reads before that check, fails.

### Test.Scenario: real boundary

- [agrees-with-real-repository](tests/evidence-append.scenario.l2.test.ts):
  - Given a started run whose payload directory holds one payload file and a symbolic link to a file outside that directory, once in memory with scripted git answers and once in a temporary git repository
  - When scope evidence names each of the two as its run-relative payload
  - Then both record the file's evidence, and both reject the link before they read it
