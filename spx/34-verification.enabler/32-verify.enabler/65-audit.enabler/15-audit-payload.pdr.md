# Audit Payload

GOVERNS the structured payload contract, unit nesting, severity taxonomy, and terminal rollup of `--verification-type audit` runs, including the mechanical Probe-existence close gate
SO THAT audit run drivers, leaf skill producers, merge workflows, and close gates
CAN RELY ON one public `audit` verification type whose terminal verdict derives solely from recorded coverage, unit-scoped findings, review-unit decomposition, and verified `driveMode: spx` Probe evidence on every required declared Probe of audited Nodes, never from producer-asserted terminal metadata

## Test.Mapping: changeset-class-kinds

Every registered audit kind maps to accepted or rejected under audit class `changeset`.

| Case         | Audit kind under class `changeset` | Result   |
| ------------ | ---------------------------------- | -------- |
| coherence    | `coherence`                        | accepted |
| review-unit  | `review-unit`                      | accepted |
| coverage-gap | `coverage-gap`                     | accepted |
| other-kind   | every other registered audit kind  | rejected |

## Test.Mapping: terminal-rollup

Audit terminal rollup maps recorded coverage, findings, review-unit count, and required Probe evidence on close audits to `approved` or `rejected`.

| Case                    | Recorded evidence                                                                                                                                                                                                                                                                                                                                                                                                                     | Terminal status |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| covered-clean           | every required non-gap unit `audited` or `not-applicable`, matching file root if file-scoped, no blocking/debt findings, and either `probeTrustedPublicKey` is unconfigured (close-audit Probe gate inactive), zero Probes apply, or every required Probe is verified (fresh passing CI-signed `driveMode: spx` Probe on the merge commit for changed governed artifacts; current trusted carry-forward for unchanged sibling Probes) | `approved`      |
| no-units                | zero valid scope units                                                                                                                                                                                                                                                                                                                                                                                                                | `rejected`      |
| root-missing            | file-scoped run with a missing or mismatched file root                                                                                                                                                                                                                                                                                                                                                                                | `rejected`      |
| required-gap            | any required coverage-gap unit                                                                                                                                                                                                                                                                                                                                                                                                        | `rejected`      |
| required-uncovered      | any required unit with coverage status `unsupported`, `missing-skill`, `skipped`, or `incomplete`                                                                                                                                                                                                                                                                                                                                     | `rejected`      |
| several-review-units    | more than one recorded `changeset`/`review-unit` unit                                                                                                                                                                                                                                                                                                                                                                                 | `rejected`      |
| blocking-or-debt        | any finding with severity `blocking` or `debt`                                                                                                                                                                                                                                                                                                                                                                                        | `rejected`      |
| missing-required-probe  | close-audit run when `probeTrustedPublicKey` is configured, covering a Node with a required declared `Probe:` assertion that is missing, `not-run`, `failed`, stale, `driveMode: caller`-only, prose-exempted ("barred"/"deferred"), or lacking a fresh merge-commit CI-signed `driveMode: spx` Probe for a changed governed artifact                                                                                                 | `rejected`      |
| unconfigured-probe-gate | close-audit run covered as in `covered-clean` covering Nodes with declared `Probe:` assertions when `probeTrustedPublicKey` (`SPX_VERIFY_PROBE_PUBLIC_KEY` or `verification.probePublicKey`) is not configured (close-audit Probe gate inactive)                                                                                                                                                                                      | `approved`      |
| filed-only              | covered as in `covered-clean`, and every finding `filed`                                                                                                                                                                                                                                                                                                                                                                              | `approved`      |
| optional-uncovered      | covered as in `covered-clean`, and an optional uncovered unit                                                                                                                                                                                                                                                                                                                                                                         | `approved`      |

## Test.Mapping: prior-context-selectors

Prior audit context selectors map audit payload fields to run-set context filter inputs.

| Case                   | Audit payload field        | Selector input                 |
| ---------------------- | -------------------------- | ------------------------------ |
| audit-class            | audit class                | the audit class selector       |
| audit-kind             | audit kind                 | the audit kind selector        |
| expected-producer      | expected producer identity | the expected producer selector |
| stable-producer        | stable producer identity   | the stable producer selector   |
| subject-path           | subject path               | the subject path selector      |
| changed-file-partition | changed-file partition     | the changed-file selector      |
| language-partition     | language partition         | the language selector          |
| concern-partition      | concern partition          | the concern selector           |

## Test.Conformance: scope and finding schemas

- audit-scope-schema: ALWAYS: audit scope payload validation accepts nestable units with unit identity, optional parent unit identity, audit class `instructions`, `spec`, `implementation`, `coordination`, or `changeset`, compatible audit kind `skill`, `subagent`, `prompt`, `guide-template`, `spec`, `adr`, `pdr`, `code`, `tests`, `architecture`, `eval-evidence`, `change`, `coherence`, `review-unit`, or `coverage-gap`, subject, coverage requirement `required` or `optional`, coverage status `audited`, `not-applicable`, `unsupported`, `missing-skill`, `skipped`, or `incomplete`, prior-context partitions, expected producer identity, recorded-by run-driver identity, and optional producer provenance when a leaf skill producer executed; `change` is compatible only with `coordination`, and coverage-gap units reject `audited` and `not-applicable` coverage statuses.
- audit-finding-schema: ALWAYS: audit finding validation requires a referenced audit unit already recorded as scope evidence in the run, stable producer identity, producer provenance, rule, severity `blocking`, `debt`, or `filed`, message, and evidence payload, and additionally requires, for a `filed` finding, the carrier reference — either the open Change that covers the defect, in the canonical `owner/repo#number` form, or the list put to the Operator, as an `https://` URL, and never both — and base-ref evidence.

## Test.Property: review units

- several-review-units-rejected: For every audit run recording more than one `changeset`/`review-unit` unit, terminal rollup is `rejected` whatever its coverage statuses and finding count.
- review-unit-order-preserved: For every recorded sequence of `changeset`/`review-unit` units, the projected coverage inventory preserves the order in which they were recorded.

## Test.Compliance: audit boundaries and close gate

- single-audit-type: ALWAYS: audit verification-type registration accepts `audit` as a supported verification type without adding audit subtype commands, and neither audit class nor audit kind appears as a public command path segment under `spx verification run`.
- file-scoped-root-anchored: ALWAYS: a file-scoped audit run accepts its first scope unit only when it is required, has no parent, and its subject path equals the normalized file selector; each later child unit names a parent already recorded in the run, while its own subject may identify a related file.
- changeset-root-anchored: ALWAYS: a run whose first scope unit carries audit class `changeset` accepts that unit only when the run is changeset-scoped and the unit is required, has no parent, and its subject equals the run's changeset scope identity — whether its audit kind is `coherence` or `coverage-gap`; every later `changeset`/`review-unit` unit names a recorded `coherence` root as its parent.
- filed-reference-required: ALWAYS: a `filed` audit finding without its carrier reference, with a carrier reference in neither form or in both, or without base-ref evidence, is rejected before any journal event appends, naming the failing field path.
- no-terminal-metadata: ALWAYS: audit finish rejects any supplied terminal metadata because audit terminal state derives only from audit coverage, finding evidence, and required Probe-existence checks.
- probe-existence-close-gate: ALWAYS: on a close-audit run, the mechanical Probe-existence close gate is opt-in and active strictly when `probeTrustedPublicKey` (`SPX_VERIFY_PROBE_PUBLIC_KEY` or `verification.probePublicKey`) is configured; when `probeTrustedPublicKey` is not configured, the gate is inactive and emits zero required-Probe rejections (never rejecting a close audit with `missing-trust-config` or missing CI-signed `driveMode: spx` Probe evidence). When `probeTrustedPublicKey` is configured, covered Nodes derive from the union of explicit scope units, judged paths, and the merged Changeset's own changed paths (`headCommit^1..headCommit` for a merge commit or `headCommit^..headCommit` for a single-parent commit, excluding intervening default-branch merges since `Base`); every linked `Probe:` row on every covered Node is required, while an unlinked `Probe:` row is exempt only when the merged Changeset modifies solely declaration/governance files (`.spec.md`, `.md` spec, `.adr.md`, `.pdr.md`, `ISSUES.md`, `spx.status.json`) and zero governed skill, probe, or implementation files for that Node, and prose claims ("barred", "deferred", or `not-applicable`/`skipped` audit scope coverage) never exempt a required declared `Probe:` row; for each required Probe on a covered Node whose governed artifact files or probe path changed in the merged Changeset, terminal rollup requires a fresh passing CI-signed `driveMode: spx` Probe run on the close-audit merge commit matching the active composite pin and never allows committed-claim fallback to discharge that fresh merge-commit obligation; for each unchanged sibling Probe on a covered Node, terminal rollup carries forward a current, passing, trusted `driveMode: spx` Probe result against its full declared pin (a current sealed CI-signed `driveMode: spx` run, or a hardened committed `spx.status.json` `probe` claim with `verdict: passed`, complete eight-digest `compositePin` matching `commit`, non-empty `run` provenance, `read` covering the declaring spec and probe path, zero changed pinned paths, active composite-pin match, and no contradicting local unsigned, failed, or `caller`-only run) while rejecting any missing, `not-run`, `failed`, stale, or `caller`-only required Probe before sealing, naming the Probe path, slug, and standing.

## Audit: payload separation

- coverage-finding-separation: ALWAYS: audit payload specifications preserve the distinction between audit coverage evidence and audit finding evidence.
