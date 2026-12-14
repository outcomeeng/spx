---
id: 01a27249-d43b-7878-a322-9073c29abc2e
---

# Agent Instructions

SUPPLIES deterministic instruction-file reconciliation for participating coding agents
SO THAT products using spx
CAN keep `AGENTS.md` and coding-agent-native instruction files aligned with configured product guidance and exact methodology identity

## Test.Compliance: reconciliation

- [idempotent-managed-sections](tests/instruction-reconciliation.compliance.l1.test.ts): ALWAYS: repeated reconciliation over the same inputs produces byte-identical managed sections.
- [exact-methodology-markers](tests/methodology-markers.compliance.l1.test.ts): ALWAYS: managed Spec Tree instruction markers match the exact methodology version declared by product configuration.
- [no-unintended-marker-advance](tests/methodology-markers.compliance.l1.test.ts): NEVER: routine instruction or capability reconciliation advances managed instruction markers to a different methodology version.
- [enabled-and-available-only](tests/agent-participation.compliance.l1.test.ts): NEVER: reconcile instruction outputs for a coding agent that is not both explicitly enabled and detected as available.

## Audit: instruction boundaries

- durable-rules-preserved: ALWAYS: instruction reconciliation preserves product-authored durable rules while applying configured generated sections deterministically.
- unmanaged-content-protected: NEVER: overwrite unmanaged human-authored content without an explicit managed-section boundary.
- no-agent-named: NEVER: this spec names a concrete coding agent.
