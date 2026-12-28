# Agent Capabilities

GOVERNS which agent harnesses take part in a product's harness environment, how spx observes, reproduces and updates the capability packages they use, and how spx runs a methodology migration
SO THAT the person who runs agent harnesses on a machine and every product that declares capabilities
CAN RELY ON an agent harness taking part only when product configuration enables it and availability detection finds it, detection never opting one in; on capability status reading only, apply reproducing committed versions, and update advancing and persisting only package versions whose declared `methodology.supports` range contains the product's declared methodology version; on `spx update` changing only the spx executable, `spx agent config status|apply|update` observing or reconciling capabilities without changing methodology identity, and only `spx methodology version migrate <target>` changing it through a migration the target methodology owns; and on each migration running isolated and resumable, complete only when target-methodology verification bound to the migration result and the spx execution envelope agree

## Verification

### Test.Mapping: participation

An agent harness takes part in harness environment management by product configuration and availability detection together.

| Case           | Enabled in product configuration | Found by availability detection | Takes part |
| -------------- | -------------------------------- | ------------------------------- | ---------- |
| both           | yes                              | yes                             | yes        |
| enabled-only   | yes                              | no                              | no         |
| available-only | no                               | yes                             | no         |
| neither        | no                               | no                              | no         |

### Test.Mapping: executable-update

`spx update` acts by the provenance of the installed spx executable.

| Case      | Installation                                      | Result                                                  |
| --------- | ------------------------------------------------- | ------------------------------------------------------- |
| managed   | a recognized package-manager-owned spx executable | updated                                                 |
| linked    | a linked installation                             | unchanged, reporting installation provenance and remedy |
| local     | a local installation                              | unchanged, reporting installation provenance and remedy |
| ambiguous | an installation whose owner cannot be determined  | unchanged, reporting installation provenance and remedy |

### Test.Mapping: release-gate

Capability apply and update require the newest spx release whose declared supported-methodology range contains the product's declared methodology version.

| Case                  | Installed release      | Execution      | Result                                                            |
| --------------------- | ---------------------- | -------------- | ----------------------------------------------------------------- |
| suitable-installed    | newest suitable        | any            | proceeds                                                          |
| behind-interactive    | behind newest suitable | interactive    | offers an installation-owner-supported spx update before aborting |
| behind-noninteractive | behind newest suitable | noninteractive | fails without updating spx                                        |

### Test.Compliance: capabilities

- status-read-only: ALWAYS: `spx agent config status` reports committed intent against installed and projected capability state without filesystem mutation or required network access.
- update-within-supports: ALWAYS: `spx agent config update` selects only capability versions whose declared `methodology.supports` range contains the product's declared methodology version, persists the selected exact versions, applies their native projections, and leaves methodology identity unchanged.
- user-scope-degraded-diagnostic: ALWAYS: diagnostics classify detected Outcome Engineering entries in user-scope agent harness configuration as degraded hidden input and provide remediation.
- identity-unchanged: NEVER: routine spx or capability updates change `methodology.version` or `methodology.migratingFrom`, rewrite product truth under `spx/`, or advance managed instruction markers to a different methodology.
- interrupted-migration-kept: ALWAYS: an interrupted methodology migration preserves its branch, working changes, append-only run journal and resumable agent session while remaining incomplete.

### Test.Property: apply

- apply-reproduces: ALWAYS: `spx agent config apply` deterministically reproduces the exact committed capability versions and native projections, and repeated application of the same resolved configuration produces the same state.

### Test.Conformance: capabilities

- capability-declaration-shape: ALWAYS: every resolved product configuration for a product carrying a tracked `spx/` tree declares exact Outcome Engineering package versions, enabled agent harnesses and capability sources in an equivalent shape across `spx.config.yaml`, `spx.config.toml` and `spx.config.json`.
- migration-completion: ALWAYS: methodology migration completion conforms to a successful sealed target-methodology verification run whose target methodology, branch and head changeset, resolved configuration identity and migration agent session identity match the migration result, plus the target version in product configuration, matching managed instruction markers, an absent `methodology.migratingFrom`, and closure of that migration agent session.

### Audit: capabilities

- migration-ownership: ALWAYS: the target methodology owns semantic migration decisions while spx owns isolation, launch, journaling, resumability and completion-envelope validation.
- native-packages: ALWAYS: spx consumes agent-harness-native capability packages from declared sources rather than translating one agent harness's capability artifacts into another's native package format.
- precedence-violation: NEVER: spx guarantees reconciled behavior when an agent harness violates product-over-user configuration precedence.
