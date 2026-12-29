---
id: 01a2bf55-007c-7736-ac22-af25bc513760
---

# Process

SUPPLIES process-lifecycle supervision — tracked asynchronous child spawning with parent-piped output, termination-signal forwarding and pipe-close exit handling, non-registering foreground signal suspension, and guarded process-group supervision with an inherited caller descriptor — under [spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md](spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md)
SO THAT every long-running subprocess spawned during a command, every interactive foreground handoff, and every host-locked command tree
CAN rely on tracked children terminating before parent exit, hand the terminal to a foreground child undisturbed, and run a guarded child in its own process group with forwarded termination signals

## Assertions

### Test.Scenario: guarded supervision

- exit-code-reported:
  - Given a guarded supervision of a child that exits with code 3
  - When the child exits
  - Then the runner reports 3, and the child's standard output and standard error reach the parent's streams unchanged
- descriptor-inherited:
  - Given a guarded supervision with a caller-supplied open descriptor
  - When the child runs
  - Then the child holds an open copy of that descriptor at the reserved descriptor number and leads its own process group
- supervision-cleanup:
  - Given a guarded supervision
  - When the child exits
  - Then the supervisor's copy of the descriptor is closed, the parent's SIGINT, SIGTERM, and SIGHUP listeners are restored, and the lifecycle registry never held the child

### Test.Mapping: guarded-exit-mapping

The guarded-supervision exit mapping maps how the supervised child ends to the status the runner reports.

| Case      | The child ends             | The runner reports              |
| --------- | -------------------------- | ------------------------------- |
| exit-code | with exit code `n`         | `n`                             |
| signal    | by signal `s`              | 128 plus the number of `s`      |
| neither   | with no code and no signal | a failure that never reads as 0 |

### Test.Mapping: group-signal-forwarding

For a guarded supervision whose parent receives a termination signal, the forwarder sends that signal once to the child's process group, and the runner reports 128 plus its number for a child the signal ends.

| Case    | The parent receives | The child's process group receives | The runner reports |
| ------- | ------------------- | ---------------------------------- | ------------------ |
| sigint  | SIGINT              | SIGINT, once                       | 130                |
| sigterm | SIGTERM             | SIGTERM, once                      | 143                |
| sighup  | SIGHUP              | SIGHUP, once                       | 129                |

### Test.Scenario: process lifecycle

- stdout-closed:
  - Given the CLI's stdout is closed mid-write
  - When the next write fires
  - Then the process exits with code 0 and stderr emits no `uncaughtException` text
- sigint-forwarded:
  - Given one tracked child process and a SIGINT signal delivered to the parent
  - When the handler runs
  - Then the child receives SIGINT and the parent exits with code 130
- sigterm-forwarded:
  - Given two tracked child processes and a SIGTERM signal delivered to the parent
  - When the handler runs
  - Then every tracked child receives SIGTERM and the parent exits with code 143
- uncaught-exception-cleanup:
  - Given one tracked child process and an uncaught exception reaching the top of the call stack
  - When the handler runs
  - Then the child is killed and the parent exits with code 1
- foreground-handoff:
  - Given a signal target holding the parent's SIGINT and SIGTERM listeners
  - When a foreground handoff suspends signal handling, and then its returned restore runs
  - Then the suspension removes each foreground signal's original listeners and installs a single ignore listener, and the restore removes the ignore listener and reinstates the original listeners

### Test.Mapping: lifecycle-exit-codes

The lifecycle signal-to-exit-code mapping maps each way the CLI process ends to its exit code.

| Case               | The process ends by   | Exit code |
| ------------------ | --------------------- | --------- |
| sigint             | SIGINT                | 130       |
| sigterm            | SIGTERM               | 143       |
| epipe              | EPIPE on stdout       | 0         |
| uncaught-exception | an uncaught exception | 1         |

### Test.Mapping: validation-runner-defaults

Every production validation-step `ProcessRunner` default maps to the shared lifecycle runner exported from `src/lib/process-lifecycle/`.

| Case       | Validation step | Default `ProcessRunner`     |
| ---------- | --------------- | --------------------------- |
| eslint     | ESLint          | the shared lifecycle runner |
| typescript | TypeScript      | the shared lifecycle runner |
| knip       | Knip            | the shared lifecycle runner |
| formatting | formatting      | the shared lifecycle runner |

### Test.Property: lifecycle registry

- registry-conservation: For every interleaved sequence of child-handle add and remove operations, the registry is empty when every added handle has been removed.
- cleanup-idempotence: For every tracked child handle and every count `n >= 1`, invoking the SIGINT handler `n` times kills the child exactly once.
- spawn-registration: For every call to `lifecycleProcessRunner.spawn(...)`, the resulting child handle is added to the registry before the spawn returns.

### Test.Compliance: subprocess output

- parent-piped-output: ALWAYS: managed long-running subprocesses expose parent-piped stdout and stderr to their parent output adapters.

### Test.Scenario: real boundary

- agrees-with-real-subprocess:
  - Given one managed long-running subprocess that writes a stdout chunk and a stderr chunk, once against the in-memory file tree and the recording process runner and once as a real child process whose output adapters write files in a temporary directory on the real file system
  - When the parent output adapters collect its output
  - Then both report the same stdout chunk and the same stderr chunk

### Audit: lifecycle installation and runners

- install-first-in-cli: ALWAYS: `installLifecycle()` is the first executable statement in `src/cli.ts`, preceding any domain registration; any earlier executable statement fails.
- runner-structural-compatibility: ALWAYS: `lifecycleProcessRunner` exported from `src/lib/process-lifecycle/` satisfies the `ProcessRunner` interface; an incompatible signature fails.
- install-once-idempotent: ALWAYS: SIGINT, SIGTERM, EPIPE, and uncaughtException handlers install once per process and subsequent `installLifecycle()` calls are no-ops; double listener registration fails.
- lifecycle-module-location: ALWAYS: process-lifecycle modules live under `src/lib/process-lifecycle/` and never under `src/interfaces/`; placing process-lifecycle code under `src/interfaces/` fails.
- injected-lifecycle-runner: ALWAYS: domain runners spawning long-running subprocesses accept an injected `ProcessRunner` defaulting to `lifecycleProcessRunner`; hardcoding a spawn call fails.
- managed-subprocess-helper: ALWAYS: domain runners spawning long-running subprocesses use `spawnManagedSubprocess` rather than setting `stdio` at the call site and drain child stdout and stderr through the domain output adapter; direct `stdio` configuration on a managed spawn fails.
- spawn-registers-handle: NEVER: `lifecycleProcessRunner.spawn` returns a child handle without first adding it to the lifecycle registry; an unregistered spawn fails.
- stream-error-listener-installed: NEVER: production CLI entry writes to `process.stdout` or `process.stderr` without an `error` listener installed for EPIPE; a missing listener fails.

### Audit: supervision and isolation boundaries

- no-async-spawn-outside-lifecycle: NEVER: production code outside `src/lib/process-lifecycle/` imports `child_process.spawn` for asynchronous child processes (synchronous `execSync` and `spawnSync` are exempt); an outside async spawn import fails.
- detached-only-in-supervision: ALWAYS: the guarded-supervision runner is the only production spawn that sets `detached: true`; any other production spawn setting `detached: true` fails.
- foreground-runner-untracked: ALWAYS: a foreground exec-handoff spawns its child through `foregroundProcessRunner` with `stdio: "inherit"` without registering it in the lifecycle registry or routing it through `spawnManagedSubprocess`; tracking or piping a foreground handoff child fails.
- foreground-signals-ignored: ALWAYS: while a foreground exec-handoff child runs, the parent suspends SIGINT and SIGTERM and exits with the child's status; leaving parent cleanup active on a foreground handoff fails.
- guarded-runner-contract: ALWAYS: a guarded supervision spawns through the guarded runner under `src/lib/process-lifecycle/` with inherited standard streams, the caller descriptor at descriptor number 3, and its own process group, outside the lifecycle registry and outside `spawnManagedSubprocess`; omitting any of these fails.
- guarded-signal-forwarding: ALWAYS: while a guarded child runs, the guarded runner suspends parent SIGINT, SIGTERM, and SIGHUP listeners through the signal suspender, forwards each received signal once to the child's process group, and on exit restores listeners, closes its copy of the descriptor, and reports exit code or 128 plus signal number; missing forwarding or cleanup fails.
- no-controlling-terminal-guarded: NEVER: a guarded command that reads the controlling terminal is treated as inside guarded supervision's contract; relying on controlling-terminal reads under guarded supervision fails.
- no-module-mocking: NEVER: `vi.mock()` or `jest.mock()` replaces the spawn primitive, the registry, the signal target, or the lifecycle runner; tests inject pure in-memory collaborators (including `testing/harnesses/process-lifecycle/lifecycle.ts` and `testing/harnesses/process-lifecycle/signal-target.ts`) and any module mock or real `process` mutation in a recording double fails.
