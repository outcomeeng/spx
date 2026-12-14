@AGENTS.md

## Claude Code

- Before calling anything blocked by permissions, inspect the checkout's `.claude/settings.json` and `.claude/settings.local.json` (`permissions.allow`, `permissions.additionalDirectories`, and `enabledPlugins`). Check another Position's claim of such a block the same way.
- When starting a fresh Claude Code session for a handed-off Position in the same worktree, run `claude --model <model> -n "<Position name>" "/hold-position resume"`. Never run `/clear` on the session.
