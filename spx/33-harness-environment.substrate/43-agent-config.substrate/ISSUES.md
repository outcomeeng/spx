# Issues: Agent Config

## Tracked Follow-Ups

- `src/domains/agent-environment/runtime-config.ts`: managed agent config state intentionally writes the absolute `productDir` into generated Codex and Claude Code config files. `.claude/settings.local.json` is ignored by `.claude/*` in `.gitignore`, whereas `.codex/config.toml` is explicitly un-ignored by `!.codex/config.toml` and tracked in Git (see the `local-state-not-tracked` issue below). Hermetic outputs must stay under their owning ignored local-state roots (`.spx/branch/{branch-slug}/audit/`, `.spx/branch/{branch-slug}/review/`, or another state-store scope explicitly added by the owning packet) before any user-visible command invokes reconciliation.
- `src/domains/agent-environment/runtime-config.ts`: hermetic `stateDir` is caller-owned and not validated inside agent config reconciliation. The audit and review execution paths that once had to validate containment of the resolved agent state directory collapsed into the journal channel (`spx/60-surfaces.enabler/21-cli-surface.enabler/21-journal.enabler/`) and were removed; if a future user-visible command derives a hermetic `stateDir` before invoking `HERMETIC_EXECUTION`, it must validate that the directory is contained by an ignored local-state boundary.
- `src/domains/agent-environment/runtime-config.ts`: Claude Code JSON reconciliation does not define key position as a product invariant. When a file lacks the managed `spx` key, reconciliation appends the key after existing user-authored keys; when the key already exists, repeated reconciliation preserves its existing insertion position and byte-stable idempotency. Revisit only if future instruction or review output requires `spx` to appear first in generated JSON.
- `src/domains/agent-environment/runtime-config.ts`: hermetic agent paths intentionally include both the agent namespace directory and the agent's own relative config path, for example `harness-environment/runtime-config/codex/.codex/config.toml`. Revisit only if a future agent owns a relative path that makes the duplication user-visible or ambiguous.

## Codex writes cache bookkeeping into the tracked project config

**Evidence:** `.codex/config.toml` is tracked and enables four `@outcomeeng`
plugins. On 2026-07-25T04:11:21Z a Codex session resolving that config
appended a `[marketplaces.outcomeeng]` table carrying `source_type`,
`source`, and `last_updated = "2026-07-25T04:11:21Z"`, the timestamp of the
clone it made under `.codex/.tmp/marketplaces/`. The stanza is the agent's
record of a fetch, in a file the harness owns. No reconciliation asserts what
the harness-managed section of that file may and may not contain.

**Impact:** a tracked file goes dirty on every marketplace refresh, and a
tool-written stanza is indistinguishable from an operator declaration.

**Settlement condition:** the spec states which tables of the Codex project
config are harness-managed and that a marketplace's `last_updated` is never
committed; reconciliation preserves an agent-written marketplace `source`
only when the product configuration declares that marketplace.

## Invoking-agent Codex reconciliation writes `productDir` into tracked `.codex/config.toml`

**Evidence:** Sealed Assertion Audit `2026-12-14_02-36-57-680-89346ed044f4` rejected `local-state-not-tracked` (`agent-config.spec.md:37`) against the pre-existing implementation: `src/domains/agent-environment/runtime-config.ts:34` sets `CODEX_RUNTIME_CONFIG_RELATIVE_PATH = ".codex/config.toml"` and writes the absolute `productDir` into that file for default `INVOKING_AGENT` targets, while `.gitignore:7-8` un-ignores `.codex/config.toml` (`!.codex/config.toml`) and Git tracks `.codex/config.toml`.

**Impact:** `43-agent-config.substrate` truthfully projects `state: "failing"` on `audit.local-state-not-tracked` until invoking-agent local state is decoupled from tracked product files.

**Settlement condition:** A dedicated implementation Change moves invoking-agent Codex local state that embeds `productDir` to an ignored local-state path (or stops embedding `productDir` in tracked `.codex/config.toml`), updates the corresponding tests, and re-seals `audit.local-state-not-tracked` `approved`.

## The project settings of Pi and Codex still name the retired marketplace

**Evidence:** `.claude/settings.json` names neither the retired marketplace `outcomeeng/plugins` nor a
plugin from it. Two other tracked settings files still do:

- `.pi/claude-plugins.json` declares the marketplace and lists `product-graph`, `change-graph` and
  `skill` from it.
- `.codex/config.toml` enables `prose`, `instructions`, `typescript` and `product-tree`, each
  `@outcomeeng`, the name of that marketplace. Its first comment says that it mirrors
  `.claude/settings.json`, which names none of the four.

Nobody has checked how Pi would get `product-graph`, `change-graph` and `skill` once its entries are
removed, and how Codex gets them now.

**Impact:** the three files declare different plugins. Whether a session of Pi or Codex registers the
retired marketplace again is not tested.

**Settlement condition:** it is known for Pi and for Codex where the three plugins come from, and neither
file names the retired marketplace or a plugin from it.
