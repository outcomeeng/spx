# Atomic Session Claiming

GOVERNS concurrent session claiming through POSIX-atomic `fs.rename()` between sibling status directories under `.spx/sessions/`
SO THAT concurrent agents racing to claim the same handoff session
CAN RELY ON at most one winner moving the session into `doing/` while every losing claimer receives `SessionNotAvailableError` without lock files or external databases

## Audit: atomic claim mechanics

- rename-for-status-transitions: ALWAYS: use `fs.rename()` for every status transition across sibling directories under `.spx/sessions/` per [spx/36-session.domain/21-directory-structure.adr.md](21-directory-structure.adr.md).
- enoent-maps-to-not-available: ALWAYS: catch `ENOENT` on claim rename and convert it to `SessionNotAvailableError` to classify a lost claim race.
- no-read-then-write-claiming: NEVER: use a check-then-rename or read-then-write pattern for claiming, which reopens the race window.
- no-lock-files: NEVER: use lock files for session-claim coordination.
- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
