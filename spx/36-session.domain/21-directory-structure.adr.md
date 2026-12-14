# Session Directory Structure

GOVERNS positional session status encoded by sibling directories `.spx/sessions/{todo,doing,archive}/` on a single filesystem
SO THAT session enumeration and atomic status transitions
CAN RELY ON `readdir()` returning one status without opening files and `fs.rename()` moving files atomically without filename prefixes or status metadata drift

## Audit: directory layout and config sourcing

- positional-status-directories: ALWAYS: store available sessions in `todo/`, claimed sessions in `doing/`, and archived sessions in `archive/` under one `.spx/sessions/` parent directory.
- atomic-rename-transitions: ALWAYS: use `rename()` between sibling status directories for status transitions.
- derive-paths-from-config-and-state: ALWAYS: derive status-directory names from `DEFAULT_CONFIG.sessions.statusDirs` and the `.spx/sessions` base segments from the state module's path tokens per [spx/17-state.adr.md](spx/17-state.adr.md), resolving absolute paths through `resolveSessionConfig` over `spx/18-state.enabler/32-scope-addressing.enabler`.
- no-filename-status-prefixes: NEVER: use filename prefixes (`TODO_`, `DOING_`) or parse filenames to determine session status.
- no-mixed-status-directories: NEVER: mix sessions of different statuses in one directory.
- no-hardcoded-status-or-scope-segments: NEVER: hardcode status-directory names outside `DEFAULT_CONFIG`, or `.spx`/`sessions` path segments outside `STATE_STORE_SCOPE_PATH`.
- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
