---
malleability: spec
---

# Methodology Plugin

PROVIDES the Outcome Engineering foundation as spx's own shipped methodology trees — one coding-agent-native `spec-tree` plugin tree per methodology line spx ships and per coding agent the plugins repository builds, fetched from `outcomeeng/plugins` at a recorded revision and committed under `methodology/{MAJOR.MINOR}/{coding-agent}/spec-tree/` in the spx package, with, per line and coding agent, the spx-owned migration entry and its packaged instructions under `migration/{MAJOR.MINOR}/{coding-agent}/` and the instruction-template version of the line's managed markers, each recorded in `source.json`
SO THAT context ingestion, methodology migration, diagnose, and compact recovery
CAN serve the foundation for the methodology version a product declares from spx's package root, offline, without an installed plugin, a coding-agent plugin cache, or a consumer-side copy, and start a migration from the recorded entry and check managed markers against the recorded template version

## Assertions

### Audit: generator ownership

- methodology-plugin-generator: ALWAYS: `testing/generators/methodology/plugin.ts` is the generator this Node governs; it draws plugin contents with their instruction templates, coding-agent names drawn from the ids the agent registry declares, `supports` ranges that contain, exclude, or span a version, and methodology source records, and it takes any methodology version it needs from `testing/generators/methodology/tree.ts`

### Properties

- A shipped tree is addressed by methodology line — the `MAJOR.MINOR` of a declared methodology version — then coding agent, then plugin name, resolved from spx's package root; a consumer product commits no tree, and no consumer path participates in resolution ([test](tests/tree-address.property.l1.test.ts))
- The fetch is deterministic: the same revision and line produce byte-identical trees and `source.json` ([test](tests/fetch.property.l1.test.ts))

### Mappings

- The fetch maps its arguments to the revision and methodology line it reads: no argument maps to the default revision and no line, `--revision <name>` to that revision, `--line <MAJOR.MINOR>` to that line, both flags to both, a leading package-script terminator is dropped, and a patch-versioned line or a positional argument maps to a failure ([test](tests/fetch.mapping.l1.test.ts))

### Conformance

- Each `methodology/{MAJOR.MINOR}/{coding-agent}/spec-tree/` holds the `skills/understand/` directory of that coding agent's built plugin exactly as the plugins repository publishes it at the fetched revision, so every path the foundation-resource manifest names resolves unchanged ([test](tests/fetch.conformance.l1.test.ts), [test](tests/methodology-plugin.conformance.l2.test.ts))
- Each `methodology/{MAJOR.MINOR}/` carries one `source.json` naming the source repository, the resolved commit the bytes were fetched from, and, per coding agent, the plugin name and version read from that agent's `plugin.json` at that revision together with its `methodology.provides` and `methodology.supports` values when the manifest declares them ([test](tests/fetch.conformance.l1.test.ts), [test](tests/methodology-plugin.conformance.l2.test.ts))
- Each `methodology/{MAJOR.MINOR}/source.json` names, per coding agent, one migration entry that resolves to a file under `migration/{MAJOR.MINOR}/{coding-agent}/` in the spx package, together with the packaged migration instructions the entry names ([test](tests/methodology-plugin.conformance.l2.test.ts))
- Each `methodology/{MAJOR.MINOR}/source.json` records the instruction-template version read from the `template_version` of `skills/update-instruction-block/templates/instruction-block.md` in each coding agent's built plugin at the fetched revision, with that file's repository, path, and resolved commit, whatever the plugin distribution version and the methodology version are ([test](tests/fetch.conformance.l1.test.ts), [test](tests/methodology-plugin.conformance.l2.test.ts))

### Compliance

- ALWAYS: the fetch, `pnpm run methodology:fetch`, reads `outcomeeng/plugins` at a named revision — a branch, tag, or commit — resolves it to one commit, replaces the whole `methodology/{MAJOR.MINOR}/` directory it targets, and writes nothing else ([test](tests/fetch.compliance.l1.test.ts), [test](tests/methodology-plugin.conformance.l2.test.ts))
- ALWAYS: the fetch takes the methodology line from `methodology.provides` in the fetched `plugin.json` when that block exists, requires an explicit `--line <MAJOR.MINOR>` argument when it does not, and fails when the coding agents' manifests disagree on the line ([test](tests/fetch.compliance.l1.test.ts))
- NEVER: a diagnostic an spx command shows a person about the shipped methodology names a methodology version with the word "line" or with a patch component; it names the version as `methodology <MAJOR.MINOR>`, such as `methodology 4.0`, while a provider's `methodology.supports` range keeps its declared text and the diagnostics of the repository's methodology-fetch tooling that echo a rejected `--line` argument as given lie outside it ([test](tests/diagnostics.compliance.l1.test.ts))
- NEVER: a directory under `methodology/` carries a patch version in its name ([test](tests/fetch.compliance.l1.test.ts))
- ALWAYS: a repository dispatch from the plugins repository's push to its default branch, and a manual dispatch, run the fetch in spx's continuous integration and open a pull request carrying the refreshed tree through the normal gate ([audit])
- NEVER: the fetch, the reader, or any consumer reads a coding agent's plugin cache, installed plugin, marketplace clone, or user-scope directory to resolve, verify, or enumerate methodology resources ([audit])
- NEVER: a tree is derived from another coding agent's tree, per [`spx/13-agent-capability-lifecycle.pdr.md`](spx/13-agent-capability-lifecycle.pdr.md) ([audit])
- ALWAYS: packaging validation fails naming the methodology version and the coding agent when a coding agent's migration entry is absent, duplicated, or unresolvable ([test](tests/migration-entry.compliance.l1.test.ts))
- ALWAYS: the fetch fails naming the template source when a coding agent's built plugin carries no `template_version`, or the built plugins disagree on it ([test](tests/fetch.compliance.l1.test.ts))
