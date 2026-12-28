# Run Set Architecture

CONSTRAINS the modules that assemble and project a run set: `src/domains/verify/run-set.ts` and `src/commands/verify/run-set.ts`
TO a pure projection in the domain over typed run evidence, which the command module reads through an injected journal capability, with what differs between verification types passed in as functions
SO THAT the same runs yield the same run-set context for every consumer, and a run stays in its run set while the commits of its merge period move

## Verification

### Audit: module boundaries

- pure-run-set-rules: ALWAYS: the run-set selector, merge-period identity, finding identity, finding-group classification, coverage-gap mapping, and prior-context filtering are pure functions over typed parameters in `src/domains/verify/run-set.ts`.
- run-set-domain-imports: NEVER: `src/domains/verify/run-set.ts` imports a filesystem, git, process, journal-storage, or command-layer module.
- injected-journal-read: ALWAYS: the internal read projection in `src/commands/verify/run-set.ts` obtains persisted run evidence through injected journal read capabilities and passes typed evidence to the pure domain functions.
- typed-evidence-only: NEVER: a run-set module parses rendered pull-request comments, terminal output, or the internals of a raw journal event envelope beyond the typed evidence contracts that the verify domain owns.
- no-run-set-surface: NEVER: a run-set module holds a Commander command path, reads or writes a standard stream, or handles another concern of the process boundary; the family's one descriptor does, per [`spx/34-verification.enabler/18-verification-command-modules.adr.md`](spx/34-verification.enabler/18-verification-command-modules.adr.md), and a public command for run-set context is specified under `spx/60-surfaces.enabler/21-cli-surface.enabler`.

### Audit: run-set address

- merge-period-union: ALWAYS: merge-period identity is a closed discriminated union over backend kinds, a local merge period keyed by branch identity and a pull-request merge period keyed by provider, repository identity, and pull-request number; `src/domains/verify/run-set.ts` owns its members, and every consumer uses that one vocabulary.
- run-set-address: ALWAYS: merge-period identity, verification type, scope type, and a run-set scope key that the caller supplies and that is stable over the merge period address a run set, and every run recorded under one such address resolves to the same run set, whatever its own scope identity.
- scope-identity-as-evidence: ALWAYS: the projection keeps the scope identity of each run as evidence of that run.
- address-resolved-outside: NEVER: the run-set domain derives merge-period identity or the run-set scope key from git topology, environment reads, or the `.spx/` layout; the command layer resolves both through injected capabilities, and the domain validates them as data.

### Audit: finding identity

- identity-from-record: ALWAYS: the finding-identity key is a deterministic function of one normalized record, which holds the verification type, the stable actor or producer component where the verification type provides one, the normalized subject, the rule, and a fingerprint of the message or evidence; the keys of two findings are equal exactly when their records are equal.
- no-display-fields: NEVER: the finding-identity key reads a line number, a byte position, a provider record identifier, or a producer provenance field.

### Audit: projection

- deterministic-projection: ALWAYS: the same prior-run evidence, current-run evidence, extractor, and selector produce the identical projection.
- type-specific-parameters: ALWAYS: the identity extraction and the prior-context selection of a verification type enter the projection as typed function parameters that the consumer supplies.
- filtered-before-return: NEVER: a consumer receives unfiltered prior context and filters it downstream; the pure projection applies the prior-context selector before it returns its result.

### Audit: test boundary

- no-run-set-interception: NEVER: `vi.mock()`, `jest.mock()`, `memfs`, or module interception stands in for run evidence or a journal read under test; a test constructs typed run evidence through the public constructors of the domain and injects controlled journal reads through the ports of the command layer.
