---
id: 01a1691b-0b03-74e3-aaa8-043494a0177f
malleability: spec
---

# Host Command Lock

SUPPLIES one host-wide slot that a guarded command holds for its whole process tree, admitted after a quiet load window and within a wait cap, and ended by one terminal result line
SO THAT agent sessions and automation across every repository, worktree, and session of one host
CAN take turns running heavy commands, each on a quiet machine, with no run released early by the death of its supervisor

## Test.Scenario: admission

- [free-slot-quiet-window](tests/admission.scenario.l1.test.ts):
  - Given a free slot and a quiet load window
  - When a guarded command runs
  - Then the lock file's directory is created before the file is opened, the slot is taken before the first sample, the holder record is written before the spawn naming the run id, the supervisor's process id, the working directory, and the start time with the child's process group unknown and is rewritten after the spawn with the child's process group, the child is spawned in a process group of its own with the locked descriptor at the reserved descriptor number and the lock environment exported, the binding never receives an unlock, and the run ends with `started: true`, `status: completed`, `childExitCode: 0`, and exit code 0
- [contention-waits-until-release](tests/admission.scenario.l1.test.ts):
  - Given a slot held by another run
  - When a guarded command waits
  - Then it retries after a base delay plus a randomized delay without starting, and starts only after the holder's child exits, so the two runs' intervals never overlap
- [child-exit-code-three](tests/admission.scenario.l1.test.ts):
  - Given a guarded command whose child exits 3
  - When the run ends
  - Then the result line reports `started: true`, `status: completed`, and `childExitCode: 3`, and the exit code is 3
- [pre-start-collaborator-failure](tests/admission.scenario.l1.test.ts):
  - Given a load source, a sleep, or a spawn that fails before the command runs
  - When the run ends
  - Then the command never starts, the result line reports `lock_file_error` for the load source and the sleep and `spawn_failed` for the spawn, the exit code is nonzero, and the descriptor is released
- [unsupported-platform-direct-execution](tests/admission.scenario.l1.test.ts):
  - Given a platform other than macOS arm64 (such as Linux, macOS x64, or Windows) and valid arguments
  - When a guarded command runs
  - Then it opens no lock file and runs no load window, executes the command directly inheriting standard streams with no result line, returns the child's exit code (or 128 plus signal number), and reports `spawn_failed` nonzero only when spawn fails before the command starts
- non-positive-cpu-count:
  - Given a host that reports no positive logical CPU count
  - When a guarded command runs
  - Then it fails before start with its own status and a nonzero exit, and the command never starts

## Test.Scenario: load gate

- [seventh-sample-admits](tests/load-gate.scenario.l1.test.ts):
  - Given a held slot whose load window passes on its seventh sample after 30 seconds
  - When admission decides
  - Then the command starts, and a window shorter than seven samples or 30 seconds never starts it
- [violating-window-resets](tests/load-gate.scenario.l1.test.ts):
  - Given a window in which a one-minute load exceeds 0.8 times the CPU count, a five-minute load exceeds the CPU count, a sample is invalid, two samples lie more than ten seconds apart, or the one-minute load rises across the window
  - When admission continues
  - Then it discards the window and starts the command only after a fresh full window passes
- [samples-after-slot-taken](tests/load-gate.scenario.l1.test.ts):
  - Given a slot taken while load is high
  - When admission decides
  - Then it decides on a window sampled after the slot was taken, and samples taken before the slot was held never count

## Test.Scenario: wait cap

- [busy-slot-hits-wait-cap](tests/wait-cap.scenario.l1.test.ts):
  - Given a lock that stays busy until the wait cap
  - When the cap expires
  - Then the command never starts, the result line reports `started: false` and `status: not_ready`, the exit code is 3, and nothing re-queues the command
- [held-slot-hits-wait-cap](tests/wait-cap.scenario.l1.test.ts):
  - Given a held slot whose wait cap expires during the load window, or between a passing window and the spawn
  - When the supervisor checks the cap
  - Then the command never starts and the result line reports `not_ready`

## Test.Scenario: nested execution and supervisor death

- [nested-pass-through](tests/nested.scenario.l1.test.ts):
  - Given a nested guarded call that carries a descriptor of the same orchestration lock file still holding the lock
  - When it runs
  - Then its command starts at once in the inherited process group with no load window and no result line of its own, and the call keeps its command's exit code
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

- lingering-worker-holds-slot:
  - Given a child that leaves workers holding the inherited descriptor and exits
  - When another guarded command waits
  - Then the waiter is admitted only after the last worker exits
- supervisor-signal-and-kill:
  - Given a running guarded command whose supervisor's process group receives SIGTERM and then SIGKILL, as a tool timeout or a stopped background task delivers them, or whose foreground process group receives SIGHUP, as a closed terminal pane delivers it
  - When each path runs
  - Then a forwarded signal stops the guarded tree and releases the slot, and a supervisor SIGKILL leaves the tree holding the slot under its holder record until its last process exits
- nested-worker-signal-and-slot:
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
- [lock-file-discipline](tests/lock-file.compliance.l1.test.ts): NEVER: on macOS arm64, the guard starts its command through a lock file that fails to open, that another account owns, that is not a regular file, that lies on storage that is not local, or whose inode differs from the one it locked; each fails before start and no alternate path is tried.

## Audit: kernel and lock discipline

- lock-file-creation-and-rewrite: ALWAYS: missing lock directories are created with mode 0700 and the orchestration lock file with mode 0600, the lock file is opened without following a symbolic link, and the file is rewritten only in place and never unlinked, renamed, or replaced.
- pinned-binding-flock-lifecycle: ALWAYS: the pinned binding loads from the installed package under Node 24 and takes, reports busy for, and releases at the last close a nonblocking exclusive lock that an inheriting child keeps after its parent closes its own copy.
- no-explicit-unlock: NEVER: a code path releases the lock explicitly through the binding's unlock.
