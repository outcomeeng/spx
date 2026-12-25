---
id: 01a229bd-c5b7-77cc-bd4c-857ff2712328
---

# Agent Run Journal

PROVIDES an append-only event-store interface — append events under a monotonic cursor, read from a cursor, render projections by replay, and seal a run — specified independently of any storage backend, so an adapter binds the interface to a concrete store at composition time
SO THAT the typed verification-run lifecycle, journal substrate, and storage adapters under `spx/34-verification.enabler`
CAN persist each run's truth once as an event history and render it into PR comments, reports, and check summaries identically whichever backend a run uses

## Assertions

### Test.Property: event history

- [contiguous-sequence](tests/agent-run-journal.property.l1.test.ts): Appending events to a journal yields strictly increasing, contiguous sequence numbers from the journal's base
- [cursor-read](tests/agent-run-journal.property.l1.test.ts): Reading from a cursor returns exactly the events at a sequence at or above that cursor
- [identical-projection](tests/agent-run-journal.property.l1.test.ts): Rendering a projection over an event prefix is identical across every adapter and across repeated calls
- [stable-sequence-identity](tests/agent-run-journal.property.l1.test.ts): An event's sequence number identifies it identically across backends, restarts, and re-run attempts
- [append-only](tests/agent-run-journal-append-only.property.l1.test.ts): After every append, the prior history is an unchanged prefix of the new history and the appended event is its only addition — a persisted event is never mutated or removed
- [concurrent-appends](tests/agent-run-journal-concurrency.property.l1.test.ts): Across overlapping appends through independent journal instances bound to one shared run history, no two persisted events carry the same sequence number, the persisted sequences are contiguous from the journal's base, and every append returns the event it persisted without surfacing `JOURNAL_ERROR.SEQ_CONSUMED`

### Test.Conformance: events

- [cloudevents-conformance](tests/agent-run-journal.conformance.l1.test.ts): Each appended event conforms to [the journal event schema](contracts/journal-event.schema.json), validated as JSON Schema draft 2020-12 with formats asserted, which holds the CloudEvents attribute set and the journal stream extensions

### Audit: corrections and event types

- correction-appended: ALWAYS: a correction to a persisted event is a later appended event referencing the original, never a mutation of it
- namespace-declared-once: ALWAYS: journal run and verify event types compose their CloudEvents `type` from the single `runtime` descriptor `eventNamespace` default declaration rather than each restating the namespace root

### Test.Compliance: append guards

- [sealed-append-fails](tests/agent-run-journal.compliance.l1.test.ts): NEVER: an append to a sealed journal succeeds
- [consumed-sequence-kept](tests/agent-run-journal.compliance.l1.test.ts): NEVER: a write to an already-consumed sequence number overwrites the persisted event
- [collision-retry](tests/agent-run-journal-concurrency.compliance.l1.test.ts): NEVER: an append that observes `JOURNAL_ERROR.SEQ_CONSUMED` retries at a sequence the refreshed history already holds; a collision observed after the journal was sealed fails with `JOURNAL_ERROR.SEALED`, and while the journal is unsealed a collision whose refreshed history has not grown since the colliding attempt fails with `JOURNAL_ERROR.SEQ_CONSUMED`

### Test.Compliance: runtime config

- [event-namespace-default](tests/runtime-config.compliance.l1.test.ts): ALWAYS: the `runtime` config descriptor resolves an absent `eventNamespace` to its declared default and rejects a blank or non-string override

### Test.Scenario: real boundary

- [agrees-with-real-file-system](tests/agent-run-journal.scenario.l2.test.ts):
  - Given one journal run appended to and sealed, once against the in-memory file tree and once in a temporary directory on the real file system
  - When each history is read from the journal's base
  - Then both hold the same events, and each event conforms to the journal event schema
- [contract-matches-cloudevents](tests/agent-run-journal.scenario.l2.test.ts):
  - Given the journal event schema and the CloudEvents v1.0.2 event schema captured from the `cloudevents/spec` release, each read from the real file system
  - When the core attributes of the journal event schema are compared with the captured schema
  - Then each attribute the captured schema requires is required with the same type, and every other attribute of the journal event schema is one the captured schema declares, with a type it allows, or `data`, or a stream extension whose name follows the captured attribute-naming rule
