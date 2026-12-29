---
id: 01a229bd-c5a8-78b7-82a0-7649a7fafa1b
---

# CLI

EXPOSES the command-line invocation contract, external-input sanitization, terminal-text composition, pass-through document relay, and interactive terminal runtime under [spx/84-cli.surface/15-cli-architecture.adr.md](spx/84-cli.surface/15-cli-architecture.adr.md) and [spx/84-cli.surface/21-terminal-ui.adr.md](spx/84-cli.surface/21-terminal-ui.adr.md)
TO practitioners, coding agents, continuous integration, and package-script callers
SO THAT every domain handler echoing diagnostics, streaming composed output, relaying foreign documents, or launching interactive terminal views
CAN render terminal-safe diagnostics with preserved product styling, relay foreign documents byte-for-byte on a distinct channel, and distinguish development entrypoints from built distributions

## Assertions

### Test.Scenario: sanitizer sentinels

- undefined-sentinel:
  - Given the value `undefined`
  - When the sanitizer receives it
  - Then it returns `SENTINEL_UNDEFINED`
- null-sentinel:
  - Given the value `null`
  - When the sanitizer receives it
  - Then it returns `SENTINEL_NULL`
- empty-sentinel:
  - Given the empty string
  - When the sanitizer receives it
  - Then it returns `SENTINEL_EMPTY`
- non-string-sentinel:
  - Given the number 42
  - When the sanitizer receives it
  - Then it returns `nonStringSentinel("number")`

### Test.Mapping: sanitizer-control-escape

For every code point in `[0x00, 0x1F] ∪ {0x7F}`, the sanitizer maps a single-character input containing that code point to the string `\xNN` where `NN` is the lowercase two-digit hex of the code point.

| Case           | Code point | Output |
| -------------- | ---------- | ------ |
| nul            | `0x00`     | `\x00` |
| escape         | `0x1B`     | `\x1b` |
| unit-separator | `0x1F`     | `\x1f` |
| delete         | `0x7F`     | `\x7f` |

### Test.Mapping: argument-control-escape

For every code point in `[0x00, 0x1F] ∪ {0x7F}`, `escapeCliArgument` maps a single-character input containing that code point to the string `\xNN` where `NN` is the lowercase two-digit hex of the code point.

| Case           | Code point | Output |
| -------------- | ---------- | ------ |
| nul            | `0x00`     | `\x00` |
| escape         | `0x1B`     | `\x1b` |
| unit-separator | `0x1F`     | `\x1f` |
| delete         | `0x7F`     | `\x7f` |

### Test.Property: sanitizer

- sanitize-idempotence: For every input `x`, `sanitize(sanitize(x)) === sanitize(x)`.
- output-safety: For every input, every code point in the output is at or above the first printable byte and never DEL.
- length-bound: For every input, `sanitize(x).length ≤ MAX_CLI_ARGUMENT_DISPLAY_LENGTH`.
- truncation-shape: For every input string whose length exceeds `MAX_CLI_ARGUMENT_DISPLAY_LENGTH`, the sanitizer returns a string of exactly `MAX_CLI_ARGUMENT_DISPLAY_LENGTH` characters ending in `ELLIPSIS_TOKEN`.
- printable-preservation: For every non-empty input string whose length is at most `MAX_CLI_ARGUMENT_DISPLAY_LENGTH` and whose every code point is at or above the first printable byte and never DEL, the sanitizer returns the input unchanged.
- escape-only-preservation: For every printable input string whose length exceeds `MAX_CLI_ARGUMENT_DISPLAY_LENGTH`, `escapeCliArgument` returns the input unchanged rather than applying the sanitizer's display-length bound.

### Test.Property: terminal text

- external-segment-safety: For every value composed as an external segment of terminal text, the rendered output holds no code point below the first printable byte and never DEL in that segment.
- authored-preservation: For every string composed as an authored segment, the rendered output reproduces it byte-for-byte, so product-owned styling and line structure survive composition.
- composition-transparency: For every already-composed segment, an enclosing composition reproduces it unchanged — an authored segment keeps its bytes and an escaped segment is never escaped twice.
- display-bound-external-token: For every value composed as an external display token, the rendered segment holds no code point below the first printable byte and never DEL, is at most `MAX_CLI_ARGUMENT_DISPLAY_LENGTH` characters, and ends in `ELLIPSIS_TOKEN` when the escaped value exceeds that bound.
- serialized-document-safety: For every JSON-serializable value, the rendered JSON document holds no code point below the first printable byte outside its own line structure and never DEL, and parsing it yields the value unchanged.

### Test.Compliance: package scripts

- dev-and-publish-scripts: ALWAYS: development scripts invoke `tsx src/cli.ts`; publish scripts invoke `node bin/spx.js` only after `pnpm run build` produces `dist/cli.js`.
- formatting-scripts: ALWAYS: package formatting scripts invoke `dprint fmt .` and `dprint check .`; package scripts do not invoke Prettier.

### Test.Compliance: terminal output

- commander-diagnostics-escaped: ALWAYS: Commander error diagnostics — the top-level program's and every subcommand Commander constructs from it — escape terminal-control bytes in the user-supplied portion echoed to stderr, while preserving Commander's own multi-line usage and help structure.
- composed-and-relayed-writes: ALWAYS: on standard output and on standard error alike, the composed-text write accepts only text carrying the escaping decisions made where its values were embedded, while the pass-through write relays a document byte-for-byte, so a control byte inside a relayed document survives and the same byte embedded in composed output is escaped.
- shared-stream-redirect: ALWAYS: on each standard stream, a caller that redirects the composed-text write receives pass-through output at the same destination unless it redirects the relay separately, because both channels write one stream.
- composed-text-not-re-escaped: NEVER: the external-value decision or the external-token decision accepts text already composed; a value whose static type carries a `TerminalText` — the branded type, its optional shape, or a union including it — resolves to a type no composition admits, so escaping composed text a second time fails to compile, while a plain string or a caught error typed `unknown` stays admitted.

### Audit: CLI layering

- cli-interface-location: ALWAYS: CLI command-interface modules — dispatch primitives, command descriptors, and package-script invariants — live under `src/interfaces/cli/`; placing command-interface policy elsewhere fails.
- cli-adapters-not-backends: ALWAYS: CLI-interface modules adapt invocation-host state into explicit command inputs and injected capabilities, leaving backend API mechanics, authentication, pagination, and backend subprocess command construction to the owning backend concern; owning backend transport in `src/interfaces/cli/` fails.
- shared-lib-utilities: ALWAYS: shared pure terminal-diagnostic helpers consumed by multiple interface layers live under `src/lib/` and are imported directly without compatibility re-export shims; adding a re-export shim fails.
- no-misplaced-layers: NEVER: command-interface policy lives under `src/lib/` or a compatibility re-export shim stands outside a shared utility's canonical owner; either fails.
- no-backend-transport-in-cli: NEVER: a hosted backend's transport mechanics live under `src/interfaces/cli/` merely because its production adapter uses a process, network client, or environment-bound credential; placing transport mechanics in CLI fails.

### Audit: terminal text and pass-through

- escape-at-embedding: ALWAYS: externally-originated values are escaped where embedded in a composed report through `src/lib/terminal-text/`, while documents relayed whole select the pass-through channel; skipping composition on external values fails.
- preserve-authored-bytes: ALWAYS: product-authored segments keep their bytes through composition so styling and multi-line structure survive; escaping authored segments fails.
- no-write-site-escaping: NEVER: escape an externally-originated value at the process-stream write site; write-site escaping fails.
- no-double-escaping: NEVER: escape a value twice by re-composing text a caller already composed; double-escaping fails.
- json-terminal-composition: ALWAYS: terminal-destined JSON documents serialize through the primitive's JSON composition; escaping JSON values as external segments fails.
- channel-matches-output-kind: ALWAYS: each command selects pass-through for relayed foreign documents and composed-text `TerminalText` for product-composed reports; selecting the wrong channel fails.
- provenance-at-producer: ALWAYS: a producer of product-authored text returns `TerminalText` rather than a plain string a consumer must brand; forcing callers to brand product-authored strings fails.
- no-channel-mismatch: NEVER: relay a composed product report through pass-through or compose a relayed foreign document as product speech; either fails.
- no-pass-through-flag: NEVER: express the pass-through claim as a flag or option on the composed-text write; adding a bypass parameter fails.

### Audit: interactive terminal architecture

- ink-in-cli-interface: ALWAYS: interactive terminal interfaces render through Ink with component trees and raw-mode/alternate-screen I/O under `src/interfaces/cli/` per [spx/14-cli-composition.adr.md](spx/14-cli-composition.adr.md); placing Ink components outside `src/interfaces/cli/` fails.
- pure-domain-model: ALWAYS: selection, filter, and key-action models live as pure computation under `src/domains/` with no React, Ink, or terminal import; importing renderer APIs in `src/domains/` fails.
- ink-restores-terminal: ALWAYS: Ink applications restore raw mode and the alternate screen on unmount and process `exit`, with no Ink-specific teardown in `src/lib/process-lifecycle/`; coupling lifecycle teardown to Ink fails.
- injected-ink-streams: ALWAYS: Ink applications accept input stream, output stream, and exit callback as injected props or render options for `ink-testing-library` verification; hardcoding global streams fails.
- no-ink-in-domains: NEVER: a module under `src/domains/` imports React, Ink, or a terminal API; any such import fails.
- refuse-non-tty: NEVER: an interactive Ink interface renders when stdout or stdin is not a TTY; rendering to a non-TTY stream fails.
- foreground-handoff-unmounts-ink: ALWAYS: an interface handing the terminal to a foreground child unmounts Ink first, spawns through `foregroundProcessRunner` with inherited streams, suspends SIGINT and SIGTERM, and exits with the child's status using a pure command builder under `src/domains/`; skipping unmount or building commands in the descriptor fails.
- no-direct-or-tracked-handoff-spawn: NEVER: a terminal handoff spawns through direct `child_process`, `lifecycleProcessRunner`, or `spawnManagedSubprocess`; using any of those fails.
- no-module-mocking: NEVER: `vi.mock()` or `jest.mock()` replaces Ink, the terminal, or input streams in tests; mocking renderer boundaries fails.
