# Agent Harness

GOVERNS where spx writes the state an agent harness, such as Codex or Claude Code, reads while an agent works in a product repository
SO THAT the person who runs agent harnesses on a machine and every product repository on it
CAN RELY ON three scopes that each hold agent harness state under one owner: the user scope, the agent harness's own home such as `$HOME/.codex` or `$HOME/.claude`, owned by the person, which spx reads for diagnostics and never writes; the agent home, the directory spx sets as the agent harness's configuration home (`CODEX_HOME` for Codex, `CLAUDE_CONFIG_DIR` for Claude Code), where product-scoped marketplaces, plugins and skills install and nowhere else; and the repository, owned by the product, which declares the capabilities its agents use and never contains an installed plugin, a plugin cache or a marketplace clone

## Test.Compliance: scopes

- agent-home-writes: ALWAYS: every write spx makes of a marketplace, plugin or skill targets the agent home spx sets for that agent harness.
- no-user-scope-writes: NEVER: spx writes into the user scope of any agent harness.
- repository-install-reported: ALWAYS: diagnostics report a plugin, plugin cache or marketplace clone found under the repository as a defect, naming the path and the agent home it belongs in.
- no-tracked-install: NEVER: a repository ignore rule admits an installed plugin, skill or marketplace directory under the repository as tracked content.
