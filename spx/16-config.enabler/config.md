---
id: 01a0ebc4-fb64-7625-b869-a2e669820736
malleability: spec
---

# Config

PROVIDES typed, registry-composed configuration for the whole spx harness — session paths, `validation` rules, `testing` scope, language markers, shared config primitives, and any other registered concern
SO THAT every spx command and module with configurable behavior
CAN read its configuration through a uniform, type-checked API without inline config parsing or hardcoded vocabulary

## Assertions

- A repository declares its Product and Change Store in its selected `spx.config.toml`, `spx.config.yaml`, or `spx.config.json`. The formats express the same binding and follow SPX's configuration-file selection rules.
- SPX resolves the Product and canonical Change Store identity for the effective checkout and reports the configuration source. A skill obtains that binding through SPX and keeps no independent binding in an overlay.
- `spx config show --json` exposes the resolved Product and Change Store binding for consumers. Missing, malformed, or conflicting binding produces an explicit diagnostic for an operation that needs it; resolution never guesses a store from a directory name or mail identity.
- The orchestration and Change coordination contract uses this resolved binding. `spx/local/changes.md` supplies no binding or fallback; consumer specifications move their store and Product reads to SPX before that overlay is retired.

### Scenarios

- Given no config file exists in the product directory, when the config loads, then every registered descriptor resolves to its declared defaults ([test](tests/defaults-only.scenario.l1.test.ts))
- Given a config file exists with a subset of sections, when the config loads, then sections present in the file are composed by their descriptor and unmentioned sections resolve entirely to defaults ([test](tests/partial-yaml.scenario.l1.test.ts))
- Given both `spx.config.json` and `spx.config.yaml` are present in the product directory, when the config loads, then it returns an error naming both files and no config is returned ([test](tests/config-ambiguity.scenario.l1.test.ts))
- Given a descriptor's validator rejects its section in the config file, when the config loads, then the load returns an error naming the descriptor and the offending fields and the returned config is not partially usable ([test](tests/validation-failure.scenario.l1.test.ts))
- Given a new descriptor is added to the registry, when the config loads, then its section becomes available alongside existing descriptors without any change to other descriptor modules or consumer code ([test](tests/registry-extension.scenario.l1.test.ts))

### Properties

- Resolution is deterministic: the same `productDir` config file produces the same typed `Config` across repeated loads ([test](tests/determinism.property.l1.test.ts))
- Load is side-effect-free: resolving the config leaves the filesystem and process environment unchanged ([test](tests/invariants.property.l1.test.ts))

### Mappings

- `spx.config.json`, `spx.config.yaml`, and `spx.config.toml` each produce an equivalent typed `Config` when they contain the same key-value structure ([test](tests/config-format.mapping.l1.test.ts))
- Defaults are type-complete: every registered descriptor's declared defaults satisfy the descriptor's declared shape ([test](tests/defaults.mapping.l1.test.ts))
- Every declared config format maps to config-owned read, parse, and serialize behavior through the config API ([test](tests/format-api.mapping.l1.test.ts))

### Compliance

- ALWAYS: resolution reads exactly one recognized config file from the supplied `productDir`; parent directories, nested directories, and unrecognized same-directory files are not resolution inputs ([test](tests/resolution-scope.compliance.l1.test.ts))
- ALWAYS: config file format probing, raw parsing, and serialization are owned by `src/config/`; downstream modules consume config-file and section APIs instead of importing format parsers, per [`spx/16-config.enabler/21-config-file-formats.adr.md`](21-config-file-formats.adr.md) ([audit])
- ALWAYS: each descriptor's validator receives only its own section from the config file — validators cannot read other descriptors' values or the raw file content ([test](tests/validation-isolation.compliance.l1.test.ts))
- ALWAYS: the `validation` and `testing` config sections are registered as separate domain descriptors; repeated structural shapes such as path include/exclude filters are imported from shared config primitives and exposed under each domain's own section, not parsed by commands, per [`spx/16-config.enabler/21-descriptor-registration.adr.md`](21-descriptor-registration.adr.md) ([audit])
- ALWAYS: config-module evidence for composition, defaults application, validation, and rejection exercises generated test-scoped descriptors, so no production descriptor's field rules decide those results; production-descriptor evidence is confined to the type-completeness mapping over the complete production registry, per [`spx/22-test-environment.enabler/21-callback-scoped-environment.adr.md`](spx/22-test-environment.enabler/21-callback-scoped-environment.adr.md) ([audit])
- NEVER: return a partial or untyped config when any descriptor's validator rejects its section — the load either returns a fully-typed `Config` or an error ([test](tests/typed-or-error.compliance.l1.test.ts))

### Test.Scenario: real boundary

- [agrees-with-real-file-system](tests/config.scenario.l2.test.ts):
  - Given one product config file that overrides a subset of sections, once in the in-memory file tree and once in a temporary directory on the real file system
  - When the config loads from each
  - Then both yield the same typed `Config`

### Audit: test fixtures

- generated-fixtures: ALWAYS: tests for the config module and descriptors generate their directory trees and config content, never hand-write them — a level-1 test writes them to the in-memory file tree, and a level-2 test writes them under a temp root, per [`spx/16-config.enabler/21-descriptor-registration.adr.md`](21-descriptor-registration.adr.md)
- no-module-substitution: NEVER: `vi.mock()`, `jest.mock()`, `memfs`, or any mechanism that replaces a filesystem module — a level-1 test passes the in-memory file tree to config resolution, and a level-2 test passes a real directory under a temp root as `productDir`, per [`spx/16-config.enabler/21-descriptor-registration.adr.md`](21-descriptor-registration.adr.md)
