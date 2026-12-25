---
id: 01a229bd-c5a8-78b7-82a0-7649a7fafa1b
---

# CLI

PROVIDES the SPX command-line interface boundary — sanitization of user-supplied bytes for diagnostic echo, a package-script invocation contract that distinguishes development sources from published distributions, process-lifecycle handling that forwards termination signals to spawned children and exits cleanly under pipe-close, and a guarded supervision that runs one child in its own process group with an inherited lock descriptor and forwards termination signals to that group
SO THAT every domain handler that echoes user input back to a terminal, every consumer of `package.json` scripts, every long-running subprocess spawned during a CLI invocation, and every command that holds a descriptor open across a supervised child
CAN render diagnostics with no unprintable bytes and bounded length, CAN invoke the CLI through `tsx src/cli.ts` in development and `node bin/spx.js` after `pnpm run build`, and CAN trust that closing stdout, sending SIGINT, sending SIGTERM, or hitting an uncaught exception terminates every spawned child before the parent exits, and CAN hand a caller-supplied descriptor to a supervised child that keeps its own process group and reports its exit status

## Assertions

### Test.Scenario: guarded supervision

- [exit-code-reported](tests/guarded-supervision.scenario.l1.test.ts):
  - Given a guarded supervision of a child that exits with code 3
  - When the child exits
  - Then the runner reports 3, and the child's standard output and standard error reach the parent's streams unchanged
- [descriptor-inherited](tests/guarded-supervision.scenario.l1.test.ts):
  - Given a guarded supervision with a caller-supplied open descriptor
  - When the child runs
  - Then the child holds an open copy of that descriptor at the reserved descriptor number and leads its own process group
- [supervision-cleanup](tests/guarded-supervision.scenario.l1.test.ts):
  - Given a guarded supervision
  - When the child exits
  - Then the supervisor's copy of the descriptor is closed, the parent's SIGINT, SIGTERM, and SIGHUP listeners are restored, and the lifecycle registry never held the child

### Test.Mapping: [guarded-exit-mapping](tests/guarded-supervision.mapping.l1.test.ts)

The guarded-supervision exit mapping maps how the supervised child ends to the status the runner reports.

| Case      | The child ends             | The runner reports              |
| --------- | -------------------------- | ------------------------------- |
| exit-code | with exit code `n`         | `n`                             |
| signal    | by signal `s`              | 128 plus the number of `s`      |
| neither   | with no code and no signal | a failure that never reads as 0 |

### Test.Mapping: [group-signal-forwarding](tests/guarded-supervision.mapping.l1.test.ts)

For a guarded supervision whose parent receives a termination signal, the forwarder sends that signal once to the child's process group, and the runner reports 128 plus its number for a child the signal ends.

| Case    | The parent receives | The child's process group receives | The runner reports |
| ------- | ------------------- | ---------------------------------- | ------------------ |
| sigint  | SIGINT              | SIGINT, once                       | 130                |
| sigterm | SIGTERM             | SIGTERM, once                      | 143                |
| sighup  | SIGHUP              | SIGHUP, once                       | 129                |

### Audit: guarded supervision

- detached-only-in-supervision: ALWAYS: the guarded-supervision runner is the only production spawn that sets `detached: true`

### Test.Scenario: sanitizer sentinels

- [undefined-sentinel](tests/sanitize.scenario.l1.test.ts):
  - Given the value `undefined`
  - When the sanitizer receives it
  - Then it returns `SENTINEL_UNDEFINED`
- [null-sentinel](tests/sanitize.scenario.l1.test.ts):
  - Given the value `null`
  - When the sanitizer receives it
  - Then it returns `SENTINEL_NULL`
- [empty-sentinel](tests/sanitize.scenario.l1.test.ts):
  - Given the empty string
  - When the sanitizer receives it
  - Then it returns `SENTINEL_EMPTY`
- [non-string-sentinel](tests/sanitize.scenario.l1.test.ts):
  - Given the number 42
  - When the sanitizer receives it
  - Then it returns `nonStringSentinel("number")`

### Test.Scenario: process lifecycle

- [stdout-closed](tests/lifecycle.scenario.l2.test.ts):
  - Given the CLI's stdout is closed mid-write
  - When the next write fires
  - Then the process exits with code 0 and stderr emits no `uncaughtException` text
- [sigint-forwarded](tests/lifecycle.scenario.l1.test.ts):
  - Given one tracked child process and a SIGINT signal delivered to the parent
  - When the handler runs
  - Then the child receives SIGINT and the parent exits with code 130
- [sigterm-forwarded](tests/lifecycle.scenario.l1.test.ts):
  - Given two tracked child processes and a SIGTERM signal delivered to the parent
  - When the handler runs
  - Then every tracked child receives SIGTERM and the parent exits with code 143
- [uncaught-exception-cleanup](tests/lifecycle.scenario.l1.test.ts):
  - Given one tracked child process and an uncaught exception reaching the top of the call stack
  - When the handler runs
  - Then the child is killed and the parent exits with code 1
- [foreground-handoff](tests/foreground-handoff.scenario.l1.test.ts):
  - Given a signal target holding the parent's SIGINT and SIGTERM listeners
  - When a foreground handoff suspends signal handling, and then its returned restore runs
  - Then the suspension removes each foreground signal's original listeners and installs a single ignore listener, and the restore removes the ignore listener and reinstates the original listeners

### Test.Mapping: [sanitizer-control-escape](tests/sanitize.mapping.l1.test.ts)

For every code point in `[0x00, 0x1F] ∪ {0x7F}`, the sanitizer maps a single-character input containing that code point to the string `\xNN` where `NN` is the lowercase two-digit hex of the code point.

| Case           | Code point | Output |
| -------------- | ---------- | ------ |
| nul            | `0x00`     | `\x00` |
| escape         | `0x1B`     | `\x1b` |
| unit-separator | `0x1F`     | `\x1f` |
| delete         | `0x7F`     | `\x7f` |

### Test.Mapping: [argument-control-escape](tests/sanitize.mapping.l1.test.ts)

For every code point in `[0x00, 0x1F] ∪ {0x7F}`, `escapeCliArgument` maps a single-character input containing that code point to the string `\xNN` where `NN` is the lowercase two-digit hex of the code point.

| Case           | Code point | Output |
| -------------- | ---------- | ------ |
| nul            | `0x00`     | `\x00` |
| escape         | `0x1B`     | `\x1b` |
| unit-separator | `0x1F`     | `\x1f` |
| delete         | `0x7F`     | `\x7f` |

### Test.Mapping: [lifecycle-exit-codes](tests/lifecycle.mapping.l1.test.ts)

The lifecycle signal-to-exit-code mapping maps each way the CLI process ends to its exit code.

| Case               | The process ends by   | Exit code |
| ------------------ | --------------------- | --------- |
| sigint             | SIGINT                | 130       |
| sigterm            | SIGTERM               | 143       |
| epipe              | EPIPE on stdout       | 0         |
| uncaught-exception | an uncaught exception | 1         |

### Test.Mapping: [validation-runner-defaults](tests/lifecycle.mapping.l1.test.ts)

Every production validation-step `ProcessRunner` default maps to the shared lifecycle runner exported from `src/lib/process-lifecycle/`.

| Case       | Validation step | Default `ProcessRunner`     |
| ---------- | --------------- | --------------------------- |
| eslint     | ESLint          | the shared lifecycle runner |
| typescript | TypeScript      | the shared lifecycle runner |
| knip       | Knip            | the shared lifecycle runner |
| formatting | formatting      | the shared lifecycle runner |

### Test.Property: sanitizer

- [sanitize-idempotence](tests/sanitize.property.l1.test.ts): For every input `x`, `sanitize(sanitize(x)) === sanitize(x)`
- [output-safety](tests/sanitize.property.l1.test.ts): For every input, every code point in the output is at or above the first printable byte and never DEL
- [length-bound](tests/sanitize.property.l1.test.ts): For every input, `sanitize(x).length ≤ MAX_CLI_ARGUMENT_DISPLAY_LENGTH`
- [truncation-shape](tests/sanitize.property.l1.test.ts): For every input string whose length exceeds `MAX_CLI_ARGUMENT_DISPLAY_LENGTH`, the sanitizer returns a string of exactly `MAX_CLI_ARGUMENT_DISPLAY_LENGTH` characters ending in `ELLIPSIS_TOKEN`
- [printable-preservation](tests/sanitize.property.l1.test.ts): For every non-empty input string whose length is at most `MAX_CLI_ARGUMENT_DISPLAY_LENGTH` and whose every code point is at or above the first printable byte and never DEL, the sanitizer returns the input unchanged
- [escape-only-preservation](tests/sanitize.property.l1.test.ts): For every printable input string whose length exceeds `MAX_CLI_ARGUMENT_DISPLAY_LENGTH`, `escapeCliArgument` returns the input unchanged rather than applying the sanitizer's display-length bound

### Test.Property: terminal text

- [external-segment-safety](tests/terminal-text.property.l1.test.ts): For every value composed as an external segment of terminal text, the rendered output holds no code point below the first printable byte and never DEL in that segment
- [authored-preservation](tests/terminal-text.property.l1.test.ts): For every string composed as an authored segment, the rendered output reproduces it byte-for-byte, so product-owned styling and line structure survive composition
- [composition-transparency](tests/terminal-text.property.l1.test.ts): For every already-composed segment, an enclosing composition reproduces it unchanged — an authored segment keeps its bytes and an escaped segment is never escaped twice
- [display-bound-external-token](tests/terminal-text.property.l1.test.ts): For every value composed as an external display token, the rendered segment holds no code point below the first printable byte and never DEL, is at most `MAX_CLI_ARGUMENT_DISPLAY_LENGTH` characters, and ends in `ELLIPSIS_TOKEN` when the escaped value exceeds that bound
- [serialized-document-safety](tests/terminal-text.property.l1.test.ts): For every JSON-serializable value, the rendered JSON document holds no code point below the first printable byte outside its own line structure and never DEL, and parsing it yields the value unchanged

### Test.Property: lifecycle registry

- [registry-conservation](tests/lifecycle.property.l1.test.ts): For every interleaved sequence of child-handle add and remove operations, the registry is empty when every added handle has been removed
- [cleanup-idempotence](tests/lifecycle.property.l1.test.ts): For every tracked child handle and every count `n ≥ 1`, invoking the SIGINT handler `n` times kills the child exactly once
- [spawn-registration](tests/lifecycle.property.l1.test.ts): For every call to `lifecycleProcessRunner.spawn(...)`, the resulting child handle is added to the registry before the spawn returns

### Test.Compliance: package scripts

- [dev-and-publish-scripts](tests/package-scripts.compliance.l1.test.ts): ALWAYS: development scripts invoke `tsx src/cli.ts`; publish scripts invoke `node bin/spx.js` only after `pnpm run build` produces `dist/cli.js`
- [formatting-scripts](tests/package-scripts.compliance.l1.test.ts): ALWAYS: package formatting scripts invoke `dprint fmt .` and `dprint check .`; package scripts do not invoke Prettier

### Test.Compliance: subprocess output

- [parent-piped-output](tests/lifecycle.compliance.l1.test.ts): ALWAYS: managed long-running subprocesses expose parent-piped stdout and stderr to their parent output adapters

### Test.Compliance: terminal output

- [commander-diagnostics-escaped](tests/commander-diagnostics.compliance.l1.test.ts): ALWAYS: Commander error diagnostics — the top-level program's and every subcommand Commander constructs from it — escape terminal-control bytes in the user-supplied portion echoed to stderr, while preserving Commander's own multi-line usage and help structure
- [composed-and-relayed-writes](tests/pass-through-boundary.compliance.l1.test.ts): ALWAYS: on standard output and on standard error alike, the composed-text write accepts only text carrying the escaping decisions made where its values were embedded, while the pass-through write relays a document byte-for-byte, so a control byte inside a relayed document survives and the same byte embedded in composed output is escaped
- [shared-stream-redirect](tests/pass-through-boundary.compliance.l1.test.ts): ALWAYS: on each standard stream, a caller that redirects the composed-text write receives pass-through output at the same destination unless it redirects the relay separately, because both channels write one stream
- [composed-text-not-re-escaped](tests/terminal-text.compliance.l1.test.ts): NEVER: the external-value decision or the external-token decision accepts text already composed; a value whose static type carries a `TerminalText` — the branded type, its optional shape, or a union including it — resolves to a type no composition admits, so escaping composed text a second time fails to compile, while a plain string or a caught error typed `unknown` stays admitted

### Test.Scenario: real boundary

- [agrees-with-real-subprocess](tests/lifecycle.scenario.l2.test.ts):
  - Given one managed long-running subprocess that writes a stdout chunk and a stderr chunk, once against the in-memory file tree and the recording process runner and once as a real child process whose output adapters write files in a temporary directory on the real file system
  - When the parent output adapters collect its output
  - Then both report the same stdout chunk and the same stderr chunk
