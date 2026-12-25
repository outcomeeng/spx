---
id: 01a0ebc4-fb65-724e-9164-6b1f778bf05d
malleability: spec
---

# Shared Config Primitives

PROVIDES reusable config value primitives for descriptor-owned sections
SO THAT `validation`, `testing`, and additional execution domains
CAN share structural validation without sharing domain policy

## Assertions

### Test.Scenario: path filter config

- [path-filter-config](tests/path-filter-config.scenario.l1.test.ts):
  - Given the `validation` section declares a path filter in a product config file
  - When config resolves through the production registry
  - Then that section exposes the structurally validated filter under its own section

### Test.Property: path filters

- [path-filter-validation](tests/path-filter.property.l1.test.ts): Path filter validation preserves generated include/exclude string arrays and omitted fields for every valid generated filter
- [path-filter-application](tests/path-filter-apply.property.l1.test.ts): Path filter application keeps exactly the paths admitted by the include set and not matched by the exclude set, matching a prefix by path-segment boundary

### Test.Compliance: path filters

- [filter-declared-once](tests/path-filter.compliance.l1.test.ts): ALWAYS: path include/exclude filters are declared once and imported by every descriptor that exposes path-scope configuration
- [filter-rejects-malformed](tests/path-filter.compliance.l1.test.ts): ALWAYS: path filter validation rejects non-object filters and non-string include/exclude fields with descriptor path-qualified errors
- [filter-ignores-unknown-keys](tests/path-filter.compliance.l1.test.ts): ALWAYS: path filter validation ignores unknown keys so future descriptors can add policy-owned fields without changing the shared primitive output

### Audit: primitive scope

- structure-only: ALWAYS: shared primitives validate reusable structure only; importing descriptors own defaults, section placement, and product meaning
- no-domain-defaults: NEVER: put `validation`, `testing`, or other domain policy defaults inside a shared primitive

### Test.Scenario: real boundary

- [agrees-with-real-file-system](tests/shared-config-primitives.scenario.l2.test.ts):
  - Given a product config file whose `validation` section declares a path filter, once in the in-memory file tree and once in a temporary directory on the real file system
  - When config resolves through the production registry for each
  - Then both expose the same structurally validated filter under the `validation` section
