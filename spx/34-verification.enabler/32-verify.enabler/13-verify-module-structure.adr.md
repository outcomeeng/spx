# Verify Module Structure

CONSTRAINS the modules that record, project, and render a verification run: `src/domains/verify/` and `src/commands/verify/`
TO pure rules in the domain and orchestration through injected ports in the commands, registries that dispatch by scope type and by verification type, and one sequential driver per run whose status folds from its event history
SO THAT a new verification type adds registry entries, a producer learns which field or requirement refused its evidence, and every reader of a run projects the same state from the same events

## Verification

### Test.Compliance: refusal reasons

- evidence-refusal-reason: ALWAYS: a scope or finding evidence validator returns the validated value or a refusal whose reason names the failing payload field path or the unmet requirement.
- terminal-refusal-reason: ALWAYS: a terminal metadata validator returns the validated value, or a refusal that carries the refusal class the command layer branches on and a reason naming the unmet terminal requirement.
- refusal-reason-reported: ALWAYS: the diagnostic the command layer reports for refused evidence includes the validator's reason.

### Audit: module boundaries

- pure-domain-rules: ALWAYS: the rules on verification type, scope type, evidence payload, terminal status, lifecycle legality, evidence validation, idempotency, and projection live in `src/domains/verify/` as pure functions.
- domain-without-access: NEVER: a module under `src/domains/verify/` accesses the filesystem, a git process, a process global, journal storage, or verification-context storage.
- domain-imports: NEVER: a module under `src/domains/verify/` imports from `src/commands/verify/` or `src/interfaces/cli/`, or imports a storage adapter of `src/domains/journal/` or `src/domains/verification-context/`.
- injected-ports: ALWAYS: `src/commands/verify/` consumes verification-context and journal capabilities, the creation of a context and the journal operations included, through injected ports.
- no-backend-construction: NEVER: a module under `src/commands/verify/` directly constructs a backend transport, a GitHub, artifact, local filesystem, or standard-output backend included; the journal substrate binds the backend.
- no-command-registration: NEVER: a module under `src/domains/verify/` or `src/commands/verify/` registers a Commander command path, or reads or writes standard input, standard output, standard error, or the process exit; the one descriptor of the family does, per [`spx/34-verification.enabler/18-verification-command-modules.adr.md`](spx/34-verification.enabler/18-verification-command-modules.adr.md).
- no-verifier-execution: NEVER: a module under `src/domains/verify/` or `src/commands/verify/` executes a verifier, or spawns, configures, or selects a verification agent; a module that drives a verifier is a command module of its own that the family's descriptor wires, per [`spx/34-verification.enabler/18-verification-command-modules.adr.md`](spx/34-verification.enabler/18-verification-command-modules.adr.md).

### Audit: scope resolution

- scope-resolver-registry: ALWAYS: each supported scope type has exactly one entry in one closed resolver registry; the entry canonicalizes the selector, constructs the verification-context subject, and produces the `resolvedScope` projection, and `start` and every existing-run operation dispatch through that registry without branching on a scope-type name.
- pure-file-scope: ALWAYS: the file-scope resolver validates and normalizes a product-relative path without filesystem or git access, so a nonexistent or untracked file identity remains a valid verification subject.
- recorded-selector-authority: ALWAYS: a present recorded-input sidecar is authoritative for the selector of every existing-run operation, a repeated `finish`, `status`, and `render` included: a conflicting selector is refused before projection, and a missing or unreadable sidecar of a terminal run does not block its projection.

### Audit: evidence validation

- validator-registry: ALWAYS: scope, finding, and terminal metadata validation dispatch through one statically typed, explicitly enumerated registry keyed by verification type and evidence kind; neither `src/domains/verify/` nor `src/commands/verify/` branches on a verification-type name to select a validator, and a new verification type adds registry entries and changes no dispatch.
- validator-inputs: ALWAYS: an evidence validator receives the canonical run selector and the already recorded evidence prefix as typed parameters, and reads no storage.
- single-validation-source: NEVER: two parallel implementations validate one payload schema; the reasoned result and every value-narrowing view derive from one validation source.
- terminal-status-vocabulary: ALWAYS: `src/domains/verify/` validates a terminal status against the journal terminal-status vocabulary as a pure function before `finish` records terminal completion or seals the run.
- type-terminal-validation: ALWAYS: the terminal validation of a verification type refuses a terminal status outside that type's vocabulary, and a terminal status or terminal metadata that conflicts with the run evidence, before `finish` records terminal completion or seals the run.

### Audit: run history

- sequential-driver: ALWAYS: one sequential driver appends to and finishes a run, and concurrency is separate runs; the check-then-act rules on idempotency and on the evidence prefix rest on that driver, while the journal beneath allocates sequences among concurrent appenders.
- idempotent-append: ALWAYS: an append reads the run's event history first and returns the existing sequence for a repeated idempotency key of the same append kind, so `scope add` and `finding add` never satisfy each other's idempotency check when a caller uses one key for both.
- status-fold: ALWAYS: a pure function folds the run's sealed state, terminal status, authoritative finding count, last journal sequence, terminal metadata, and next legal lifecycle actions from the run's event history, never from the journal run-state schema.
- finish-order: ALWAYS: `finish` appends the verify-owned terminal-completion event and then seals the run journal, both through injected journal ports, and a repeated `finish` returns the existing terminal projection and appends no event, a second terminal-completion event included.
- terminal-event-closes-run: ALWAYS: an append to a run that carries a terminal-completion event is refused, whether or not the journal's seal marker is written.
- read-only-projections: NEVER: `status` or `render` appends a journal event or seals a run; each projects the run from the event history it reads through the injected journal port.
