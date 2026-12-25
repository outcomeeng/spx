# Record Store

PROVIDES JSONL run/record mechanics — single-artifact run paths, run-file-name parsing, append, atomic no-overwrite publication, latest-record reads, and recency ordering of a scope's run records — per [`spx/17-state.adr.md`](spx/17-state.adr.md)
SO THAT consumers persisting local execution history within a resolved `.spx/` scope
CAN append run records, recover the latest complete record, parse a run token from a run-file name, and order runs by recency without reimplementing run-record mechanics or re-deriving the run-token format

## Assertions

### Scenarios

- Given a run token, when a single-artifact run path is built, then the path is `runs/run-{run-token}.jsonl` ([test](tests/record-store.scenario.l1.test.ts))
- Given two records appended to one JSONL file, when the latest record is read, then the second record is returned ([test](tests/jsonl-records.scenario.l1.test.ts))
- Given a parse-valid JSONL record followed by malformed and blank trailing lines, when the latest record is read, then the parse-valid record is returned ([test](tests/jsonl-records.scenario.l1.test.ts))

### Properties

- Composing a run file name from a run token and parsing the name back returns the original token; a name that is not a run file parses to nothing ([test](tests/run-record.property.l1.test.ts))
- A run token's capture-timestamp prefix, assigned when the token is composed, is recoverable from the token alone ([test](tests/run-record.property.l1.test.ts))
- Ordering run records by recency ranks them by capture timestamp, then filesystem creation time, then run token; the newest-first and oldest-first orderings are exact reverses ([test](tests/run-record.property.l1.test.ts))
- Concurrent atomic JSONL publications to one deterministic destination commit exactly one complete generated record and return `STATE_STORE_ERROR.RECORD_ALREADY_EXISTS` for every collision ([test](tests/atomic-jsonl-publication.property.l1.test.ts))

### Mappings

- An interruption before the atomic JSONL publication link maps to an absent reusable destination, while an interruption surfaced after the link maps to committed success and a complete record visible to a fresh reader ([test](tests/atomic-jsonl-publication.mapping.l1.test.ts))
- A false atomic JSONL publication guard and removal of an unpublished temporary sibling both map to `STATE_STORE_ERROR.RECORD_PUBLICATION_BLOCKED` with no deterministic destination ([test](tests/atomic-jsonl-publication.mapping.l1.test.ts))

### Compliance

- ALWAYS: temporary-file cleanup by destination prefix removes only temporary siblings owned by atomic JSONL publication and preserves deterministic destinations and non-matching files ([test](tests/atomic-jsonl-publication.compliance.l1.test.ts))
- NEVER: a run-file create writes through a candidate path that resolves to a symbolic link — the exclusive-create open fails, so a planted symlink is skipped and its target is never written through ([test](tests/run-file.compliance.l1.test.ts))

### Test.Scenario: real boundary

- [agrees-with-real-file-system](tests/record-store.scenario.l2.test.ts):
  - Given two records appended to one JSONL run file, once in the in-memory file system and once in a temporary directory on the real file system, and a symbolic link planted at the next candidate run path in that directory
  - When the latest record is read from each and the next run file is created in that directory
  - Then both reads return the second record, and the create writes nothing through the symbolic link
