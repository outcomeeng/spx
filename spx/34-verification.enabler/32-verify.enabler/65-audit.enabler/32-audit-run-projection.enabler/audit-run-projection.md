---
id: 01a22983-cc5c-753d-8b30-cc6e9764a30d
malleability: implementation
---

# Audit Run Projection

PROVIDES audit scope projection, terminal rollup (including the mechanical Probe-existence close gate), and prior-context selector projection over validated audit evidence from `spx/34-verification.enabler/32-verify.enabler/65-audit.enabler/21-audit-evidence-model.enabler`
SO THAT audit run drivers, leaf skill producers, merge workflows, and renderers
CAN finish individual audit runs from coverage evidence, refuse close audits missing verified required Probe evidence, and produce selector inputs for run-set context

## Test.Scenario: audit scope

- [nesting-preserved](tests/audit-scope.scenario.l1.test.ts):
  - Given an audit changeset unit with child spec and implementation units
  - When audit scope evidence is recorded
  - Then the run projection preserves the unit nesting, stable producer identity, and producer provenance
- [clean-coverage](tests/audit-scope.scenario.l1.test.ts):
  - Given an audit unit with no finding
  - When audit scope evidence records `audited`
  - Then the run projection represents clean coverage without adding a finding
- [filed-stale-approved](tests/audit-scope.scenario.l1.test.ts):
  - Given an audit unit whose only findings are `filed` or `stale`
  - When finish derives the terminal status
  - Then the projection seals `approved` with those findings retained under their own disposition

## Test.Mapping: [terminal-rollup](tests/audit-rollup.mapping.l1.test.ts)

Audit terminal rollup maps every required non-gap unit covered by `audited` or `not-applicable`, a matching required file root for a file-scoped run, no `blocking` or `debt` findings, and verified Probe evidence for every required declared Probe on audited non-exempt Nodes of a close-audit run (CI-signed `driveMode: spx` when a trusted Probe public key is configured, or current passing `driveMode: caller` when none is configured) to `approved`; zero valid scope units, a missing or mismatched file root, any required coverage-gap unit, any required unit covered by `unsupported`, `missing-skill`, `skipped`, or `incomplete`, more than one recorded `changeset`/`review-unit` unit, any finding with severity `blocking` or `debt`, or any missing, `not-run`, `failed`, stale, or (under a configured trusted key) `driveMode: caller`-only required Probe on a close-audit run maps to `rejected`; a finding with severity `filed` or `stale` determines no terminal status, so a run whose every finding is `filed` or `stale` maps by its coverage alone; optional uncovered units remain coverage gaps without determining the terminal status.

| Case                   | Recorded evidence                                                                                                                                              | Terminal status |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| covered-clean          | every required non-gap unit `audited` or `not-applicable`, a matching required file root, no findings, required Probes on audited non-exempt Nodes verified    | `approved`      |
| no-units               | zero valid scope units                                                                                                                                         | `rejected`      |
| root-missing           | a file-scoped run with a missing or mismatched file root                                                                                                       | `rejected`      |
| required-gap           | a required coverage-gap unit                                                                                                                                   | `rejected`      |
| required-uncovered     | a required unit covered by `unsupported`, `missing-skill`, `skipped`, or `incomplete`                                                                          | `rejected`      |
| several-review-units   | more than one recorded `changeset`/`review-unit` unit                                                                                                          | `rejected`      |
| blocking-or-debt       | a finding with severity `blocking` or `debt`                                                                                                                   | `rejected`      |
| missing-required-probe | a close-audit run covering a non-exempt audited Node with a declared `Probe:` assertion lacking verified Probe evidence (or `caller`-only under a trusted key) | `rejected`      |
| filed-or-stale-only    | covered as in `covered-clean`, and every finding `filed` or `stale`                                                                                            | `approved`      |
| optional-uncovered     | covered as in `covered-clean`, and an optional uncovered unit                                                                                                  | `approved`      |

## Test.Mapping: [context-selectors](tests/audit-context-selectors.mapping.l1.test.ts)

Prior audit context selectors map audit class, audit kind, expected producer identity, stable producer identity, subject path, changed-file partition, language partition, and concern partition to selector input consumed by run-set context filtering.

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

## Test.Property: review units

- [several-review-units-rejected](tests/audit-review-unit.property.l1.test.ts): For every audit run recording more than one `changeset`/`review-unit` unit, the terminal rollup is `rejected` whatever those units' coverage statuses and the run's finding count, so a changeset the run decomposes into several review units never seals as one publishable unit
- [review-unit-order](tests/audit-review-unit.property.l1.test.ts): For every recorded sequence of `changeset`/`review-unit` units, the projected coverage inventory preserves that order, so the recommended review-unit sequence is read from the projection

## Test.Compliance: finish

- [no-terminal-metadata](tests/audit-terminal-metadata.compliance.l1.test.ts): ALWAYS: audit finish rejects supplied terminal metadata because audit terminal status derives from coverage, finding, and required Probe-existence evidence only
- [file-root-recheck](tests/audit-file-root.compliance.l1.test.ts): ALWAYS: audit finish rechecks that a file-scoped run contains exactly one required root unit anchored to its normalized file selector before approving the terminal projection
- [probe-existence-close-gate](tests/audit-probe-close-gate.compliance.l1.test.ts): ALWAYS: on a close-audit run, audit finish derives covered Nodes from explicit scope units and judged paths (falling back to recorded change inventory only when neither names an output Node under `spx/`), exempts Spec-Malleable Nodes in `declared` state whose unlinked `Probe:` assertions belong to downstream Changes, and verifies that every declared Probe on each remaining covered Node carries a current, passing Probe result — requiring CI-signed `driveMode: spx` manifests or eight-digest `compositePin` claims when a trusted Probe public key is configured and accepting current, passing `driveMode: caller` sealed Probe runs when none is configured — rejecting the run before sealing on any missing, `not-run`, `failed`, stale, or (under a configured trusted key) `driveMode: caller`-only Probe, naming the missing or unverified Probe path and slug

## Audit: selectors

- selector-fields-preserved: ALWAYS: audit payload projection preserves prior-context selector fields rather than parsing rendered audit output or raw journal-event envelopes for run-set context

## Test.Scenario: real boundary

- [agrees-with-real-repository](tests/audit-run-projection.scenario.l2.test.ts):
  - Given one file-scoped and one changeset-scoped audit run with the same scope and finding evidence, once against the in-memory file tree and the recording git runner and once against a temporary git repository on the real file system
  - When `finish` projects each run
  - Then both project the same terminal status, scope projection and selector inputs
