# Known Issues: 48-skill-conformance-oracle.capability

## Oracle knowledge-root property defines its domain by the acceptance it asserts `spx/23-spec-tree.domain/48-skill-conformance-oracle.capability/skill-conformance-oracle.spec.md` `When the oracle reads the 4.0 naming-schema version, every path beneath a knowledge/ directory it admits maps to valid` `spx/23-spec-tree.domain/48-skill-conformance-oracle.capability/skill-conformance-oracle.spec.md:PROPERTY:2`

**Evidence:** the property restricts its domain to paths beneath a `knowledge/` directory the oracle "admits", then asserts that they map to valid, so the domain is defined by the oracle's own acceptance. It names no holder, while the mapping and the decision record admit a `knowledge/` directory both within a node directory and directly under `spx/` for the root product.

**Impact:** the assertion text reads as a tautology and leaves the root-product holder unstated, while its test draws the domain from the first path segment under each holder. A reader of the spec alone cannot tell which paths the property ranges over.

**Settlement condition:** the property states its domain as every path whose first segment is `knowledge` and whose later segments are non-empty names, within a node directory or directly under `spx/` for the root product.

## Decision record does not say which node directories admit a probe directory [`spx/23-spec-tree.domain/48-skill-conformance-oracle.capability/21-conformance-classification.adr.md`](spx/23-spec-tree.domain/48-skill-conformance-oracle.capability/21-conformance-classification.adr.md) `Conformance Classification` [`spx/23-spec-tree.domain/48-skill-conformance-oracle.capability/21-conformance-classification.adr.md`](spx/23-spec-tree.domain/48-skill-conformance-oracle.capability/21-conformance-classification.adr.md)

**Evidence:** the rule `verdict-inputs` of the decision record names the kind of the parent node directory among the classifier's inputs, and its rule `token-forms` states that a probe-directory path classifies valid without a condition on that kind. The probe-lane verdict depends on the kind: only an output or variant kind admits a probes lane. The Mapping `lane-directories` of the spec states that restriction.

**Impact:** a reader of the decision record alone takes a probe directory to be valid beneath every node directory.

**Settlement condition:** the decision record states that a probe directory classifies valid only beneath an output or variant node directory.
