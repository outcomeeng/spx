---
id: 01a27149-ac02-74b4-b509-08d2a911d444
malleability: implementation
---

# Node Status

PROVIDES per-node persistence of each spec-tree node's verification results — an `spx.status.json` claim in the shape of the methodology version the product declares, a reader, a writer, pin and composite-probe-tuple currency of each result, and the classification that resolves a node to `declared`, `specified`, `failing`, or `passing` — written only by `spx spec status --update`
SO THAT `spx spec status` and other spec-tree status consumers
CAN read a node's last-recorded verification projection, each result's verdict, pin, composite probe digests, actor, and run, and whether its pin is current, from a committed file without re-running verification

## Test.Scenario: claim lifecycle and currency

- [missing-claim-derives-live](tests/node-status.scenario.l1.test.ts):
  - Given a node directory has no `spx.status.json`
  - When a consumer reads that node's lifecycle state
  - Then the consumer derives the state live rather than reading a file
- [update-folds-required-evidence](tests/node-status.scenario.l1.test.ts):
  - Given a node with linked verification references
  - When `spx spec status --update` folds recorded evidence for that node
  - Then it records a result for each linked reference, each audit rule slug, and each evidence kind the node's malleability requires before deriving the lifecycle projection
- [mixed-claim-versions-readable](tests/node-status.scenario.l1.test.ts):
  - Given a tree holding a version-1 claim and a 4.0 claim
  - When node status is read
  - Then both are read and each is reported with its shape
- [read-path-change-invalidates-pin](tests/node-status.scenario.l1.test.ts):
  - Given a pinned Test result and a change to one path in its read set
  - When node status is read
  - Then the result reports as not current and every result whose pin does not read the path stays current
- [uncomparable-commit-not-current](tests/node-status.scenario.l1.test.ts):
  - Given a pinned result whose commit Git cannot compare with the checkout
  - When node status is read
  - Then the result reports as not current and the node does not derive `passing`
- [link-format-edit-keeps-audit-current](tests/node-status.scenario.l1.test.ts):
  - Given a pinned Audit result and a link-format edit to the node's spec
  - When node status is read
  - Then the Audit result stays current and every Test result whose pin reads the spec reports not current
- [missing-required-evidence-derives-failing](tests/node-status.scenario.l1.test.ts):
  - Given a node whose claim recorded `passing` and whose committed claim now carries no Test, Eval, or Probe result while a current passed Audit result remains
  - When node status is read
  - Then the node derives `failing`, the state `spx spec status --update` records for the same claim
- [parent-derives-across-variants](tests/node-status.scenario.l1.test.ts):
  - Given a parent whose variants' claims carry its entries
  - When node status is read
  - Then the parent is `passing` only when every variant's copies pass, and its own claim carries no results

## Test.Scenario: one rejected run over two rows

- [rejected-run-folds-per-row](tests/assertion-audit-fold.scenario.l1.test.ts):
  - Given the node `spx/20-drafts.enabler` with the Audit rows `no-implicit-removal` and `real-storage-in-tests`, and the audit run `2026-01-02_03-04-05-006-0123456789ab` sealed rejected at commit `1111111111111111111111111111111111111111`, with one blocking finding on unit `assertion:real-storage-in-tests:spx/20-drafts.enabler/drafts.md`, none on unit `assertion:no-implicit-removal:spx/20-drafts.enabler/drafts.md`, and the judged path `src/lib/drafts.ts` on each unit
  - When `spx spec status --update` folds recorded evidence for the node
  - Then the node's 4.0 claim holds exactly two `audit` entries: `no-implicit-removal` reads `passed` and `real-storage-in-tests` reads `failed`, each with the run's actor and run token, and each pinned to commit `1111111111111111111111111111111111111111`, `spx/20-drafts.enabler/drafts.md`, and `src/lib/drafts.ts`

## Test.Mapping: [audit-only-state](tests/audit-only-state.mapping.l1.test.ts)

`spx spec status --update` and `spx spec status` resolve the State of a node whose only Assertions are Audit Assertions, each keyed in its claim's `audit` section, from those `audit` entries alone: such a node links no test, eval or probe, so it lacks no required artifact and never resolves to `declared` for want of one, and at `implementation` Malleability it requires no `evidence` entry, because it has no linked Evidence.

| Case        | The node's `audit` entries                                                 | The node's claim history                                                                    | `verification` | `implementation` |
| ----------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------- | ---------------- |
| all-passed  | every row's entry `passed` and current                                     | any                                                                                         | `passing`      | `passing`        |
| one-not-run | one row's entry `not-run`, every other `passed` and current                | never recorded `passing`                                                                    | `specified`    | `specified`      |
| one-failed  | one row's entry `failed`, every other `passed` and current                 | never recorded `passing`                                                                    | `specified`    | `specified`      |
| one-stale   | one row's entry `passed` but not current, every other `passed` and current | never recorded `passing`                                                                    | `specified`    | `specified`      |
| regressed   | one row's entry `failed`, every other `passed` and current                 | recorded `passing` at or after the latest change to its spec or a governing decision record | `failing`      | `failing`        |

## Test.Mapping: [lockfile-pin](tests/lockfile-pin.mapping.l1.test.ts)

For a language whose dependencies a lockfile resolves, `spx spec status --update` writes the pin of an Agentic result without any lockfile and the pin of a Deterministic or Attested result with every lockfile its run read, so a commit that changes only a lockfile the run read leaves current every Agentic entry whose other read paths it leaves unchanged.

| Case           | Entry                                         | Lockfiles in the pin        | After a commit that changes only a lockfile the run read |
| -------------- | --------------------------------------------- | --------------------------- | -------------------------------------------------------- |
| test-entry     | a `test` entry from a sealed test run journal | every lockfile its run read | not current                                              |
| eval-entry     | an `eval` entry from a sealed eval run        | every lockfile its run read | not current                                              |
| probe-entry    | a `probe` entry from an attested run          | every lockfile its run read | not current                                              |
| audit-entry    | an `audit` entry from a sealed audit run      | none                        | current                                                  |
| evidence-entry | an `evidence` entry from a sealed audit run   | none                        | current                                                  |

## Test.Mapping: [assertion-audit-fold](tests/assertion-audit-fold.mapping.l1.test.ts)

`spx spec status --update` folds each `assertion:<slug>:<spec>` unit of a sealed audit run into its own `audit` entry under the unit's slug, by what the run records for that unit, whatever the run's terminal status.

| Case                    | What the run records for the unit                      | Entry under the unit's slug                                                                       |
| ----------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| approved-run            | no blocking finding, judged paths, run sealed approved | `passed`, with the run's actor and run, pinned to the run's commit, the spec and the judged paths |
| rejected-run-clean-unit | no blocking finding, judged paths, run sealed rejected | `passed`, with the run's actor and run, pinned to the run's commit, the spec and the judged paths |
| finding-on-unit         | a blocking finding on the unit, judged paths           | `failed`, with the run's actor and run, pinned to the run's commit, the spec and the judged paths |
| no-judged-paths         | no judged paths                                        | `not-run`, with no pin                                                                            |
| newer-run-same-slug     | a newer sealed run, its pin current, has the slug      | the newer run's unit folds, and the older run's unit folds nowhere                                |
| stale-pin               | judged paths that changed since the run's commit       | no entry from that run                                                                            |

## Test.Mapping: [lifecycle-classification](tests/node-status.mapping.l1.test.ts)

Classification resolves a 4.0 claim or a version-1 claim to one lifecycle state and maps verification results to lifecycle inputs according to claim shape.

| Case                 | Claim shape and condition                                                                                                                                              | Result                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| four-zero-precedence | 4.0 claim: all required current and passed -> `passing`; prior `passing` at/after declaration change -> `failing`; missing artifact -> `declared`; else -> `specified` | resolved lifecycle state from per-entry `verdict` with no `overall` rollup                |
| v1-precedence        | version-1 claim: no linked refs -> `declared`; in `spx/EXCLUDE` -> `specified`; all passed -> `passing`; else -> `failing`                                             | resolved lifecycle state with `overall` mapped (`passed`, `failed`, `partial`, `not-run`) |

## Test.Mapping: [tracked-paths](tests/tracked-paths.mapping.l1.test.ts)

The tracked-path query maps `git ls-files -z` outcomes in the product directory to the tracked path set.

| Case             | Git outcome                            | Result           |
| ---------------- | -------------------------------------- | ---------------- |
| listing-succeeds | exit 0 with NUL-delimited tracked list | that tracked set |
| listing-fails    | non-zero exit or unavailable runner    | no tracked set   |

## Test.Mapping: [composite-probe-pin](tests/composite-probe-pin.mapping.l1.test.ts)

`spx spec status --update` folds a `probe` entry to `passed` only from a sealed `driveMode: spx` probe run carrying a verified signed `manifest`, pinning all eight composite tuple digests (`commitSha`, `skillSubtreeSha`, `sandboxImageDigest`, `harnessBinaryDigests`, `proxyPolicyDigest`, `graderCommitSha`, `canaryBundleDigest`, `trajectoryDigests`) on the entry; any drift in those digests invalidates pin currency.

| Case               | Probe evidence or active tuple state                                        | Projected entry and currency                                                              |
| ------------------ | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| spx-signed-current | sealed `driveMode: spx` run with verified signed `manifest` matching tuple  | `passed`, carrying `compositePin` alongside `commit`, `read`, `actor`, and `run`; current |
| composite-drift    | committed `probe` entry whose `compositePin` differs on any of the 8 fields | not current; node cannot derive `passing`                                                 |
| caller-unsigned    | sealed `driveMode: caller` local-iteration run                              | `not-run` with no pin                                                                     |

## Test.Property: status writer and tracked paths

- [claim-shape-round-trip](tests/node-status.property.l1.test.ts): Every `spx.status.json` the writer produces parses as the claim of the methodology version the product declares: a 4.0 claim carries `state`, `malleability`, and `verification` results grouped by type, each entry carrying a `verdict` of `passed`, `failed`, or `not-run`, a passed or failed entry carrying a pin of `commit` and `read` paths that include the node's spec, and no `overall` rollup; a version-1 claim carries `schemaVersion: 1` and a `verification` object whose mechanism keys are `test`, `eval`, or `audit`, whose `overall` values are `passed`, `failed`, `partial`, or `not-run`, and whose evidence-reference values are `passed`, `failed`, or `not-run`.
- [tracked-path-predicate](tests/tracked-path-inclusion.property.l1.test.ts): The tracked-path predicate admits a path exactly when the path is a git-tracked file or an ancestor directory of one, and admits every path when no tracked set is available.

## Test.Compliance: status persistence

- [tracked-nodes-only](tests/node-status.compliance.l1.test.ts): ALWAYS: `spx spec status --update` writes an `spx.status.json` file in each tracked output-node directory and none for a `.product`, recording the claim of the methodology version the product declares for that node's results.
- [read-paths-never-write](tests/node-status.compliance.l1.test.ts): NEVER: a status read path — `spx spec status` without `--update`, the node-status evidence provider read through `readSpecTree`, the node-status EXCLUDE membership reader, or the status reader — writes `spx.status.json`.
- [recorded-evidence-only](tests/node-status.compliance.l1.test.ts): ALWAYS: `spx spec status --update` derives pass/fail/not-run outcomes for linked verification references, audit rule slugs, and required evidence kinds only from recorded evidence the owning verification surface produced, and classifies every node without executing verification.
- [no-byte-identical-write](tests/node-status.compliance.l1.test.ts): NEVER: `spx spec status --update` writes `spx.status.json` into a node directory whose file already equals, byte for byte, the projection it would write, so an update over a checkout whose every committed claim equals its projection writes no `spx.status.json`.
- [rewrites-drifted-claim](tests/node-status.compliance.l1.test.ts): ALWAYS: `spx spec status --update` over a checkout whose committed `spx.status.json` differs from the projection of the recorded evidence rewrites that file to the projection, so the update leaves `spx/` changed.
- [claim-comparison-scope](tests/claim-comparison.compliance.l1.test.ts): ALWAYS: the committed-status comparison reports a difference exactly when a node's state, an entry's verdict, an entry's read set, or a `probe` entry's `compositePin` differs between the committed and the regenerated claim, and reports none when only pin commits differ.
- [missing-claim-fallback](tests/node-status.compliance.l1.test.ts): NEVER: a consumer treats a missing `spx.status.json` as an error or a fixed state — absence routes to live derivation.
- [untracked-node-excluded](tests/node-status.compliance.l1.test.ts): NEVER: `spx spec status --update` writes `spx.status.json` into a node-shaped directory with no git-tracked file under it; such a directory is excluded from the update node set and any stale `spx.status.json` already there is removed.
- [node-directory-tracked-boundary](tests/node-status.compliance.l1.test.ts): ALWAYS: the git-tracked boundary is the node directory — `spx spec status --update` records a git-tracked node directory's evidence in full, including an evidence file under it that is not yet individually tracked.

## Test.Compliance: probe proof

- [spx-signed-probe-only](tests/probe-proof.compliance.l1.test.ts): NEVER: `spx spec status --update` records `passed` for a `probe` entry from a `driveMode: caller` run or from a run whose `manifest` signature failed verification.
- [composite-pin-drift-invalidates](tests/probe-proof.compliance.l1.test.ts): ALWAYS: a committed `probe` entry reports not current whenever any of the eight digests in its `compositePin` differs from the checkout's active composite tuple.

## Audit: status boundaries

- co-located-identity: ALWAYS: each `spx.status.json` is co-located in the directory of the node it describes; node identity comes from file location, not file content.
- git-owns-facts: ALWAYS: `spx.status.json` stores only results that Git cannot answer; node identity, assertion text, evidence links, test source, eval definitions, audit rules, configuration, authorship, and time come from Git, which also compares a pinned commit with the tree over the read paths.
- ci-status-drift-gate: ALWAYS: CI runs the deterministic gate a developer runs locally, `just check`, on every pull-request head targeting the default branch and every push to the default branch whose changed paths do not all lie in `CLAUDE.md`, `AGENTS.md`, `README.md`, `LICENSE`, and `docs/**`; the gate runs Validate, then, once it passes and unless every changed path since the base commit is a `.md` file outside `spx/`, `src/`, `testing/`, `methodology/`, `migration/`, `tests/`, `*/tests/`, `evals/`, `*/evals/`, `SKILL.md`, `*/SKILL.md`, `references/`, and `*/references/`, runs the configured verification suite and `spx spec status --update --check`, and fails when a node's regenerated state or an entry's regenerated verdict, read set, or `compositePin` differs from the committed claim, never when only a pin commit differs.
- machine-written-json-only: NEVER: `spx.status.json` is hand-authored or offered as `spx.status.yaml`/`spx.status.toml` — it is a machine-written JSON artifact.
- no-runner-composition: NEVER: the status path composes a language-specific test runner — outcomes arrive through the injected resolver over recorded verification evidence.

## Test.Scenario: real boundary

- [agrees-with-real-repository](tests/node-status.scenario.l2.test.ts):
  - Given a product with one tracked Node whose committed claim differs from its recorded evidence and one untracked node-shaped directory, once in the in-memory file tree with scripted git answers and once as a temporary git repository
  - When `spx spec status --update` runs over each
  - Then both write the same claim for the tracked Node and none for the untracked directory
