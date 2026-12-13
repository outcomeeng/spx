# Agent Session Resume

CONSTRAINS coding-agent session resume discovery, bounded transcript inspection, duration parsing, picker presentation, and native launch handoff
TO a pure domain capability over one static, typed adapter registry driven by the coding-agent harness substrates under [spx/33-harness-environment.substrate/harness-environment.spec.md](spx/33-harness-environment.substrate/harness-environment.spec.md) with injected filesystem, clock, agent-directory, and worktree-root dependencies, keeping Commander options, `parse-duration-ms` parsing, TTY checks, Ink picker rendering, and foreground handoff inside `src/interfaces/cli/` per [spx/13-cli.enabler/21-terminal-ui.adr.md](spx/13-cli.enabler/21-terminal-ui.adr.md)
SO THAT adding or removing a harness driver changes only its harness module and registry entry, discovery stays bounded by fixed head and tail windows with one worktree-root resolution per invocation, and every format stays verifiable in isolation without touching developer homes or shelling out to an external scanner

## Test.Compliance: bounded discovery and scope contracts

- deterministic-candidate-ordering: ALWAYS: candidate eligibility and ordering are deterministic for the same discovered transcript rows, known transcript activity timestamps, current time, active scope, and activity window.
- driver-owned-launch-mapping: ALWAYS: each launch command is derived solely by the candidate's registered harness adapter from its session id, source path, and resolved working directory.
- bounded-head-tail-reads: ALWAYS: transcript reads and worktree resolution are bounded by the recent-session file set and fixed metadata-head and activity-tail byte windows, never by whole-transcript size; a record-consuming scope reads each recent candidate's bounded tail only for an adapter that declares a working-directory record reader, and skips the tail read for an out-of-scope candidate of every other adapter-scope combination.
- record-reader-worktree-scope: ALWAYS: where a harness adapter declares a working-directory record reader, worktree-scope classification includes a candidate when its opening working directory or any bounded-window working-directory record resolves inside the invocation worktree root, and the resolved working directory is the newest in-scope record with opening metadata as fallback; a branch-scoped candidate's resolved working directory is its opening recorded working directory.
- no-reads-past-fixed-windows: NEVER: working-directory record identification reads transcript bytes beyond the fixed metadata-head and activity-tail windows discovery already reads for candidate identity and activity.

## Audit: resume adapter architecture

- injected-domain-dependencies: ALWAYS: agent session discovery accepts filesystem, clock, agent-directory, and worktree-root dependencies through explicit parameters rather than reading the developer environment directly from pure domain code.
- static-typed-adapter-registry: ALWAYS: resume discovery enumerates supported harness adapters through one explicit, statically enumerable typed registry emitting one uniform candidate shape, without dynamic filesystem or package scanning.
- scope-filtered-adapters: ALWAYS: each resume adapter declares its supported scopes, and discovery filters unsupported adapters before invoking their session-store collectors; branch scope never invents branch identity for an adapter whose transcript metadata omits it.
- driver-owned-store-and-launch: ALWAYS: each harness adapter owns its session-store environment precedence (honoring agent home before user-scope fallback per [spx/33-harness-environment.substrate/15-agent-harness.pdr.md](spx/33-harness-environment.substrate/15-agent-harness.pdr.md)), transcript head parsing, optional working-directory record reader, interactive/top-level eligibility rules, and native foreground launch mapping.
- cli-boundary-duration-and-ui: ALWAYS: the CLI descriptor parses `--since <duration>` through `parse-duration-ms`, rejects absent, non-positive, non-finite, or unsafe values, passes only safe-integer milliseconds into command and domain layers, and owns Commander options, TTY checks, Ink rendering, and foreground process handoff under `src/interfaces/cli/`.
- no-domain-duration-or-scanner: NEVER: pure resume domain code implements duration-string grammar, receives raw duration text, or shells out to an external file-scanning binary.
- no-module-replacement-in-tests: NEVER: tests for resume discovery replace injected filesystem, clock, agent-directory, worktree-root, picker, or foreground-launch dependencies through framework-level module replacement.
- no-handoff-session-io: NEVER: agent session discovery reads or writes `.spx/sessions/`; SPX handoff sessions remain under `spx/36-session.enabler`.
- no-harness-named: NEVER: this ADR names a concrete coding-agent harness, agent id, CLI binary, or harness-specific environment variable.
