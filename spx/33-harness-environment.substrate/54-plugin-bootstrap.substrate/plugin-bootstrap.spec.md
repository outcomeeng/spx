---
id: 01a27249-d441-7a45-99bc-3b7b94cfb080
---

# Plugin Bootstrap

SUPPLIES deterministic status, exact apply, and methodology-compatible update of configured coding-agent capability sources, native packages, plugins, and skills, installed into the agent home spx sets for each coding agent
SO THAT participating coding agents launched or prepared by spx
CAN depend on exact product-scoped capabilities without manual installation steps or cross-agent artifact translation

## Test.Compliance: capability reconciliation

- deterministic-offline-status: ALWAYS: `spx agent config status` reports installed, missing, stale, incompatible, and failed capability entries deterministically without writes or required network access.
- exact-committed-apply: ALWAYS: `spx agent config apply` resolves network inputs and reproduces the exact committed capability versions for each explicitly enabled and available coding agent.
- methodology-compatible-update: ALWAYS: `spx agent config update` selects only package versions whose declared `methodology.supports` range contains the declared methodology version, persists exact pins through the config owner, and applies those versions.
- user-scope-and-participation-boundary: NEVER: capability reconciliation mutates user-scope coding-agent configuration or targets a disabled or unavailable coding agent.

## Audit: capability boundaries

- typed-capability-distinction: ALWAYS: capability reconciliation distinguishes configured sources, native packages, plugins, and skills by type, exact version, and target coding agent.
- no-silent-offline-network-install: NEVER: silently install network-fetched capabilities during offline core operations.
- no-cross-agent-translation: NEVER: translate one coding agent's capability artifacts into another coding agent's native package format.
- no-agent-named: NEVER: this spec names a concrete coding agent.
