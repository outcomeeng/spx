---
id: 01a22983-cc5c-753d-8b30-cc6d139d0bbc
---

# Audit Evidence Model

PROVIDES audit evidence validation over nestable audit units, stable producer identity, producer provenance, coverage statuses, and unit-scoped findings
SO THAT audit run drivers, leaf skill producers, merge workflows, and renderers
CAN record complete audit coverage and findings under `--verification-type audit`

## Assertions

### Test.Conformance: audit payloads

- [audit-unit-schema](tests/audit-scope.conformance.l1.test.ts): Audit scope payloads conform to the audit unit schema: unit identity, optional parent unit identity, audit class `instructions`, `spec`, `implementation`, `coordination`, or `changeset`, compatible audit kind `skill`, `subagent`, `prompt`, `guide-template`, `spec`, `adr`, `pdr`, `code`, `tests`, `architecture`, `eval-evidence`, `change`, `coherence`, `review-unit`, or `coverage-gap`, subject, coverage requirement `required` or `optional`, coverage status `audited`, `not-applicable`, `unsupported`, `missing-skill`, `skipped`, or `incomplete`, prior-context partitions, expected producer identity, recorded-by run-driver identity, and optional producer provenance when a leaf skill producer executed; `coordination` accepts `change` or `coverage-gap`, `change` is incompatible with every other class, and coverage-gap units use uncovered coverage statuses rather than `audited` or `not-applicable`
- [file-scoped-root](tests/audit-file-root.conformance.l1.test.ts): In a file-scoped audit run, the first audit scope payload conforms only when it records a required root unit with no parent and a subject path equal to the run's normalized file selector; each later child payload conforms only when its parent unit is already recorded, while the child subject may identify a related file
- [changeset-root](tests/audit-changeset-root.conformance.l1.test.ts): A first audit scope payload carrying audit class `changeset` conforms only when the run is changeset-scoped and the payload records a required root unit with no parent, audit kind `coherence` or `coverage-gap`, and a subject equal to the run's changeset scope identity; a later `changeset`/`review-unit` payload conforms only when it names a recorded `coherence` root as its parent, so a coverage-gap root carries no review units
- [audit-finding-schema](tests/audit-finding.conformance.l1.test.ts): Audit finding payloads conform to the audit finding schema: unit identity already recorded as audit scope evidence in the run, stable producer identity, producer provenance, rule, severity `blocking`, `debt`, or `filed`, location, message, and observed-versus-expected evidence; a `filed` finding additionally carries the carrier reference — either the open Change that covers the defect, in the canonical `owner/repo#number` form, or the list put to the Operator, as an `https://` URL, and never both — and base-ref evidence, a location observable at the scope's base ref

### Test.Mapping: [changeset-class-kinds](tests/audit-changeset-class.mapping.l1.test.ts)

Every registered audit kind maps to accepted or rejected under audit class `changeset`: `coherence`, `review-unit`, and the class-independent `coverage-gap` are accepted and every other registered kind is rejected.

| Case         | Audit kind under class `changeset` | Result   |
| ------------ | ---------------------------------- | -------- |
| coherence    | `coherence`                        | accepted |
| review-unit  | `review-unit`                      | accepted |
| coverage-gap | `coverage-gap`                     | accepted |
| other-kind   | every other registered audit kind  | rejected |

### Test.Compliance: validation

- [invalid-payload-rejected](tests/audit-evidence-validation.compliance.l1.test.ts): ALWAYS: invalid audit scope and finding payloads are rejected before journal events append
- [rejection-names-field](tests/audit-evidence-validation.compliance.l1.test.ts): ALWAYS: an audit scope or finding payload rejection reason names the failing payload field path or the unmet structural requirement
- [filed-references](tests/audit-evidence-validation.compliance.l1.test.ts): ALWAYS: a `filed` audit finding without its carrier reference, with a carrier reference in neither form or in both, or without base-ref evidence, is rejected before any journal event appends, naming the failing field path
- [append-order](tests/audit-order.compliance.l1.test.ts): ALWAYS: audit scope validation preserves root-first and parent-before-child append order across the recorded scope evidence prefix

### Audit: validation

- shared-validator-registry: ALWAYS: audit scope and finding payloads validate through the shared verification-type evidence-validator registry before journal events append
- stable-producer-identity: ALWAYS: stable producer identity excludes plugin and tool versions so run-set and finding identity stay stable across producer releases; producer provenance records those versions for inspection and rendering

### Test.Scenario: real boundary

- [agrees-with-real-repository](tests/audit-evidence-model.scenario.l2.test.ts):
  - Given one file-scoped and one changeset-scoped audit run, each with valid and invalid scope and finding payloads, once against the in-memory file tree and the recording git runner and once against a temporary git repository on the real file system
  - When each run validates its payloads
  - Then both accept the same payloads and refuse the same payloads with the same reasons
