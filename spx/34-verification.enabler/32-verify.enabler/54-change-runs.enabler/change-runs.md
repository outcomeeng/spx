---
id: 01a116a8-122d-7d3b-a3b7-2fb686f79db7
---

# Change Runs

PROVIDES a read-only listing of the typed verification runs recorded for one Change, drawn from every branch scope of the shared local store and grouped by verification type, a listing of the newest runs that name no Change, and a comparison of two of that Change's runs by the content of the files both judged
SO THAT gate drivers, Change holders, and launchers that count the verification runs a Change received and weigh a later run's findings against an earlier run's
CAN read each verification type's runs for a Change, and how each run ended, from the run journal whichever branch, worktree, or holder started it, find a run that no Change's listing shows, and tell a file both runs judged whose content changed between them from one whose content stayed the same

## Assertions

### Test.Scenario: listing

- [listing-by-change](tests/change-runs.scenario.l1.test.ts):
  - Given runs started for one Change on two branches and on a detached head, beside a run started for another Change and a run started without a Change identity
  - When the listing is requested for the first Change
  - Then it returns exactly the first Change's runs, grouped by verification type

### Test.Mapping: [listed-run-fields](tests/change-runs.mapping.l1.test.ts)

Each listed run carries its run token, verification type, drive mode, sealed state, terminal status when present, and finding count per disposition, and a listed run that has a recorded-input sidecar also carries its scope type, scope identity, and the head commit of a changeset scope.

| Case             | Listed run                                   | Fields it carries beyond the run token, verification type, drive mode, sealed state and finding counts |
| ---------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| sealed-changeset | sealed, with a sidecar, on a changeset scope | its terminal status, scope type, scope identity and changeset head commit                              |
| sealed-file      | sealed, with a sidecar, on a file scope      | its terminal status, scope type and scope identity                                                     |
| unsealed         | unsealed, with a sidecar                     | its scope type and scope identity, and no terminal status                                              |

### Test.Mapping: [run-without-change-fields](tests/runs-without-change.mapping.l1.test.ts)

Each run in a listing of the runs that name no Change carries its run token, verification type, drive mode, sealed state and finding count per disposition, `branchSlug`, the directory name of the branch scope that holds it, and the fields its case adds. `headCommit` is the head commit its run-context event records.

| Case       | Listed run                                                       | Fields it carries beyond those                                |
| ---------- | ---------------------------------------------------------------- | ------------------------------------------------------------- |
| changeset  | sealed, with a sidecar, on a changeset scope, with a head commit | its terminal status, scope type, scope identity, `headCommit` |
| file       | sealed, with a sidecar, on a file scope, with a head commit      | its terminal status, scope type, scope identity, `headCommit` |
| no-sidecar | sealed, without a sidecar, with a head commit                    | its terminal status, `headCommit`                             |
| no-commit  | sealed, with a sidecar, on a file scope, without a head commit   | its terminal status, scope type, scope identity               |
| not-sealed | unsealed, with a sidecar, on a file scope, with a head commit    | its scope type, scope identity, `headCommit`                  |

### Test.Mapping: [run-comparison](tests/run-comparison.mapping.l1.test.ts)

Comparing two runs of one Change names, for each product-relative path both runs judged, whether the path's blob at the first run's head commit differs from its blob at the second run's head commit — `changed` when the two blobs differ and `unchanged` when they are the same blob.

| Case      | The path's blobs at the two runs' head commits | Comparison names |
| --------- | ---------------------------------------------- | ---------------- |
| changed   | two different blobs                            | `changed`        |
| unchanged | the same blob                                  | `unchanged`      |

### Test.Conformance: terminal projection

- [listed-state-from-projection](tests/change-runs.conformance.l1.test.ts): ALWAYS: each listed run's sealed state, terminal status, and finding counts are folded from the run's event history through the terminal projection, so they equal what `status` reports for that run

### Test.Compliance: listing

- [change-identity-verbatim](tests/change-runs.compliance.l1.test.ts): ALWAYS: a listing for a Change returns only runs whose run-context event records that Change identity verbatim, so a run started without a Change identity appears in no Change's listing
- [every-branch-scope](tests/change-runs.compliance.l1.test.ts): ALWAYS: a listing reads every branch scope under `.spx/branch/` at the Git common-dir product root, including a scope a detached head names by its commit, from the local store without network access, so a Change's runs stay listed after its branch is renamed, rebased into a successor, or detached
- [run-without-sidecar](tests/change-runs.compliance.l1.test.ts): ALWAYS: a run whose run-context event records the Change identity but which has no recorded-input sidecar appears in that Change's listing, and the listing never fails because of it: the listed run carries the run token, verification type, drive mode, sealed state, terminal status, and finding count per disposition its event history yields, and reports its scope type, scope identity, and changeset head commit as absent, because only the recorded-input sidecar carries them
- [no-finding-payloads](tests/change-runs.compliance.l1.test.ts): NEVER: a listing carries a run's finding payloads; a run's findings stay in its rendered projection

### Test.Compliance: runs without a Change

- [only-runs-without-change](tests/runs-without-change.compliance.l1.test.ts): ALWAYS: a listing of the runs that name no Change returns only runs whose event history records no Change identity, drawn from every registered verification type and every branch scope under `.spx/branch/` at the Git common-dir product root, and groups them by verification type.
- [newest-within-limit](tests/runs-without-change.compliance.l1.test.ts): ALWAYS: a listing of the runs that name no Change returns the ones started last, up to the limit its caller gives, counted over all verification types together, each type's runs with the last started first, and reports as `total` how many of them the store holds.

### Test.Scenario: real boundary

- [agrees-with-real-repository](tests/change-runs.scenario.l2.test.ts):
  - Given the runs of one Change recorded on two branches and a detached head, once in the in-memory file tree against the recording git runner and once in a temporary git repository on the real file system
  - When the runs of that Change are listed and two of them compared
  - Then both list the same runs grouped by verification type and report the same comparison
