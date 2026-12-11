@AGENTS.md

## Claude Code

- Before you call anything blocked by a permission, read the checkout's `.claude/settings.json` and `.claude/settings.local.json`: their `permissions.allow` and `permissions.additionalDirectories` may already grant it. Check another Position's claim of such a block the same way.
- When starting a fresh Claude Code session for a handed-off Position in the same worktree, run `claude --model <model> -n "<Position name>" "/hold-position resume"`. Never run `/clear` on the session.
