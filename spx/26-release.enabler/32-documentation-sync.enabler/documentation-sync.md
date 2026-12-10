---
malleability: spec
---

# Documentation Sync

PROVIDES agent-driven updates to the product's documentation for a release
SO THAT published documentation
CAN reflect the released version's behavior and product release-version references

## Assertions

### Scenarios

- Given computed release data, when `spx release docs sync` runs, then references to the previous product release version in the configured documentation set are updated to the released version ([test](tests/documentation-sync.scenario.l1.test.ts))
- Given a configured document with no previous product release-version reference, when `spx release docs sync` runs, then the agent instruction names the exact released version and the document gains that released-version reference ([test](tests/documentation-sync.scenario.l1.test.ts))

### Mappings

- The documentation set a release update covers maps from configuration: the configured paths when set, the product README by default ([test](tests/documentation-sync.mapping.l1.test.ts))
- The faithfulness audit verdict maps by its first whitespace-delimited token: `APPROVED` approves the update whatever explanatory text follows, `REJECTED` rejects it, and any other verdict is invalid and rejects the update ([test](tests/documentation-sync.mapping.l1.test.ts))

### Properties

- Every changed implementation path contributes context for each distinct candidate owner and governing lowest common ancestor resolved across the release-range endpoint trees; shared or multiply claimed paths retain every candidate, deleted paths resolve from the earlier endpoint, and a path unresolved at both endpoints fails before the producer or auditor runs ([test](tests/documentation-sync.property.l1.test.ts))
- For every release input and selected product context, documentation sync preserves identical shared product-truth standards and source inputs for producer and auditor; their role-specific inputs carry the resolved documentation set and original-to-updated transformations respectively ([test](tests/documentation-sync.property.l1.test.ts))
- Configuration resolution preserves every generated non-empty documentation path set in declared order and rejects every generated duplicate-bearing set, including paths that alias across platform separators ([test](tests/documentation-sync.property.l1.test.ts))
- Structural version validation preserves every generated semantic version other than the exact standalone previous product release-version token identified by the release data, including exact release values embedded in larger non-whitespace tokens and first releases whose release data identifies no previous version ([test](tests/documentation-sync.property.l1.test.ts))
- Agent file-tool authorization permits every generated staged read, write, or edit target and rejects every generated absolute or parent-relative target outside the isolated staging workspace ([test](tests/documentation-sync.property.l1.test.ts))

### Compliance

- NEVER: accept product staging or staged read-back content unless canonical containment, regular non-symlink file identity, and the bytes read all belong to the same validated file throughout the operation; a binding violation leaves product documentation unpromoted ([test](tests/documentation-sync.compliance.l1.test.ts))
- NEVER: overwrite a configured document whose path identity or product content changes after staging or before atomic replacement; drift in any configured document leaves the complete staged set unpromoted ([test](tests/documentation-sync.compliance.l1.test.ts))
- NEVER: overwrite during rollback when a configured document changed after its promotion; rollback restores only the promoted file identity and content ([test](tests/documentation-sync.compliance.l1.test.ts))
- ALWAYS: documentation updates stay faithful to the released behavior and introduce no claim absent from the release's changes ([audit])

### Test.Scenario: real boundary

- [agrees-with-real-file-system](tests/documentation-sync.scenario.l2.test.ts):
  - Given two configured documents that name the previous release version, once in memory and once in a temporary product directory
  - When `spx release docs sync` runs over each with one controlled agent
  - Then both hold the same updated documents
- [real-symlink-unpromoted](tests/documentation-sync.scenario.l2.test.ts):
  - Given a temporary product directory in which a configured document is a symbolic link to a file outside that directory
  - When `spx release docs sync` runs
  - Then it fails, and neither the linked file nor any configured document changes
