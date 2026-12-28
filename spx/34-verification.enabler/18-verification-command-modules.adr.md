# Verification Command Modules

CONSTRAINS the code behind every command path of the `spx verification` family: the paths a caller drives, the paths spx drives, and the inspection of a verification input
TO one Commander descriptor at `src/interfaces/cli/verify.ts` over command modules that keep recording a run apart from driving a verifier
SO THAT a new command path joins the family through one registration site, and a run is recorded by the same module whichever party drives it

## Verification

### Audit: command family

- one-descriptor: ALWAYS: `src/interfaces/cli/verify.ts` holds the Commander registration and the process-boundary parsing of every command path under `spx verification`, and imports command handlers rather than domain internals.
- no-second-descriptor: NEVER: a second Commander descriptor registers a command path under `spx verification`; a command module that drives a verifier exposes its command paths through the family's one descriptor.
- driver-apart-from-recorder: ALWAYS: a module that drives a verifier is a command module of its own beside `src/commands/verify/`, and records its run through the lifecycle operations of that module.
