# Audit Payload

GOVERNS the structured payload contract, unit nesting, severity taxonomy, and terminal rollup of `--verification-type audit` runs, including the mechanical Probe-existence close gate
SO THAT audit run drivers, leaf skill producers, merge workflows, and close gates
CAN RELY ON one public `audit` verification type whose terminal verdict derives solely from recorded coverage, unit-scoped findings, review-unit decomposition, and verified Probe evidence on every required declared Probe of audited Nodes, never from producer-asserted terminal metadata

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

| Case                   | Recorded evidence                                                                                                                                                                                                                                                                                                 | Terminal status |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| covered-clean          | every required non-gap unit `audited` or `not-applicable`, matching file root if file-scoped, no blocking/debt findings, all required Probes on audited Nodes verified (CI-signed `driveMode: spx` when a trusted Probe public key is configured, or current passing `driveMode: caller` when none is configured) | `approved`      |
| no-units               | zero valid scope units                                                                                                                                                                                                                                                                                            | `rejected`      |
| root-missing           | file-scoped run with a missing or mismatched file root                                                                                                                                                                                                                                                            | `rejected`      |
| required-gap           | any required coverage-gap unit                                                                                                                                                                                                                                                                                    | `rejected`      |
| required-uncovered     | any required unit with coverage status `unsupported`, `missing-skill`, `skipped`, or `incomplete`                                                                                                                                                                                                                 | `rejected`      |
| several-review-units   | more than one recorded `changeset`/`review-unit` unit                                                                                                                                                                                                                                                             | `rejected`      |
| blocking-or-debt       | any finding with severity `blocking` or `debt`                                                                                                                                                                                                                                                                    | `rejected`      |
| missing-required-probe | close-audit run covering a non-exempt audited Node with a declared `Probe:` assertion lacking verified Probe evidence (missing, `not-run`, `failed`, stale, or `driveMode: caller`-only when a trusted Probe public key is configured)                                                                            | `rejected`      |
| filed-or-stale-only    | covered as in `covered-clean`, and every finding `filed` or `stale`                                                                                                                                                                                                                                               | `approved`      |
| optional-uncovered     | covered as in `covered-clean`, and an optional uncovered unit                                                                                                                                                                                                                                                     | `approved`      |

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
- audit-finding-schema: ALWAYS: audit finding validation requires a referenced audit unit already recorded as scope evidence in the run, stable producer identity, producer provenance, rule, severity `blocking`, `debt`, `filed`, or `stale`, message, and evidence payload, and additionally requires the `ISSUES.md` entry reference — the note's path and the entry's heading — for a `filed` or `stale` finding and base-ref evidence for a `filed` finding.

## Test.Property: review units

- several-review-units-rejected: For every audit run recording more than one `changeset`/`review-unit` unit, terminal rollup is `rejected` whatever its coverage statuses and finding count.
- review-unit-order-preserved: For every recorded sequence of `changeset`/`review-unit` units, the projected coverage inventory preserves the order in which they were recorded.

## Test.Compliance: audit boundaries and close gate

- single-audit-type: ALWAYS: audit verification-type registration accepts `audit` as a supported verification type without adding audit subtype commands, and neither audit class nor audit kind appears as a public command path segment under `spx verification run`.
- file-scoped-root-anchored: ALWAYS: a file-scoped audit run accepts its first scope unit only when it is required, has no parent, and its subject path equals the normalized file selector; each later child unit names a parent already recorded in the run, while its own subject may identify a related file.
- changeset-root-anchored: ALWAYS: a run whose first scope unit carries audit class `changeset` accepts that unit only when the run is changeset-scoped and the unit is required, has no parent, and its subject equals the run's changeset scope identity — whether its audit kind is `coherence` or `coverage-gap`; every later `changeset`/`review-unit` unit names a recorded `coherence` root as its parent.
- filed-stale-reference-required: ALWAYS: a `filed` or `stale` audit finding without its entry reference, or a `filed` finding without base-ref evidence, is rejected before any journal event appends, naming the missing field path.
- no-terminal-metadata: ALWAYS: audit finish rejects any supplied terminal metadata because audit terminal state derives only from audit coverage, finding evidence, and required Probe-existence checks.
- probe-existence-close-gate: ALWAYS: on a close-audit run, covered Nodes derive from the run's explicit scope units and judged paths (falling back to recorded change inventory only when neither names an output Node under `spx/`), so unrelated Nodes touched on the default branch since `Base` are excluded; Spec-Malleable Nodes whose status is `declared` (carrying unlinked `Probe:` assertions owned by downstream Changes) are exempt; for every remaining covered Node whose spec declares one or more `Probe:` assertions, terminal rollup verifies that every declared Probe has a current, passing Probe result — requiring a CI-signed `driveMode: spx` manifest or eight-digest `compositePin` claim when a trusted Probe public key is configured (`verification.probePublicKey` or `SPX_VERIFY_PROBE_PUBLIC_KEY`), and accepting a current, passing `driveMode: caller` sealed Probe run when no trusted Probe public key is configured — rejecting the close audit before sealing when any required Probe is missing, `not-run`, `failed`, stale, or `driveMode: caller`-only under a configured trusted key, naming the missing or unverified Probe path and slug.

## Audit: payload separation

- coverage-finding-separation: ALWAYS: audit payload specifications preserve the distinction between audit coverage evidence and audit finding evidence.
