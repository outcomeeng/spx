# Session Directory Structure

CONSTRAINS session status storage and path derivation under `.spx/sessions/`
TO sibling status directories `{todo,doing,archive}/` derived from `DEFAULT_CONFIG.sessions.statusDirs` and `STATE_STORE_SCOPE_PATH` on a single filesystem
SO THAT `readdir()` enumerates one status without opening files and `fs.rename()` moves sessions atomically without filename prefixes or hardcoded segments

## Audit: directory layout and config sourcing

- positional-status-directories: ALWAYS: store available sessions in `todo/`, claimed sessions in `doing/`, and archived sessions in `archive/` under one `.spx/sessions/` parent directory.
- atomic-rename-transitions: ALWAYS: use `rename()` between sibling status directories for status transitions.
- derive-paths-from-config-and-state: ALWAYS: derive status-directory names from `DEFAULT_CONFIG.sessions.statusDirs` and the `.spx/sessions` base segments from the state module's path tokens per [spx/17-state.adr.md](spx/17-state.adr.md), resolving absolute paths through `resolveSessionConfig` over `spx/18-state.enabler/32-scope-addressing.enabler`.
- no-filename-status-prefixes: NEVER: use filename prefixes (`TODO_`, `DOING_`) or parse filenames to determine session status.
- no-mixed-status-directories: NEVER: mix sessions of different statuses in one directory.
- no-hardcoded-status-or-scope-segments: NEVER: hardcode status-directory names outside `DEFAULT_CONFIG`, or `.spx`/`sessions` path segments outside `STATE_STORE_SCOPE_PATH`.
- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
