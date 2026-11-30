# Status File Contract

GOVERNS the co-located, machine-written `spx.status.json` claim of each output node and the `spx spec status` reads and writes of it
SO THAT an author who publishes a node's verification results, and CI and every Verifier that check them
CAN RELY ON one claim per output node, in the shape of the methodology version the product declares, holding only results Git cannot answer, each pinned so its currency against the checkout is checkable, and produced by no status command that executes verification

## Verification

### Test.Conformance: claim shape

- claim-shape: ALWAYS: a generated `spx.status.json` conforms to the shape of the methodology version the product declares
- claim-contents: `spx.status.json` is the claim of the methodology version the product declares: the 4.0 claim carries `state`, `malleability`, and `verification` results grouped by type, with `test`, `eval` and `probe` entries keyed by the node-relative path their slug link or their tag links, `audit` entries keyed by the leading slug of the Audit Assertion each records, or by the rule slug of an audit tag, `evidence` entries keyed by the kind of evidence audited, and a variant's copies of its parent's entries keyed by tree-absolute path; every entry carries its `verdict` of `passed`, `failed` or `not-run`, a passed or failed entry carries a pin of `commit` and `read` paths, an Agentic or Attested entry also carries `actor` and `run`, an `evidence` entry exists only on an implementation-malleable node, one per kind of linked evidence it has, and the 4.0 claim stores no `overall` rollup. A `.product` carries no claim. The version-1 claim, with `schemaVersion: 1` and mechanism objects keyed by `test`, `eval` and `audit` that carry `overall` values of `passed`, `failed`, `partial` or `not-run`, stays readable.

### Test.Mapping: state-source

`spx spec status` derives lifecycle state from committed verification results when `spx.status.json` exists and falls back to live structural derivation when it is absent.

| Case          | `spx.status.json` | Lifecycle state derives from       |
| ------------- | ----------------- | ---------------------------------- |
| claim-present | present           | the committed verification results |
| claim-absent  | absent            | the live structural derivation     |

### Test.Compliance: derivation and fold

- derivation-and-fold: ALWAYS: `spx spec status` derives a node's lifecycle state from committed verification results when `spx.status.json` exists and derives live structural state when it is absent. From a 4.0 claim it derives `passing` when every result the malleability requires is current and passed; `failing` otherwise when the node's claim recorded `passing` at a commit at or after the latest change to its spec or a decision record governing it, which Git answers, a deleted artifact included; `declared` when a required verification artifact is missing; and `specified` otherwise. `--update` folds the results a recorded verification run produced: a committed entry whose pin is current and whose verdict and read set equal the run's stays as committed, a reference a run covers whose evidence is stale keeps its committed entry when one exists and, with none committed, is written `not-run` with no pin, which CI regeneration over the fresh result of the configured suite replaces, a test reference no run covers is `not-run` with no pin, and a committed eval, probe, audit or evidence entry no run covers stays as committed while its pin is current and is `not-run` with no pin otherwise. `--update` writes a node's `spx.status.json` only when the file is absent or its bytes differ from the projection it would write; a node whose committed file already equals that projection keeps its file untouched, so an update over a current checkout writes no `spx.status.json`. `--update` writes the claim only in a run where Validate has already passed for the checkout, as CI orders it, and takes no Validate input. Neither form executes verification.
- regeneration-rewrites: ALWAYS: regenerating the status projection over a checkout whose committed `spx.status.json` differs from the projection of the recorded evidence rewrites that file to the projection, so the regeneration leaves `spx/` changed
- unchanged-file-untouched: NEVER: `spx spec status --update` writes `spx.status.json` into a node directory whose file already equals the regenerated projection byte for byte
- committed-comparison: ALWAYS: the committed-status comparison reports a difference exactly when a node's state or an entry's verdict or read set differs between the committed and the regenerated claim, and reports none when only pin commits differ

### Test.Compliance: pins

- read-set-contents: ALWAYS: a read set holds the declaration, the verification artifact and the subject: the fold adds the node's spec and the linked artifact to the paths the adapter reported, a `probe` pin names the spec, the probe's directory and the implementation files the attested run observed, an `evidence` pin names the spec, the node's `tests/` or `evals/` directory and the implementation files its linked verification reached, and an `audit` pin names the spec and the subject paths its verification run records
- pin-invalidation: ALWAYS: a change to one pinned path marks exactly the results whose pins read it as not current, except an Audit or evidence result whose every changed pinned path is a spec changed only by link-format edits
- unrelated-commit: ALWAYS: an unrelated commit rewrites no pin, and regenerating the projection from the checkout reproduces every committed claim

### Test.Mapping: pinned-result

A 4.0 claim records a passed or failed result exactly when its read set holds the node's spec, the verification artifact (a probe's whole directory) and a subject path, and every read path matched the checked-out commit; any other result reads `not-run` with no pin.

| Case                 | Result and its read set                                                                                      | Recorded as                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| complete             | the spec, the verification artifact (a probe's whole directory) and a subject path, each matching the commit | passed or failed, with a pin |
| no-spec              | the read set lacks the node's spec                                                                           | `not-run`, no pin            |
| no-artifact          | the read set lacks the verification artifact                                                                 | `not-run`, no pin            |
| no-subject           | the read set lacks a subject path                                                                            | `not-run`, no pin            |
| uncommitted-path     | a read path differs from the checked-out commit                                                              | `not-run`, no pin            |
| no-adapter-read-set  | the result comes from an adapter that reports no read paths                                                  | `not-run`, no pin            |
| unjournaled-language | the result comes from a language whose runs are not journaled                                                | `not-run`, no pin            |

### Test.Mapping: failing-derivation

A 4.0 claim derives `failing` exactly when the node's claim recorded `passing` at or after its latest declaration change and it is not now `passing`, and stays `failing` across later projections.

| Case          | The node's claim                                                                      | State now   |
| ------------- | ------------------------------------------------------------------------------------- | ----------- |
| regressed     | recorded `passing` at or after its latest declaration change, and is not now passing  | `failing`   |
| stays-failing | recorded `failing` by the case above at an earlier projection, and is not now passing | `failing`   |
| stale-passing | recorded `passing` only before its latest declaration change                          | not failing |
| never-passed  | never recorded `passing`                                                              | not failing |
| passing-now   | has every required result current and passed                                          | `passing`   |

### Test.Mapping: claim-versions

A version-1 claim and a 4.0 claim are each read and reported with their shape.

| Case      | Claim read                                                                    | Reported with         |
| --------- | ----------------------------------------------------------------------------- | --------------------- |
| version-1 | `schemaVersion: 1` with mechanism objects that carry `overall` rollups        | the version-1 shape   |
| four-zero | `state`, `malleability` and `verification` results grouped by type, no rollup | the 4.0 claim's shape |

### Test.Mapping: lockfile-pin

For a language whose dependencies a lockfile resolves, the pin of an Agentic result names no lockfile and the pin of a Deterministic or Attested result keeps every lockfile its run read, so a commit that changes only a lockfile the run read leaves current every Agentic entry whose other read paths it leaves unchanged.

| Case           | Entry                                         | Lockfiles in the pin        | After a commit that changes only a lockfile the run read |
| -------------- | --------------------------------------------- | --------------------------- | -------------------------------------------------------- |
| test-entry     | a `test` entry from a sealed test run journal | every lockfile its run read | not current                                              |
| eval-entry     | an `eval` entry from a sealed eval run        | every lockfile its run read | not current                                              |
| probe-entry    | a `probe` entry from an attested run          | every lockfile its run read | not current                                              |
| audit-entry    | an `audit` entry from a sealed audit run      | none                        | current                                                  |
| evidence-entry | an `evidence` entry from a sealed audit run   | none                        | current                                                  |

### Test.Mapping: audit-entry-key

The 4.0 claim keys the `audit` entry of each audit-bearing row of a node's spec by the grammars the methodology declaration selects, whichever file form the spec takes, and holds no `audit` entry for any other row.

| Case              | Row of the node's spec                                                                         | Grammar the row is read under | `audit` entry key    |
| ----------------- | ---------------------------------------------------------------------------------------------- | ----------------------------- | -------------------- |
| audit-assertion   | an untagged Audit Assertion that opens with a leading slug                                     | 4.0                           | its leading slug     |
| linked-audit-tag  | a row closed by an `audit` link to `audits/{rule-slug}.md`                                     | 3.x                           | the link's rule slug |
| slugged-audit-tag | a row closed by an `[audit:{rule-slug}]` tag                                                   | 3.x                           | the tag's rule slug  |
| pathless-tag      | a row closed by an audit or review tag with no rule slug                                       | 3.x                           | no entry             |
| unslugged         | an Audit Assertion with no leading slug and no tag                                             | 4.0                           | no entry             |
| tag-without-3x    | a row closed by any audit or review tag, under a declaration that selects only the 4.0 grammar | none                          | no entry             |

### Test.Compliance: migration source

- migration-source-state: ALWAYS: while a product declares a `methodology.migratingFrom` on the 3.0, 3.1, or 3.2 line, a node whose spec is written in the migration source's grammar derives its State from its claim by the rule of the declared target version, measured against the Malleability its spec declares, an absent field meaning `implementation`; the grammar a spec is written in changes no State rule, and spx keeps no second rule for source-grammar nodes.
- pathless-audit-unkeyed: ALWAYS: at `verification` or `implementation` Malleability, a source-grammar Assertion closed by an audit or review tag with no rule slug keys no `audit` entry, so the result the target rule requires for it cannot be recorded and its node never derives `passing` until the Assertion becomes a slugged Audit Assertion or carries a linked audit tag; at `spec` Malleability the target rule requires no audit result for it.

### Audit: writes

- ci-regeneration: ALWAYS: CI runs Validate, then, once it passes, the configured verification suite, and then regenerates the status projection on every pull-request head targeting the default branch and every push to the default branch whose changed paths do not all lie in the instruction-document paths `CLAUDE.md`, `AGENTS.md`, `README.md`, `LICENSE`, and `docs/**`, and rejects the commit when a node's regenerated state or an entry's regenerated verdict or read set differs from the committed claim, never when only a pin commit differs
- single-writer: ALWAYS: write `spx.status.json` only through the `spx spec status --update` path — every other path reads
- validate-before-write: ALWAYS: `spx spec status --update` writes a claim only in a run where Validate has already passed for the checkout; the writer takes no Validate input and assumes no Validate result
- fold-from-evidence: ALWAYS: fold `spx spec status --update` verification results from the evidence the configured verification surfaces recorded
- keep-committed-entry: ALWAYS: keep the committed entry, with its verdict, pin, actor and run, of an evidence reference whose pin is current and whose verdict and read set equal the recorded run's, and of one a recorded run covers whose evidence is stale — the claim stands until a run records a replacement
- uncovered-test-reference: NEVER: keep a committed entry for a test reference no recorded run covers — it reads `not-run` with no pin, so the regenerated projection refutes a deterministic claim no run produces; a committed eval, probe, audit or evidence entry whose pin is current stays, because CI checks those pins and reruns only deterministic results
- no-execution: NEVER: execute verification from `spx spec status` in any form, `--update` included — the status path folds recorded evidence and a verification surface produces it

### Audit: claim content

- co-located: ALWAYS: place each `spx.status.json` in the directory of the node it describes; node identity comes from file location, not file content
- git-answers: ALWAYS: store only results that Git cannot answer; node identity, assertion text, evidence links, test source, eval definitions, audit rules, config, authorship, and time come from Git, which also compares a pinned commit with the tree over the read paths
- report-derivable: ALWAYS: report only derivable state from `spx spec status` without `--update`: the committed verification projection when present, otherwise the live structural derivation
- missing-is-live: NEVER: treat a missing `spx.status.json` as an error or a fixed state; absence routes to live derivation
- json-only: NEVER: offer `spx.status.yaml` or `spx.status.toml` — the status file is machine-written JSON only
- pin-dependency-tree: NEVER: a pin claims anything about the installed dependency tree — a pin that names a lockfile names the resolution its result ran under, and the runner owns the conformance of its installed dependencies to that lockfile
