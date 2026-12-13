# Plan: Diagnose

## Harness vocabulary alignment

Before applying this plan, read [`spx/33-harness-environment.substrate/15-agent-harness.pdr.md`](spx/33-harness-environment.substrate/15-agent-harness.pdr.md), which names the three scopes that hold agent harness state and the owner of each. Treat nearby `agent`, `runtime`, `session`, `Claude`, or `Codex` wording as lower-layer/local vocabulary until reconciled; every touched spec, command text, source name, test, and pickup prompt names the scope it reads or writes.

Align this node's specs, diagnostic provider names, manifest vocabulary, command text, and report text with [`spx/33-harness-environment.substrate/15-agent-harness.pdr.md`](spx/33-harness-environment.substrate/15-agent-harness.pdr.md): each check of plugin installation or marketplace configuration names the scope it inspects, the user scope, the agent home, or the repository.
