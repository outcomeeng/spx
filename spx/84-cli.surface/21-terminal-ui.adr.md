# Terminal User Interface Runtime

CONSTRAINS interactive terminal interfaces in spx
TO Ink rendering with raw-mode and alternate-screen terminal I/O confined to `src/interfaces/cli/`, pure selection, filter, and key-action models under `src/domains/`, terminal restoration owned by Ink on unmount and process exit under [spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md](spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md), and foreground terminal handoffs through the non-registering foreground runner, refining [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md), [spx/12-node-runtime.adr.md](spx/12-node-runtime.adr.md), and [spx/84-cli.surface/15-cli-architecture.adr.md](spx/84-cli.surface/15-cli-architecture.adr.md)
SO THAT interactive layouts verify without a real terminal, domain models remain renderer-agnostic, signals restore the terminal without coupling process lifecycle to Ink, and foreground handoffs let the operator drive the child directly

## Verification

### Audit: interactive terminal architecture

- ink-in-cli-interface: ALWAYS: interactive terminal interfaces render through Ink, and the component tree together with all raw-mode and alternate-screen terminal I/O lives under `src/interfaces/cli/` per [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md).
- pure-domain-model: ALWAYS: the selection, filter, and key-action model is pure computation under `src/domains/`, accepting candidate sets and key events as parameters and returning the next state with no React, Ink, or terminal import.
- ink-restores-terminal: ALWAYS: an Ink application exits raw mode and the alternate screen on unmount and on the process `exit` event, so a SIGINT or SIGTERM handled under [spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md](spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md) restores the terminal by exiting the process, with no Ink-specific teardown in the process-lifecycle module.
- injected-ink-streams: ALWAYS: an Ink application receives its input stream, output stream, and exit callback through injected props or render options so the component tree verifies through `ink-testing-library` over a string buffer.
- no-ink-in-domains: NEVER: a module under `src/domains/` imports React, Ink, or a terminal API.
- refuse-non-tty: NEVER: an interactive Ink interface renders when its output or input stream is not a TTY; a non-interactive context refuses rather than rendering to a non-terminal stream.
- foreground-handoff-unmounts-ink: ALWAYS: an interface that hands the terminal to a foreground child unmounts Ink first, then spawns the child with inherited standard streams through the injected non-registering foreground runner of [spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md](spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md), suspends SIGINT and SIGTERM while the child runs, and exits with the child's status, with the command resolved by a pure builder under `src/domains/`.
- no-direct-or-tracked-handoff-spawn: NEVER: a terminal handoff spawns its child through a direct `child_process` API, through the lifecycle-registering runner, or through the piped managed-subprocess helper of [spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md](spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md).
- no-module-mocking: NEVER: `vi.mock()` or `jest.mock()` stands in for Ink, the terminal, or the input stream; the model verifies as a pure function and the component tree through `ink-testing-library`'s real render.
