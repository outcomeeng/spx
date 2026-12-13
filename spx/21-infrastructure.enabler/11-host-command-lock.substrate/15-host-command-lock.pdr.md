# Host Command Lock

GOVERNS how `spx orchestration lock -- <command>` serializes heavy commands under one host-wide slot on the lock-enforcing platform and executes them directly on every other platform
SO THAT agent sessions and automation across every repository, worktree, and session on one host
CAN RELY ON one guarded command tree holding the slot at a time after a quiet load window and within a monotonic wait cap until the last process holding its inherited lock descriptor exits, one terminal JSON result line on every outermost lock-enforced invocation, and direct pass-through execution without locking or result framing on unsupported platforms

## Test.Compliance: slot exclusion and load gate

- single-slot-tree-exclusion: ALWAYS: the slot admits one guarded command tree at a time among the commands run through `spx orchestration lock` that resolve the same orchestration lock file; it bounds outer command trees, not a runner's workers, memory, or I/O.
- inherited-descriptor-retention: ALWAYS: a guarded command holds the slot from admission until the last process holding its inherited lock descriptor exits, whether or not the supervisor exits first.
- advisory-holder-record: ALWAYS: a diagnosable advisory holder record names the active or orphaned run while the slot is held.
- holder-record-diagnosis-only: NEVER: admission or release reads the holder record; it serves diagnosis only.
- fresh-load-window: ALWAYS: after it holds the slot and before it starts the command, admission takes a fresh window of at least seven load samples at five-second intervals spanning at least 30 seconds, and admits only when every one-minute load in the window is at most 0.8 times the logical CPU count, every five-minute load is at most the logical CPU count, and the fitted rise of the one-minute samples over the window is at most 0.05 times the logical CPU count.
- load-window-reset: ALWAYS: a sample above a limit, an invalid sample, or a gap of more than ten seconds between samples discards the window and starts a fresh one.
- fifteen-minute-load-untested: NEVER: the fifteen-minute load gates admission; it is reported only.
- unified-wait-cap: ALWAYS: one monotonic wait cap bounds slot contention and the load window together, 14400 seconds by default and shortened by `--wait-seconds`; the supervisor checks the cap once more immediately before it spawns, and at the cap's expiry, whether in contention or within a window, the command does not start, the result reports `not_ready`, and nothing re-queues it.

## Test.Compliance: nesting and platform discipline

- nested-pass-through: ALWAYS: a guarded command started inside a running guarded command, carrying an inherited descriptor of the same orchestration lock file that still holds the lock, starts at once under the outer slot with no second admission and no second load window, and runs in the process group it inherits, never in a group of its own, so a signal forwarded to the outer group reaches every nested process.
- nested-context-guards: NEVER: a nested call whose descriptor is absent, changed, or no longer holds the lock starts its command; it fails `nested_context_invalid`, and a nested call that resolves a different orchestration lock file fails `nested_lock_mismatch`, each before its command starts.
- unsupported-platform-direct-execution: ALWAYS: the one lock-enforcing platform is macOS on arm64 with local storage; on any other platform (such as Linux, macOS on x64, or Windows), the guard runs the command directly without taking a lock, without a load window, and without writing a result line, inheriting standard streams and returning the command's exit code (or 128 plus signal number, or `spawn_failed` nonzero on spawn failure).
- lock-file-discipline: NEVER: on the lock-enforcing platform, the guard starts its command on unsupported or network storage, through a lock path that is a symbolic link, with a lock file another account owns, or after any open or lock error; each fails before the command starts, and no alternate path is tried.
- no-result-line-on-pass-through: NEVER: a nested pass-through or unsupported-platform direct execution writes a result line; each keeps its inner command's exit status (reporting `spawn_failed` nonzero only if spawn fails before the command starts).

## Test.Mapping: terminal-result

Every outermost invocation on the lock-enforcing platform maps its outcome to one process exit code and one terminal result line, distinguishing a child exiting `3` from a wait-cap expiry.

| Case              | Invocation outcome                                         | Process exit code and terminal result                                  |
| ----------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| child-exit        | started child exits with code `n`                          | exit `n`, `started: true`, `status: completed`, `childExitCode: n`     |
| child-signal      | started child ends by signal `s` while supervisor survives | exit `128 + signal`, `started: true`, `signal: s`                      |
| wait-cap-expired  | wait cap expires in contention or during load window       | exit `3`, `started: false`, `status: not_ready`                        |
| pre-start-failure | invalid arguments or lock-file error before command starts | nonzero exit before any start with `started: false` and its own status |

## Test.Compliance: terminal reporting

- outermost-result-line: ALWAYS: the outermost invocation writes, as its final standard-error line, one JSON object carrying `schema: "spx.orchestration.lock.result.v1"`, `runId`, `started`, `status`, and `childExitCode` or `signal`; it echoes a caller-supplied `--run-id` and generates one when the caller supplies none, and the child's standard streams pass through unchanged.
- interrupted-run-unknown: NEVER: a missing exit code reads as zero, and a run whose result line is missing reads as `not_ready` or success; it is interrupted with an unknown outcome.

## Audit: slot scope and host boundaries

- unguarded-work-outside-slot: ALWAYS: work that does not run through the guard stays outside the slot — indexing, backups, other host work, and another tool's own waiter that does not run through the guard — and adopting the guard changes no setting of the adopting tool.
- no-admission-ordering-promise: NEVER: waiting commands are promised an admission order; a waiting command may reach its cap while later ones are admitted.
- foreground-descriptor-scope: ALWAYS: the slot protects foreground commands that keep their inherited lock descriptor open and wait for their workers; a process that closes the descriptor and outlives every holder runs outside the slot.
- no-wrapper-only-holder: NEVER: a surviving wrapper process is the only process holding a guarded command tree's slot.
