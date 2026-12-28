# Open Issues

## The import of shard runs writes journals past the store that owns them

`src/commands/verification-exec/shard-bundle.ts`, behind `spx verification test import-shards`, writes the journal file, the creation marker, and the seal marker of each imported run through the filesystem. `execute.md` of this Node and `execute-run.md` of `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-execute-run.enabler` say that the import restores them through the appendable-journal-store contract. The module takes only the paths of the two markers from that store. [`spx/34-verification.enabler/43-execute.enabler/21-executor-architecture.adr.md`](spx/34-verification.enabler/43-execute.enabler/21-executor-architecture.adr.md) says that the executor reads or writes no journal storage directly, and does not mention the import.

**Impact:** a change to how the store lays out a run or marks its seal has to be made in this module as well, and an audit of the executor decision can reject it.

**Settlement condition:** the store offers an operation that takes in a recorded run with its markers, the import uses it, and the decision names the import.
