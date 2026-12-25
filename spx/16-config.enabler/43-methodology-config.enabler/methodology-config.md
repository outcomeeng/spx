---
id: 01a0ebc4-fb66-7372-9288-a12541023141
malleability: spec
---

# Methodology Config

PROVIDES the top-level `methodology` config descriptor carrying the methodology repository, the exact methodology version the product targets, and the exact version it migrates from
SO THAT config consumers, diagnose checks, and spec-context ingestion
CAN read methodology selection through the static config registry without depending on harness-environment configuration

## Assertions

### Audit: generator ownership

- methodology-version-generator: ALWAYS: `testing/generators/methodology/tree.ts` is the generator this Node governs; it draws methodology versions in both accepted forms, methodology lines, malformed version text, and migrating version pairs, and it draws no plugin content, `supports` range, or methodology source record

### Test.Scenario: methodology selection

- [all-three-fields](tests/methodology-config.scenario.l1.test.ts):
  - Given a product config declares top-level `methodology.source`, `methodology.version`, and `methodology.migratingFrom`
  - When config resolves
  - Then the resolved methodology section carries all three values
- [no-migration-source](tests/methodology-config.scenario.l1.test.ts):
  - Given a product config declares `methodology.version` without `methodology.migratingFrom`
  - When config resolves
  - Then the resolved methodology section carries no migration source and the product runs one methodology version

### Test.Mapping: [config-formats](tests/methodology-config.mapping.l1.test.ts)

`spx.config.json`, `spx.config.yaml`, and `spx.config.toml` produce equivalent resolved methodology config when they declare the same top-level methodology shape.

| Case | Config file       | Resolved methodology config          |
| ---- | ----------------- | ------------------------------------ |
| json | `spx.config.json` | the resolved methodology config      |
| yaml | `spx.config.yaml` | the same resolved methodology config |
| toml | `spx.config.toml` | the same resolved methodology config |

### Test.Mapping: [version-forms](tests/methodology-config.mapping.l1.test.ts)

For each accepted form of `methodology.version` — `MAJOR.MINOR` and `MAJOR.MINOR.PATCH` — the resolved methodology line is the same `MAJOR.MINOR`.

| Case              | `methodology.version` | Methodology line |
| ----------------- | --------------------- | ---------------- |
| major-minor       | `4.0`                 | `4.0`            |
| major-minor-patch | `4.0.0`               | `4.0`            |

### Test.Compliance: methodology fields

- [source-default](tests/methodology-config.compliance.l1.test.ts): ALWAYS: `methodology.source` defaults to `outcomeeng/methodology`; `methodology.version` and `methodology.migratingFrom` have no default and no sentinel, and a consumer that addresses a methodology tree fails naming the field when `methodology.version` is absent
- [malformed-fields-rejected](tests/methodology-config.compliance.l1.test.ts): ALWAYS: the methodology descriptor rejects malformed source, version, and migration-source fields before any consumer resolves methodology context, and the rejection of a version field names both accepted forms, `MAJOR.MINOR` and `MAJOR.MINOR.PATCH`
- [source-repository-identifier](tests/methodology-config.compliance.l1.test.ts): ALWAYS: `methodology.source` names the repository the methodology is published from as an `owner/repository` identifier, distinct from the marketplace and plugin coordinates that address capability packages
- [exact-version-forms](tests/methodology-config.compliance.l1.test.ts): ALWAYS: `methodology.version` and `methodology.migratingFrom` each name one exact methodology version in a form the selected methodology accepts, `MAJOR.MINOR` or `MAJOR.MINOR.PATCH`; both forms select the `MAJOR.MINOR` line
- [harness-methodology-rejected](tests/methodology-config.compliance.l1.test.ts): ALWAYS: `harnessEnvironment.methodology` is rejected as an unknown `harnessEnvironment` field rather than treated as methodology intent
- [harness-no-methodology-defaults](tests/methodology-config.compliance.l1.test.ts): NEVER: the `harnessEnvironment` descriptor declares defaults for or resolves methodology source or version; those fields belong to top-level `methodology` config
- [no-location-field](tests/methodology-config.compliance.l1.test.ts): NEVER: the methodology descriptor carries a location field naming where methodology resources are installed; spx's shipped tree is addressed by the declared version's `MAJOR.MINOR` line and the coding agent in scope, per `spx/25-outcomeeng.enabler/31-methodology-plugin.enabler`

### Audit: version use

- no-derived-install-coordinates: NEVER: a consumer derives a plugin version, package version, or filesystem install location from `methodology.version` or `methodology.migratingFrom`

### Test.Scenario: real boundary

- [agrees-with-real-file-system](tests/methodology-config.scenario.l2.test.ts):
  - Given a product config that declares top-level `methodology.source`, `methodology.version`, and `methodology.migratingFrom`, once in the in-memory file tree and once in a temporary directory on the real file system
  - When config resolves for each
  - Then both resolved methodology sections carry the same three values
