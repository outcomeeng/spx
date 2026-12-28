---
type: Decision Rationale
description: Why the verify modules divide the work as they do, moved from the rationale of the module structure ADR.
generated: { at: 2026-12-28T04:00:00Z }
---

# Verify module structure

This entry holds the basis of [`spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md`](spx/34-verification.enabler/32-verify.enabler/13-verify-module-structure.adr.md) and of the rules on the command family in [`spx/34-verification.enabler/18-verification-command-modules.adr.md`](spx/34-verification.enabler/18-verification-command-modules.adr.md).

## Layers

The lifecycle of a verification run has rules of its own that the raw journal channel does not know: the verification types, the mapping of scopes, the evidence payloads, the terminal statuses, the legal order of operations, and appends that repeat without effect. Pure functions in `src/domains/verify/` let the public interface apply them without files, processes, or a backend, while the command layer composes the capabilities of the verification context and the journal.

One Commander descriptor holds the whole family because the composition root registers each command domain at the root program, so a second descriptor has no `verification` command to attach to.

## Scope resolution

`start` and every operation on an existing run use the same resolver, so the creation of the context, the address in the journal, the diagnostics, and the comparison of selectors cannot disagree. Changeset resolution derives refs and changed paths through injected git capabilities. File resolution is pure path normalization: it accepts a safe product-relative file identity and asks neither the filesystem nor git.

## Evidence validation

A registry keyed by verification type and evidence kind lets a new verification type register its validators without an edit to the dispatch. [`spx/14-cli-composition.adr.md`](spx/14-cli-composition.adr.md) and [`spx/19-language-registration.adr.md`](spx/19-language-registration.adr.md) apply the same static registration to command domains and to languages. Each validation input carries the run selector and the evidence recorded so far, so a type can bind evidence to the selected subject and enforce the order of appends without reading storage.

A bare refusal turns every malformed payload into one diagnostic, and a producer cannot tell a missing identity field from an incompatible kind or a unit out of order. The validator holds the exact check that failed, so naming it costs nothing and spares every producer a loop of guesses. The narrowed views a consumer needs, such as a projection fold or a run-set adapter, derive from the same validation source, because the checks of a second implementation could drift.

## One driver per run

The party that starts a run drives its appends and its completion, in order. The recorder reads the event history before it appends, to return the existing sequence for a repeated key and to check evidence against the recorded prefix. Those checks hold because one driver acts at a time, so the command layer needs no atomic deduplication in storage. Concurrent work is separate runs, each with its own token. The journal beneath admits concurrent appenders to one stream and allocates their sequences, per [`spx/15-agent-run-journal.enabler/21-event-sourced-journal.adr.md`](spx/15-agent-run-journal.enabler/21-event-sourced-journal.adr.md); that contract leaves the requirement of one driver with the recorder.

## Terminal completion

The status of a run is folded from its events and not read from the journal run-state schema, because a changeset verification run does not fill the identity fields that schema holds for a CI review. A `finish` counts as repeated when the run carries its terminal-completion event. A verification type may register a terminal validation that derives the allowed status from the evidence, so a mismatch is refused before the event is recorded.
