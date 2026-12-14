# Issues

## Repository-scoped plugin and marketplace installs are not yet reported as broken

**Evidence:** `marketplace-install.spec.md` inspects plugin-surface marketplace registration and expected-plugin enablement, while repository-scoped plugin installs, plugin caches, or marketplace clones under project-scoped coding-agent directories (`.codex/`, `.claude/`) are not yet reported.

**Impact:** A plugin, plugin cache, or marketplace clone present under the repository goes unreported by `spx diagnose`, and the repository-scan row referenced by [`spx/ISSUES.md`](spx/ISSUES.md) remains unimplemented.

**Settlement condition:** Report a plugin, plugin cache, or marketplace clone under the repository as a broken-bucket defect naming the path and the agent home `spx` sets for that coding agent, per [`spx/33-harness-environment.substrate/15-agent-harness.pdr.md`](spx/33-harness-environment.substrate/15-agent-harness.pdr.md), inspecting project-scoped install locations under the repository root (`.codex/`, `.claude/`) for plugin content while ignoring tracked configuration files.
