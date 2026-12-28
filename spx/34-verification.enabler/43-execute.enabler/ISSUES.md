# Open Issues

## The import of shard runs writes journals past the recorder

`src/commands/verification-exec/shard-bundle.ts`, behind `spx verification test import-shards`, writes the journal file and the seal marker of each imported run through the filesystem. [`spx/34-verification.enabler/43-execute.enabler/21-executor-architecture.adr.md`](spx/34-verification.enabler/43-execute.enabler/21-executor-architecture.adr.md) says that the executor reads or writes no journal storage directly and composes the recorder's lifecycle operations. The import restores runs that were recorded and sealed elsewhere and drives no runner, and no record says whether that rule covers it.

**Impact:** a change to the layout of the journal or of its seal marker has to be made in this module as well, and an audit of the executor decision can reject it.

**Settlement condition:** the decision says how a recorded run enters the store of another checkout, and the import goes through the module that owns the journal storage.
