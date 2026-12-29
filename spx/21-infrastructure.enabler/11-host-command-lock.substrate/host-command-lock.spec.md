---
id: 01a1691b-0b03-74e3-aaa8-043494a0177f
malleability: spec
---

# Host Command Lock

SUPPLIES one host-wide slot that a guarded command holds for its whole process tree, given in order of arrival as soon as the processor has room and within a wait cap, and ended by one terminal result line
SO THAT agent sessions and automation across every repository, worktree, and session of one host
CAN take turns running heavy commands with no pause while the machine has room, with no run released early by the death of its supervisor

## Test.Scenario: admission

- [free-slot-idle-processor](tests/admission.scenario.l1.test.ts):
  - Given a free slot and an idle processor
  - When a guarded command runs
  - Then the lock file's directory is created before the file is opened, the slot is taken after the idle check has passed, the holder record is written before the spawn naming the run id, the supervisor's process id, the working directory, and the start time with the child's process group unknown and is rewritten after the spawn with the child's process group, the child is spawned in a process group of its own with the locked descriptor at the reserved descriptor number and the lock environment exported, the binding never receives an unlock, and the run ends with `started: true`, `status: completed`, `childExitCode: 0`, and exit code 0
- [contention-waits-until-release](tests/admission.scenario.l1.test.ts):
  - Given a slot held by another run
  - When a guarded command waits
  - Then it retries after a base delay plus a randomized delay without starting, and starts only after the holder's child exits, so the two runs' intervals never overlap
- [child-exit-code-three](tests/admission.scenario.l1.test.ts):
  - Given a guarded command whose child exits 3
  - When the run ends
  - Then the result line reports `started: true`, `status: completed`, and `childExitCode: 3`, and the exit code is 3
- [pre-start-collaborator-failure](tests/admission.scenario.l1.test.ts):
  - Given a source of processor times, a sleep, or a spawn that fails before the command runs
  - When the run ends
  - Then the command never starts, the result line reports `lock_file_error` for the source of processor times and the sleep and `spawn_failed` for the spawn, the exit code is nonzero, and the descriptor is released
- [unsupported-platform-direct-execution](tests/admission.scenario.l1.test.ts):
  - Given a platform other than macOS arm64 (such as Linux, macOS x64, or Windows) and valid arguments
  - When a guarded command runs
  - Then it opens no lock file, takes no ticket, and runs no idle check, executes the command directly inheriting standard streams with no result line, returns the child's exit code (or 128 plus signal number), and reports `spawn_failed` nonzero only when spawn fails before the command starts
- [non-positive-cpu-count](tests/admission.scenario.l1.test.ts):
  - Given a host that reports no logical CPU
  - When a guarded command runs
  - Then it fails before start with `lock_file_error` and a nonzero exit, as when the source of processor times fails, and the command never starts

## Test.Scenario: idle check

- [ten-idle-seconds-admit](tests/idle-check.scenario.l1.test.ts):
  - Given a free slot and a processor that is exactly 30% idle
  - When a guarded command arrives
  - Then it starts once its readings cover ten seconds, and never sooner
- [busy-reading-resets](tests/idle-check.scenario.l1.test.ts):
  - Given a waiting command whose readings so far pass
  - When one reading shows less than 30% idle, is invalid, or comes more than ten seconds after the one before it
  - Then the readings before it no longer count, and the command starts only after ten further seconds of passing readings
- [readings-while-slot-held](tests/idle-check.scenario.l1.test.ts):
  - Given a command that has waited for more than ten seconds behind a job that leaves the processor at least 30% idle
  - When that job ends
  - Then the command starts at its next retry, with no further reading in between
- [old-readings-do-not-count](tests/idle-check.scenario.l1.test.ts):
  - Given a waiting command whose readings pass, and which is then stopped, or sleeps with the host, for more than ten seconds
  - When it goes on and finds the slot free
  - Then it starts only after new readings cover ten seconds
- [busy-job-ends](tests/idle-check.scenario.l1.test.ts):
  - Given a command that waits behind a job that uses the whole processor
  - When that job ends and the processor is idle from then on
  - Then the command starts within 20 seconds
- [load-average-ignored](tests/idle-check.scenario.l1.test.ts):
  - Given a host whose load averages lie far above its CPU count while its processor is at least 30% idle
  - When a guarded command arrives
  - Then it starts as on a host with low load averages
- [memory-pressure-ignored](tests/idle-check.scenario.l1.test.ts):
  - Given a host whose memory pressure level is above normal while its processor is at least 30% idle
  - When a guarded command arrives
  - Then it starts as on a host with normal memory pressure

## Test.Scenario: order of arrival

- [first-come-first-served](tests/arrival-order.scenario.l1.test.ts):
  - Given several commands that arrived one after the other while another command holds the slot
  - When the slot becomes free again and again
  - Then they start in the order in which they arrived, whatever their randomized delays are
- [same-moment-arrival](tests/arrival-order.scenario.l1.test.ts):
  - Given two commands that read the same highest number before either has linked its ticket
  - When both link their tickets
  - Then they hold different numbers, and both start in the order of these numbers
- [ticket-not-yet-locked](tests/arrival-order.scenario.l1.test.ts):
  - Given a command that stops between creating its ticket and locking it
  - When another command looks at the order
  - Then it sees no numbered ticket of the stopped command and is not held back
- [killed-waiter](tests/arrival-order.scenario.l1.test.ts):
  - Given a first waiting command that is killed
  - When the next one looks at the order
  - Then it removes the ticket of the killed command and starts in its place
- [stopped-waiter](tests/arrival-order.scenario.l1.test.ts):
  - Given a first waiting command that is alive and stopped, and a second one that has seen the first one's ticket unchanged for 15 seconds
  - When the slot is free and the processor is idle
  - Then the next command starts, the ticket of the first stays, and once the first renews it, it goes before every command that arrived after it
- [host-sleep-keeps-order](tests/arrival-order.scenario.l1.test.ts):
  - Given several waiting commands and a sleep of the host, or a jump of the wall clock, of more than 15 seconds
  - When they go on
  - Then they start in the order in which they arrived
- [unfinished-ticket](tests/arrival-order.scenario.l1.test.ts):
  - Given a command that was killed after it created its ticket file and before the name without a number was removed
  - When another command waits
  - Then it removes that file, and a live command whose file was removed before it was linked still gets a place
- [order-per-lock-file](tests/arrival-order.scenario.l1.test.ts):
  - Given commands that wait on two lock files in one directory
  - When they take their tickets
  - Then neither group holds back the other
- [capped-waiter](tests/arrival-order.scenario.l1.test.ts):
  - Given a waiting command that reaches its wait cap
  - When it ends
  - Then its ticket is gone, the commands behind it move up, and the same command called again starts after them
- [ticket-number-reused](tests/arrival-order.scenario.l1.test.ts):
  - Given a command that found a ticket no longer held, and a new ticket linked under the same number before it could remove the first
  - When it goes on
  - Then the new ticket stays

## Test.Scenario: wait cap

- [busy-slot-hits-wait-cap](tests/wait-cap.scenario.l1.test.ts):
  - Given a lock that stays busy until the wait cap
  - When the cap expires
  - Then the command never starts, the result line reports `started: false` and `status: not_ready`, the exit code is 3, and nothing re-queues the command
- [idle-check-hits-wait-cap](tests/wait-cap.scenario.l1.test.ts):
  - Given a free slot whose wait cap expires before the readings cover ten seconds, or between a passing idle check and the spawn
  - When the supervisor checks the cap
  - Then the command never starts and the result line reports `not_ready`

## Test.Scenario: nested execution and supervisor death

- [nested-pass-through](tests/nested.scenario.l1.test.ts):
  - Given a nested guarded call that carries a descriptor of the same orchestration lock file still holding the lock
  - When it runs
  - Then its command starts at once in the inherited process group with no ticket, no idle check, and no result line of its own, and the call keeps its command's exit code
- [supervisor-death-after-spawn](tests/supervisor-death.scenario.l1.test.ts):
  - Given a supervisor that stops after it records its child's process group, or after the child is spawned and before the process group is recorded
  - When another guarded command waits
  - Then the waiter is admitted only after the child exits, and while it waits the holder record names the orphaned run's id, supervisor process id, working directory, and start time, with the child's process group in the first case and unknown in the second
- [supervisor-death-before-spawn](tests/supervisor-death.scenario.l1.test.ts):
  - Given a supervisor that stops after it takes the lock and before it spawns its child
  - When another guarded command waits
  - Then the waiter is admitted without waiting for any child
- [supervisor-death-before-report](tests/supervisor-death.scenario.l1.test.ts):
  - Given a supervisor that stops before it reports
  - When the run's outcome is awaited
  - Then no result line and no exit code exist, and the holder record is the only evidence naming the run

## Test.Scenario: process tree and signals

- [lingering-worker-holds-slot](tests/process-tree.scenario.l1.test.ts):
  - Given a child that leaves workers holding the inherited descriptor and exits
  - When another guarded command waits
  - Then the waiter is admitted only after the last worker exits
- [supervisor-signal-and-kill](tests/process-tree.scenario.l1.test.ts):
  - Given a running guarded command whose supervisor's process group receives SIGTERM and then SIGKILL, as a tool timeout or a stopped background task delivers them, or whose foreground process group receives SIGHUP, as a closed terminal pane delivers it
  - When each path runs
  - Then a forwarded signal stops the guarded tree and releases the slot, and a supervisor SIGKILL leaves the tree holding the slot under its holder record until its last process exits
- [nested-worker-signal-and-slot](tests/process-tree.scenario.l1.test.ts):
  - Given a nested guarded call inside a guarded command whose inner command runs a worker
  - When the outer supervisor is interrupted
  - Then every inner process stops, and no second outer guarded command starts while a worker that keeps its descriptor lives

## Test.Mapping: [lock-path](tests/lock-path.mapping.l1.test.ts)

The orchestration lock path resolves from environment variables before the lock file is opened.

| Case              | Environment                                                    | Resolved lock path or outcome                               |
| ----------------- | -------------------------------------------------------------- | ----------------------------------------------------------- |
| override-absolute | `SPX_ORCHESTRATION_LOCK_PATH` set to an absolute path          | that exact path                                             |
| override-invalid  | `SPX_ORCHESTRATION_LOCK_PATH` empty or relative                | failure before start                                        |
| xdg-state-home    | `SPX_ORCHESTRATION_LOCK_PATH` unset, `XDG_STATE_HOME` absolute | `$XDG_STATE_HOME/engineering.outcome/orchestration.lock`    |
| home-default      | both unset, or `XDG_STATE_HOME` relative                       | `$HOME/.local/state/engineering.outcome/orchestration.lock` |

## Test.Mapping: [terminal-result](tests/terminal-result.mapping.l1.test.ts)

Each outermost invocation outcome maps to its process exit code and terminal JSON result fields.

| Case            | Outcome                              | Exit code and terminal result                     |
| --------------- | ------------------------------------ | ------------------------------------------------- |
| child-exit      | started child exits with code `n`    | exit `n` with `childExitCode: n`                  |
| child-signal    | started child ended by signal `s`    | exit `128 + signal` with `signal: s`              |
| wait-cap        | wait cap expires before start        | exit `3` with `status: not_ready`                 |
| pre-start-error | invalid arguments or lock-file error | nonzero exit before any start with its own status |

## Test.Compliance: nested and lock-file guards

- [nested-invalid-context](tests/nested.compliance.l1.test.ts): NEVER: a nested call whose descriptor is absent, changed, or no longer holds the lock starts its command; it fails `nested_context_invalid`, and a nested call resolving a different orchestration lock file fails `nested_lock_mismatch`.
- [lock-file-discipline](tests/lock-file.compliance.l1.test.ts): NEVER: on macOS arm64, the guard starts its command through a lock file that fails to open, that another account owns, that is not a regular file, that lies on storage that is not local, or whose inode differs from the one it locked, or with a ticket directory or ticket that another account owns or that is a symbolic link; each fails before start and no alternate path is tried.

## Test.Compliance: lock binding dependency

- binding-version-pinned: ALWAYS: `package.json` declares `fs-native-extensions` under `dependencies` at exactly `1.5.3`, with no version range, and under no other dependency field.

## Audit: kernel and lock discipline

- lock-file-creation-and-rewrite: ALWAYS: missing lock directories are created with mode 0700 and the orchestration lock file with mode 0600, the lock file is opened without following a symbolic link, and the file is rewritten only in place and never unlinked, renamed, or replaced.
- pinned-binding-flock-lifecycle: ALWAYS: the binding `fs-native-extensions` 1.5.3 loads from the installed package under Node 24 and takes, reports busy for, and releases at the last close a nonblocking exclusive lock that an inheriting child keeps after its parent closes its own copy.
- ticket-file-modes: ALWAYS: the ticket directory is created with mode 0700 and each ticket with mode 0600.
- ticket-lifecycle: ALWAYS: a ticket is locked before it is linked under a number, and is unlinked only by a process that holds its lock and has found that the path still names the locked inode.
- no-explicit-unlock: NEVER: a code path releases the lock explicitly through the binding's unlock.
