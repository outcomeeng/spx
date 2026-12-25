---
id: 01a0ebc4-fb65-724e-9164-6b20e81ae762
malleability: spec
---

# Domain Execution Descriptors

PROVIDES registered config descriptors for deterministic execution domains
SO THAT the `validation` and `testing` config sections, `spx validation` and `spx test` commands, and additional execution domains
CAN resolve domain-owned policy through `spx.config.{toml,json,yaml}`

## Assertions

### Test.Mapping: [testing-config-formats](tests/testing-descriptor.mapping.l1.test.ts)

Equivalent JSON, YAML, and TOML `testing` sections resolve to identical typed testing config.

| Case | Config file       | Resolved testing config       |
| ---- | ----------------- | ----------------------------- |
| json | `spx.config.json` | the typed testing config      |
| yaml | `spx.config.yaml` | the same typed testing config |
| toml | `spx.config.toml` | the same typed testing config |

### Test.Compliance: testing descriptor

- [testing-descriptor-registered](tests/testing-descriptor.compliance.l1.test.ts): ALWAYS: the testing execution descriptor is registered through the static config registry
- [own-section-only](tests/testing-descriptor.compliance.l1.test.ts): ALWAYS: descriptor validators receive only their own parsed section and cannot read another descriptor section
- [unknown-keys-ignored](tests/testing-descriptor.compliance.l1.test.ts): ALWAYS: domain execution descriptor validators ignore unknown keys in their own parsed section unless the descriptor declares a stricter field policy
- [shared-path-filter-imported](tests/testing-descriptor.compliance.l1.test.ts): ALWAYS: the testing execution descriptor imports the shared path-filter primitive instead of duplicating path-filter validation

### Audit: execution descriptors

- domain-descriptor-registered: ALWAYS: each execution domain registers a descriptor through the static config registry
- shared-primitives-imported: ALWAYS: execution descriptors import shared primitives for repeated structure instead of duplicating validators
- no-raw-config-parsing: NEVER: execution commands parse raw `spx.config.*` content outside the config module and descriptor modules

### Test.Scenario: real boundary

- [agrees-with-real-file-system](tests/domain-execution-descriptors.scenario.l2.test.ts):
  - Given one `testing` section in a `spx.config.toml`, once in the in-memory file tree and once in a temporary directory on the real file system
  - When config resolves for each
  - Then both yield the same typed testing config
