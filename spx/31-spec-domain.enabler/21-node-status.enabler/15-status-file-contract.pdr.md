# Status File Contract

GOVERNS the co-located, machine-written `spx.status.json` claim each output node commits, its pin currency (including composite tuple pinning for CI-signed `driveMode: spx` probe entries), its lifecycle derivation, and CI's status-projection check
SO THAT `spx spec status`, `spx spec status --update`, CI gates, and downstream verification consumers
CAN RELY ON committed verification projections that Git reproduces and checks without executing verification on read paths, invalidating every entry whose pinned read paths or composite probe tuple drift and never admitting unsigned local `driveMode: caller` probe runs as passing merge proof

## Test.Mapping: claim-shape

Each output node's `spx.status.json` conforms to the methodology version declared in `spx.config.yaml`; a `.product` carries no claim, and a version-1 claim remains readable alongside 4.0 claims.

| Case         | Claim version | Stored structure                                                                                                                                                                                                                               |
| ------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| four-zero    | `4.0`         | `state`, `malleability`, and `verification` grouped by `test`, `eval`, `probe`, `audit`, `evidence`; passed/failed entries carry `commit` and `read` pin (`actor`/`run` for Agentic/Attested; `compositePin` for `probe`); no `overall` rollup |
| variant-copy | `4.0` variant | variant carries its parent's entries keyed by tree-absolute path; parent carries state derived across variants and no results                                                                                                                  |
| version-one  | `1`           | `schemaVersion: 1` with `test`, `eval`, `audit` objects carrying `overall` (`passed`, `failed`, `partial`, `not-run`) and bare reference verdicts                                                                                              |

## Test.Mapping: lifecycle-derivation

`spx spec status` derives lifecycle state from committed verification results when `spx.status.json` exists and falls back to live structural derivation when it is absent.

| Case      | Condition over a 4.0 claim                                                                                                | Derived state |
| --------- | ------------------------------------------------------------------------------------------------------------------------- | ------------- |
| passing   | every required result is current and `passed`                                                                             | `passing`     |
| failing   | not `passing`, and Git history records `passing` at or after the latest change to the node's spec or a governing decision | `failing`     |
| declared  | neither `passing` nor `failing`, and a required verification artifact is missing                                          | `declared`    |
| specified | neither `passing`, `failing`, nor `declared`                                                                              | `specified`   |

## Test.Mapping: lockfile-pin

For a language whose dependencies a lockfile resolves, the pin of an Agentic result names no lockfile and the pin of a Deterministic or Attested result keeps every lockfile its run read, so a commit that changes only a lockfile the run read leaves current every Agentic entry whose other read paths it leaves unchanged.

| Case           | Entry                                         | Lockfiles in the pin        | After a commit that changes only a lockfile the run read |
| -------------- | --------------------------------------------- | --------------------------- | -------------------------------------------------------- |
| test-entry     | a `test` entry from a sealed test run journal | every lockfile its run read | not current                                              |
| eval-entry     | an `eval` entry from a sealed eval run        | every lockfile its run read | not current                                              |
| probe-entry    | a `probe` entry from an attested run          | every lockfile its run read | not current                                              |
| audit-entry    | an `audit` entry from a sealed audit run      | none                        | current                                                  |
| evidence-entry | an `evidence` entry from a sealed audit run   | none                        | current                                                  |

## Test.Mapping: composite-probe-pin

`spx spec status --update` folds a `probe` entry to `passed` only from a sealed `driveMode: spx` probe run with a verified signed `manifest`, pinning its eight composite tuple digests alongside its `commit` and `read` paths; any drift in those digests or read paths marks the entry not current.

| Case               | Probe run or checkout state                                                       | Projected entry and currency                                                                         |
| ------------------ | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| spx-signed-current | sealed `driveMode: spx` run with verified signed `manifest` matching active tuple | `passed`, pinned to `commit`, `read` paths, `actor`, `run`, and eight-digest `compositePin`; current |
| composite-drift    | committed `probe` entry whose `compositePin` differs on any of the eight digests  | not current; node cannot derive `passing`                                                            |
| caller-unsigned    | sealed `driveMode: caller` local-iteration run (no CI-signed `spx` manifest)      | `not-run` with no pin (local iteration never folds to committed merge proof)                         |
| missing-read-paths | run missing node spec, probe directory, subject path, or matching checkout commit | `not-run` with no pin                                                                                |

## Test.Compliance: projection and currency

- rewrite-only-on-change: ALWAYS: regenerating the status projection over a checkout whose committed `spx.status.json` differs from the projection rewrites that file, and never writes into a node directory whose file already equals the projection byte for byte.
- comparison-ignores-commit-only: ALWAYS: the committed-status comparison reports a difference exactly when a node's state, an entry's verdict, an entry's read set, or a `probe` entry's `compositePin` differs between the committed and regenerated claims, and reports none when only pin commits differ.
- pin-invalidation-precision: ALWAYS: a change to one pinned path marks exactly the results whose pins read it as not current, except an Audit or evidence result whose every changed pinned path is a spec changed only by link-format edits; an unrelated commit rewrites no pin.
- failing-persists-across-projections: ALWAYS: a 4.0 claim derives `failing` once it recorded `passing` at or after its latest declaration change and is not now `passing`, and stays `failing` across later projections until every required result passes again.
- read-set-completeness: ALWAYS: a 4.0 claim records a passed or failed result only when its read set holds the node's spec, the verification artifact (a probe's whole directory), and a subject path, and every read path matched the checked-out commit; any other result reads `not-run` with no pin.
- spx-signed-probe-required: NEVER: `spx spec status --update` folds a `driveMode: caller` probe run or an unverified manifest into a committed passing `probe` entry.
- composite-pin-invalidation: ALWAYS: any change to `commitSha`, `skillSubtreeSha`, `sandboxImageDigest`, `harnessBinaryDigests`, `proxyPolicyDigest`, `graderCommitSha`, `canaryBundleDigest`, or `trajectoryDigests` invalidates the committed `probe` entry's currency.

## Audit: storage and ownership

- ci-regeneration-gate: ALWAYS: CI runs the deterministic gate a developer runs locally, `just check`, on every pull-request head targeting the default branch and every push to the default branch whose changed paths do not all lie in `CLAUDE.md`, `AGENTS.md`, `README.md`, `LICENSE`, and `docs/**`; the gate runs Validate, then, once it passes and unless every changed path since the base commit is a `.md` file outside `spx/`, `src/`, `testing/`, `methodology/`, `migration/`, `tests/`, `*/tests/`, `evals/`, `*/evals/`, `SKILL.md`, `*/SKILL.md`, `references/`, and `*/references/`, runs the configured verification suite and regenerates the status projection, failing when a node's regenerated state, verdict, read set, or `compositePin` differs from the committed claim, never when only a pin commit differs.
- single-writer-surface: ALWAYS: write `spx.status.json` only through `spx spec status --update` after Validate has passed; every other path reads only, and no `spx spec status` path executes verification or offers YAML/TOML status files.
- co-located-git-boundary: ALWAYS: place each `spx.status.json` in the directory of the node it describes and store only results Git cannot answer; node identity, assertion text, evidence links, test source, eval definitions, audit rules, config, authorship, and time come from Git.
- fold-from-recorded-evidence: ALWAYS: `spx spec status --update` folds outcomes solely from recorded evidence the owning verification surfaces produced, without composing a language-specific test runner.
- missing-claim-routes-live: NEVER: treat a missing `spx.status.json` as an error or a fixed state; absence routes to live structural derivation.
- committed-entry-retention: ALWAYS: keep a committed entry whose pin is current and whose verdict, read set, and `compositePin` equal the recorded run's, and keep a committed eval, probe, audit, or evidence entry whose pin is current when no newer run covers it; never keep a committed test entry that no recorded run covers.
- pin-dependency-tree: NEVER: a pin claims anything about the installed dependency tree — a pin that names a lockfile names the resolution its result ran under, and the runner owns the conformance of its installed dependencies to that lockfile.
