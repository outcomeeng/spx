---
id: 01a14536-4a23-785f-8479-497b84459b47
---

# Scope Reconciliation

PROVIDES reconciliation of a changeset run's recorded change inventory, bound expectations, and recorded scope evidence against the inventory its changeset selector resolves to, reporting the unaccounted, unexpected, and drifted paths as one structured result
SO THAT the terminal projection of a bound run and any caller driving a run
CAN learn whether every path the run was expected to judge was judged, and which paths were judged without being expected or changed since the run started

## Assertions

### Property

- Reconciliation maps a changeset run's expected entries — every non-excluded entry of its recorded change inventory (excluding unchanged `copy-source`-only entries and paths matching configured `verification.exclude` prefixes) and each additional path its bound expectations declare — and the judged files its recorded scope evidence names in `judgedPaths` and the judged deletions it names in `judgedDeletions` to the `unaccounted` set of expected entries no judged file accounts for when the head holds the path and no judged deletion accounts for when the inventory lists the path as deleted, the `unexpected` set of judged paths outside the expected entries, and the `drifted` set of non-excluded change entries in exactly one of the recorded change inventory and the inventory the run's changeset selector resolves to at reconciliation, and reports one result whose `unaccounted` and `unexpected` fields list paths, whose `drifted` field lists change entries each naming the inventory that holds it as `recorded` or `resolved`, every list in ordinal path order, and whose `reconciled` field is true exactly when all three lists are empty ([test](tests/reconciliation-result.property.l1.test.ts))
- For every recorded change inventory, bound expectations, recorded scope-evidence prefix, resolved inventory, and configured `verification.exclude` prefix list, the reconciliation result is a function of those inputs alone: neither the order of scope events, a path judged by several scope events, a scope unit's coverage state, a finding, nor working-tree content changes it ([test](tests/reconciliation-determinism.property.l1.test.ts))
- For every bound expectations document, the expected entries include every non-excluded entry of the recorded change inventory and every path declared in `additionalPaths`, so expectations never remove a non-excluded changed path and can explicitly include an otherwise excluded path ([test](tests/reconciliation-expectations.property.l1.test.ts))
- Unchanged copy-source exclusion: for every recorded and resolved change inventory, a `copy-source` entry whose path carries no mutating change kind (`added`, `modified`, or `deleted`) in that inventory and is absent from `expectations.additionalPaths` is excluded from expected entries and `drifted`, while a path carrying a mutating change kind or listed in `expectations.additionalPaths` remains expected ([test](tests/reconciliation-expectations.property.l1.test.ts))
- Product-excluded prefix filtering: for every configured `verification.exclude` list of product-relative path prefixes, reconciliation excludes every recorded and resolved change inventory entry whose path matches any prefix by exact equality or path-segment boundary (never by shared leading text alone) unless the path is listed in `expectations.additionalPaths`, and when `verification.exclude` is absent excludes no paths by config ([test](tests/reconciliation-expectations.property.l1.test.ts))

### Compliance

- ALWAYS: reconciliation rejects a run that is not changeset-scoped, a run that recorded no change inventory, a recorded change inventory entry that is malformed or carries an unknown change kind, a malformed `verification.exclude` configuration value (not an array of non-empty strings), and a changeset selector that no longer resolves, naming the scope type, the missing inventory, the offending entry, `verification.exclude`, or the selector ([test](tests/reconciliation-rejection.compliance.l1.test.ts))
- NEVER: reconciliation appends a journal event, seals a run, or changes the working tree, the index, or a ref ([test](tests/reconciliation-read-only.compliance.l1.test.ts), [test](tests/scope-reconciliation.scenario.l2.test.ts))

### Test.Scenario: real boundary

- [agrees-with-real-repository](tests/scope-reconciliation.scenario.l2.test.ts):
  - Given a changeset run whose scope evidence judges every changed path but one, once in memory with scripted git answers and once in a temporary git repository
  - When each is reconciled
  - Then both report that path as unaccounted, and no journal, working tree, index, or ref changes
