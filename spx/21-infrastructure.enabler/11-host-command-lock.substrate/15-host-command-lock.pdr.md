# Host Command Lock

GOVERNS how `spx orchestration lock -- <command>` serializes heavy commands under one host-wide slot on the lock-enforcing platform and executes them directly on every other platform
SO THAT agent sessions and automation across every repository, worktree, and session on one host
CAN RELY ON one guarded command tree holding the slot at a time, started in order of arrival as soon as the processor has room and within a monotonic wait cap, until the last process holding its inherited lock descriptor exits, one terminal JSON result line on every outermost lock-enforced invocation, and direct pass-through execution without locking or result framing on unsupported platforms

## Test.Compliance: slot exclusion

- single-slot-tree-exclusion: ALWAYS: the slot admits one guarded command tree at a time among the commands run through `spx orchestration lock` that resolve the same orchestration lock file; it bounds outer command trees, not a runner's workers, memory, or I/O.
- inherited-descriptor-retention: ALWAYS: a guarded command holds the slot from admission until the last process holding its inherited lock descriptor exits, whether or not the supervisor exits first.
- advisory-holder-record: ALWAYS: a diagnosable advisory holder record names the active or orphaned run while the slot is held.
- holder-record-diagnosis-only: NEVER: admission or release reads the holder record; it serves diagnosis only.

## Test.Compliance: idle check

- idle-check-while-waiting: ALWAYS: a waiting command reads the idle share of the processor every five seconds from its arrival on, while another command holds the slot too, and starts only when readings without a gap span at least ten seconds, each shows at least 30% idle, and the last one is at most ten seconds old; a reading covers the time since the reading before it and all logical CPUs together, and is invalid when the processor times it rests on are not finite numbers, have not advanced, or have run backwards.
- no-pause-on-idle-host: NEVER: a free slot stays empty for a further reading when the first waiting command's readings already pass.
- idle-check-reset: ALWAYS: a reading below 30% idle, an invalid reading, or a gap of more than ten seconds, between two readings or between the last reading and the moment of the decision, discards the readings before it, and the ten seconds start again.
- load-average-untested: NEVER: a load average gates admission; it stays high for minutes after the work that raised it has ended.
- memory-pressure-untested: NEVER: the memory pressure level of macOS gates admission; it can read 2 on a host that is half idle and writes nothing to swap.

## Test.Compliance: order of arrival and wait cap

- arrival-order: ALWAYS: the waiting command that arrived first starts first among the commands that wait at the same time, except that `stopped-waiter-passed-over` lets a later one pass a stopped one, and that `order-among-ticket-holders` leaves out commands without a ticket.
- ended-waiter-blocks-nobody: NEVER: a waiting command that ended, was killed, or reached its cap holds back a later one.
- stopped-waiter-passed-over: ALWAYS: a waiting command that is alive and in which a later one has itself seen no sign of waiting for 15 seconds, such as a stopped process, is passed over by that later one until it shows a sign again, and then has its old place.
- new-place-per-call: ALWAYS: a command that reached its wait cap and is called again takes a new place at the end.
- unified-wait-cap: ALWAYS: one monotonic wait cap bounds the wait for the turn, for the slot, and for an idle processor together, 14400 seconds by default and shortened by `--wait-seconds`; the supervisor checks the cap once more immediately before it spawns, and at the cap's expiry, whatever it waits for, the command does not start, the result reports `not_ready`, and nothing re-queues it.

## Test.Compliance: nesting and platform discipline

- nested-pass-through: ALWAYS: a guarded command started inside a running guarded command, carrying an inherited descriptor of the same orchestration lock file that still holds the lock, starts at once under the outer slot with no second admission, no place in the order, and no idle check, and runs in the process group it inherits, never in a group of its own, so a signal forwarded to the outer group reaches every nested process.
- nested-context-guards: NEVER: a nested call whose descriptor is absent, changed, or no longer holds the lock starts its command; it fails `nested_context_invalid`, and a nested call that resolves a different orchestration lock file fails `nested_lock_mismatch`, each before its command starts.
- unsupported-platform-direct-execution: ALWAYS: the one lock-enforcing platform is macOS on arm64 with local storage; on any other platform (such as Linux, macOS on x64, or Windows), the guard runs the command directly without taking a lock, without a place in the order, without an idle check, and without writing a result line, inheriting standard streams and returning the command's exit code (or 128 plus signal number, or `spawn_failed` nonzero on spawn failure).
- lock-file-discipline: NEVER: on the lock-enforcing platform, the guard starts its command on unsupported or network storage, through a lock path that is a symbolic link, with a lock file another account owns, or after any open or lock error; each fails before the command starts, and no alternate path is tried.
- no-result-line-on-pass-through: NEVER: a nested pass-through or unsupported-platform direct execution writes a result line; each keeps its inner command's exit status (reporting `spawn_failed` nonzero only if spawn fails before the command starts).

## Test.Mapping: terminal-result

Every outermost invocation on the lock-enforcing platform maps its outcome to one process exit code and one terminal result line, distinguishing a child exiting `3` from a wait-cap expiry.

| Case              | Invocation outcome                                         | Process exit code and terminal result                                  |
| ----------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| child-exit        | started child exits with code `n`                          | exit `n`, `started: true`, `status: completed`, `childExitCode: n`     |
| child-signal      | started child ends by signal `s` while supervisor survives | exit `128 + signal`, `started: true`, `signal: s`                      |
| wait-cap-expired  | wait cap expires before the command starts                 | exit `3`, `started: false`, `status: not_ready`                        |
| pre-start-failure | invalid arguments or lock-file error before command starts | nonzero exit before any start with `started: false` and its own status |

## Test.Compliance: terminal reporting

- outermost-result-line: ALWAYS: the outermost invocation writes, as its final standard-error line, one JSON object carrying `schema: "spx.orchestration.lock.result.v1"`, `runId`, `started`, `status`, and `childExitCode` or `signal`; it echoes a caller-supplied `--run-id` and generates one when the caller supplies none, and the child's standard streams pass through unchanged.
- interrupted-run-unknown: NEVER: a missing exit code reads as zero, and a run whose result line is missing reads as `not_ready` or success; it is interrupted with an unknown outcome.

## Audit: slot scope and host boundaries

- unguarded-work-outside-slot: ALWAYS: work that does not run through the guard stays outside the slot — indexing, backups, other host work, and another tool's own waiter that does not run through the guard — and adopting the guard changes no setting of the adopting tool.
- order-among-ticket-holders: ALWAYS: the order binds the waiting commands that hold a ticket; a command of an `spx` version without tickets takes the slot whenever it finds it free.
- foreground-descriptor-scope: ALWAYS: the slot protects foreground commands that keep their inherited lock descriptor open and wait for their workers; a process that closes the descriptor and outlives every holder runs outside the slot.
- no-wrapper-only-holder: NEVER: a surviving wrapper process is the only process holding a guarded command tree's slot.
