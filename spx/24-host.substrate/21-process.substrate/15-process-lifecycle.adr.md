# Process Lifecycle

CONSTRAINS asynchronous subprocess spawning, termination-signal forwarding, pipe-close exit handling, foreground terminal handoff, and guarded process-group supervision
TO one process-lifecycle library under `src/lib/process-lifecycle/` installed once as the first executable statement of `src/cli.ts`, exposing the tracking `lifecycleProcessRunner`, the parent-piped `spawnManagedSubprocess` helper, the non-registering `foregroundProcessRunner` paired with `SignalSuspender`, and `guardedSupervisor` with descriptor 3 inheritance and its own process group
SO THAT every tracked child terminates cleanly on SIGINT, SIGTERM, EPIPE, or uncaught exception with POSIX exit codes, foreground handoffs let an operator-driven child own the terminal undisturbed, and guarded supervisions forward signals to the whole guarded process tree while staying verifiable through injected collaborators without module replacement

## Verification

### Test.Scenario: process lifecycle and supervision

- epipe-exits-clean:
  - Given standard output closes mid-write
  - When the next write fires
  - Then the process exits with code 0 and standard error emits no `uncaughtException` text
- signal-cleanup-terminates-children:
  - Given one or more registered child processes and SIGINT, SIGTERM, or an uncaught exception
  - When the lifecycle handler runs
  - Then every registered child receives its termination signal once before the parent exits with the conventional code
- foreground-handoff-suspends-signals:
  - Given a signal target holding parent SIGINT and SIGTERM listeners
  - When a foreground handoff suspends and later restores signal handling
  - Then suspension replaces each signal's listeners with one ignore listener and restoration reinstates the original listeners
- guarded-supervision-isolates-group:
  - Given a guarded supervision with an open caller descriptor
  - When the child runs and exits
  - Then the child inherits the descriptor at descriptor number 3 in its own process group outside the lifecycle registry, and on exit the supervisor closes its copy of the descriptor and restores parent signal listeners

### Test.Mapping: lifecycle-and-guarded-exit-codes

The lifecycle and guarded-supervision exit mapping maps how a parent or supervised child ends to its reported exit code.

| Case               | Termination cause                | Reported exit code              |
| ------------------ | -------------------------------- | ------------------------------- |
| sigint             | parent receives SIGINT           | 130                             |
| sigterm            | parent receives SIGTERM          | 143                             |
| epipe              | EPIPE on stdout or stderr        | 0                               |
| uncaught-exception | uncaught exception or rejection  | 1                               |
| guarded-exit-code  | guarded child exits with `n`     | `n`                             |
| guarded-signal     | guarded child ends by signal `s` | 128 plus the number of `s`      |
| guarded-neither    | neither code nor signal          | a failure that never reads as 0 |

### Test.Property: lifecycle invariants

- cleanup-idempotence: ALWAYS: invoking the SIGINT or SIGTERM handler any number of times kills each registered child exactly once.
- registry-conservation: ALWAYS: adding and removing child handles leaves the lifecycle registry empty once every added handle has been removed.

### Test.Compliance: managed subprocess streams

- parent-piped-stdio: ALWAYS: every long-running child process launched through the managed subprocess helper receives parent-owned piped standard output and standard error rather than inherited outer descriptors.

### Audit: lifecycle installation and runners

- install-first-in-cli: ALWAYS: `installLifecycle()` is the first executable statement in `src/cli.ts`, preceding any domain registration.
- runner-structural-compatibility: ALWAYS: `lifecycleProcessRunner` exported from `src/lib/process-lifecycle/` is structurally compatible with the `ProcessRunner` interface so it substitutes for any `{ spawn }` default.
- install-once-idempotent: ALWAYS: SIGINT, SIGTERM, EPIPE, and uncaughtException handlers install once per process, and subsequent `installLifecycle()` calls are no-ops.
- lifecycle-module-location: ALWAYS: process-lifecycle modules — registry, handlers, lifecycle runner, foreground handoff, guarded supervision, and install entrypoint — live under `src/lib/process-lifecycle/`, never under `src/interfaces/`.
- injected-lifecycle-runner: ALWAYS: domain runners that spawn long-running subprocesses accept `ProcessRunner` through dependency injection and use `lifecycleProcessRunner` as the production default.
- managed-subprocess-helper: ALWAYS: domain runners that spawn long-running subprocesses use `spawnManagedSubprocess` rather than setting `stdio` directly at the call site, and drain child stdout and stderr through the domain output adapter.
- spawn-registers-handle: NEVER: `lifecycleProcessRunner.spawn` spawns a child without registering its handle in the lifecycle registry before returning.
- stream-error-listener-installed: NEVER: production CLI entry writes to `process.stdout` or `process.stderr` without an `error` listener installed that routes EPIPE to exit code 0.

### Audit: supervision and isolation boundaries

- no-async-spawn-outside-lifecycle: NEVER: production code outside `src/lib/process-lifecycle/` imports `child_process.spawn` for asynchronous child processes; synchronous `execSync` and `spawnSync` are exempt because they self-reap before parent exit.
- detached-only-in-supervision: NEVER: a production spawn other than guarded supervision sets `detached: true`; detachment changes signal semantics for tracked and foreground children.
- foreground-runner-untracked: ALWAYS: a foreground exec-handoff spawns its terminal-owning child through the non-registering `foregroundProcessRunner` with `stdio: "inherit"`, never adding it to the lifecycle registry or routing it through `spawnManagedSubprocess`.
- foreground-signals-ignored: ALWAYS: while a foreground exec-handoff child runs, the parent suspends SIGINT and SIGTERM so the child receives them directly, then exits with the child's status.
- guarded-runner-contract: ALWAYS: a guarded supervision spawns its child through the guarded runner under `src/lib/process-lifecycle/` with inherited standard streams, the caller-supplied descriptor at descriptor number 3, and its own process group, without adding the child to the lifecycle registry or routing it through `spawnManagedSubprocess`.
- guarded-signal-forwarding: ALWAYS: while a guarded child runs, the guarded runner suspends the parent's SIGINT, SIGTERM, and SIGHUP listeners through the foreground-signal suspender, forwards each such signal to the child's process group once, and on exit restores the listeners, closes its own copy of the descriptor, and reports the child's exit code or 128 plus signal number.
- no-controlling-terminal-guarded: NEVER: a guarded command that reads the controlling terminal is treated as inside guarded supervision's contract, because the guarded child runs outside the terminal's foreground process group.
- no-module-mocking: NEVER: `vi.mock()` or `jest.mock()` replaces the spawn primitive, the registry, the signal target, or the lifecycle runner; tests inject controlled collaborators through the public interfaces.
