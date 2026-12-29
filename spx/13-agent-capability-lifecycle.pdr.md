# Agent Capability Lifecycle

SPX treats product configuration as the canonical declaration of one exact Outcome Engineering methodology version the product targets, the exact methodology version it migrates from while a migration is open, explicitly enabled coding agents, capability sources, and exact Outcome Engineering package versions. The declaration follows the delivery relationship the methodology repository's `AUTHORITY.md` states for `outcomeeng/methodology`: a provider — the coding-agent plugin and toolchain — declares the one methodology version it provides and the range it supports, and a consumer declares one exact version in a committed configuration file the provider reads, plus the version it migrates from during a transition. An exact methodology version is one of the forms the selected methodology accepts — `MAJOR.MINOR`, such as `4.0`, or `MAJOR.MINOR.PATCH`, such as `4.0.0` — and either form selects the `MAJOR.MINOR` methodology line. A methodology version, a capability package version, and the SPX executable version are independent axes; no declaration of one names or resolves another, and no sentinel value stands in for a version. `spx update` changes only the SPX executable, `spx agent config status|apply|update` observes or reconciles capabilities without changing methodology identity, and only `spx methodology version migrate <target>` changes methodology identity through a target-methodology-owned migration. SPX isolates each migration, preserves interrupted work for resume, and accepts completion only when target-methodology verification bound to the migration result and the SPX execution envelope agree.

## Rationale

Separating executable updates, capability reconciliation, and methodology migration prevents routine maintenance from silently changing product truth. Exact declarations make agent environments reproducible while a target-methodology-owned migration keeps semantic rewriting with the methodology that defines the target state.

A declared migration source makes a mixed-version tree a governed state rather than an incomplete one. A product that has adopted a new methodology version still holds artifacts written against the previous one, and rewriting the whole tree in one change is neither reviewable nor safe. Declaring the source version lets SPX keep serving both, so a repair changes an artifact in the form it has, and conversion is work of its own. The migration closes when no artifact remains at the source version.

Which methodology version a provider serves is the provider's fact, declared in its plugin manifest — `plugin.json` — as `methodology.provides`, the one version it provides, and `methodology.supports`, the range it supports. SPX reads that declaration where one exists and never infers compatibility from version-string similarity across unrelated numbering schemes. The methodology defines what an exact selection is: its own version directory is a `MAJOR.MINOR` line, and it accepts the line form and the patched form alike, so a toolchain that admitted only one of them would gate what a declaration may state on a fact about the toolchain. A sentinel such as `installed` is rejected because it names no version: a declaration that cannot be compared with a provider's `provides` verifies nothing and lets a product run against whatever happens to be present.

SPX selects the grammar a read accepts from the product's methodology declaration, because the declared version is the consumer's fact and a migrating tree reads whole while artifacts at either version are valid. Configuration selects no kind: the declaration alone decides which kinds a read admits.

## Product properties

1. A coding agent participates in harness environment management only when product configuration explicitly enables it and availability detection finds it; detection never opts an agent in.
2. Capability status is read-only, apply reproduces committed versions, and update advances and persists only package versions whose declared `methodology.supports` range contains the product's declared methodology version.
3. A product declares one exact target methodology version and, while a migration is open, the exact version it migrates from; artifacts at either version are valid, an edit to an artifact at the migration source may keep that version's form, and SPX reads the product's spec tree in the grammar those declarations select: the 4.0 grammar for a version on the 4.0 line, the 3.x grammar for a version on the 3.0, 3.1, or 3.2 line, and both while a migration source on one of those three lines is declared.
4. Methodology migration is isolated and resumable, with target-methodology verification governing semantic correctness and SPX governing launch, journaling, state preservation, and completion-envelope correctness.

## Verification

- ALWAYS: a `methodology.version` on the 4.0 line selects the 4.0 grammar, a `methodology.version` on the 3.0, 3.1, or 3.2 line selects the 3.x grammar, and a `methodology.migratingFrom` on the 3.0, 3.1, or 3.2 line adds the 3.x grammar while it is declared
- ALWAYS: a `methodology.version` or `methodology.migratingFrom` on a line other than 3.0, 3.1, 3.2, and 4.0 fails the read naming the declared version and the lines SPX reads
- ALWAYS: a tree holding more than one root spec fails the read naming each, and a 4.0 root spec whose front matter does not declare `kind: product` fails the read naming that file
- ALWAYS: product configuration whose `specTree` section carries a `kinds` field, whether a list of kind names or a map of kind definitions, fails configuration resolution naming `specTree.kinds`
- NEVER: a read accepts a grammar the methodology declaration does not select

### Testing

- ALWAYS: `methodology.version` and `methodology.migratingFrom` each carry one exact methodology version; a value that is not an exact version, including any sentinel, fails configuration resolution naming the field ([property])
- ALWAYS: where a provider's `plugin.json` carries a `methodology` block, SPX requires the product's `methodology.version` and `methodology.provides` to select the same `MAJOR.MINOR` line, whichever accepted form each declares, and its `methodology.migratingFrom`, when declared, to fall within `methodology.supports`, and fails naming both declarations otherwise ([compliance])
- ALWAYS: where a provider's `plugin.json` carries no `methodology` block, SPX reports the match between the product's declaration and that provider as undeclared rather than as verified ([compliance])
- ALWAYS: every resolved product configuration for a product carrying a tracked `spx/` tree declares an exact `methodology.version`, an optional exact `methodology.migratingFrom`, exact Outcome Engineering package versions, enabled coding agents, and capability sources in an equivalent shape across `spx.config.yaml`, `spx.config.toml`, and `spx.config.json` ([conformance])
- ALWAYS: coding-agent participation maps to enabled and available together; every other enabled/available combination maps to not participating ([mapping])
- ALWAYS: `spx update` updates only a recognized package-manager-owned SPX executable, while linked, local, or ambiguous installations remain unchanged and report installation provenance and remediation ([mapping])
- ALWAYS: `spx agent config status` reports committed intent against installed and projected capability state without filesystem mutation or required network access ([compliance])
- ALWAYS: `spx agent config apply` deterministically reproduces the exact committed capability versions and native projections, and repeated application of the same resolved configuration produces the same state ([property])
- ALWAYS: `spx agent config update` selects only capability versions whose declared `methodology.supports` range contains the product's declared methodology version, persists the selected exact versions, applies their native projections, and leaves methodology identity unchanged ([compliance])
- ALWAYS: capability apply and update require the newest SPX release whose declared supported-methodology range contains the product's declared methodology version; interactive execution offers an installation-owner-supported SPX update before aborting, while noninteractive execution fails without updating SPX ([mapping])
- ALWAYS: a provider's `plugin.json` declares `methodology.provides` and `methodology.supports` alongside its own `version`, and a consumer selecting that provider for a methodology version reads those fields rather than comparing the two version strings ([conformance])
- NEVER: any consumer treats a methodology version, a capability package version, or the SPX executable version as equal to, ordered against, or resolvable from another of the three ([compliance])
- NEVER: SPX mutates user-scope coding-agent configuration; diagnostics classify detected Outcome Engineering user-scope entries as degraded hidden input and provide remediation ([compliance])
- ALWAYS: `spx methodology version show` reports the declared methodology version, the declared migration source when one is open, and managed instruction markers without mutation or required network access ([compliance])
- NEVER: routine SPX or capability updates change `methodology.version` or `methodology.migratingFrom`, rewrite product truth under `spx/`, or advance managed instruction markers to a different methodology ([compliance])
- ALWAYS: an interrupted methodology migration preserves its branch, working changes, append-only run journal, and resumable coding-agent session while remaining incomplete ([compliance])
- ALWAYS: while `methodology.migratingFrom` is declared, an artifact written against either the target version or the migration source resolves without failing on version shape alone ([compliance])
- ALWAYS: methodology migration completion conforms to a successful sealed target-methodology verification run whose target methodology, branch and head changeset, resolved configuration identity, and migration coding-agent session identity match the migration result, plus the target version in product configuration, matching managed instruction markers, an absent `methodology.migratingFrom`, and closure of that migration coding-agent session ([conformance])

### Audit

- ALWAYS: a coding agent that changes an artifact leaves each part it changes valid in the target methodology version or, while one is declared, in the migration source; only a change whose output is a conversion owes that conversion ([audit])
- ALWAYS: the target methodology owns semantic migration decisions while SPX owns isolation, launch, journaling, resumability, and completion-envelope validation ([audit])
- ALWAYS: SPX consumes coding-agent-native capability packages from declared sources rather than translating one coding agent's capability artifacts into another agent's native package format ([audit])
- NEVER: SPX guarantees reconciled behavior when a coding-agent platform violates product-over-user configuration precedence ([audit])
