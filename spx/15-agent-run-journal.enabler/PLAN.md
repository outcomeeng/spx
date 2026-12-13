# Plan: Agent run journal

> **Reconcile against `spx/PLAN.md` first.** The corrected model renames "materialization" → `backend`, separates `persistence` (records / journals / snapshots) from `backend` and `delivery`, makes verification the five types that *consume* the journal (never contain it), names `spx verification run` the SPX projection/validation home, requires additive migration (never a wholesale move), defers `.surface`, and builds the changes domain first. Where this note predates that model, the root plan governs.

## Harness vocabulary alignment

Before applying this plan, read [spx/33-harness-environment.substrate/15-agent-harness.pdr.md](spx/33-harness-environment.substrate/15-agent-harness.pdr.md), which names the three scopes that hold agent harness state and the owner of each. Treat nearby `agent`, `runtime`, `session`, `Claude`, or `Codex` wording as lower-layer/local vocabulary until reconciled; every touched spec, command text, source name, test, and pickup prompt names the scope it reads or writes.

Keep agents and agent sessions distinct from verification-run identity: align this node's specs, journal event vocabulary, and projection text so run records identify the agent-related subject they describe without collapsing verification runs into agent sessions.
