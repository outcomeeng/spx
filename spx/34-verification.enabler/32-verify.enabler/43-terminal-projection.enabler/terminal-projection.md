---
id: 01a22983-cc5c-753d-8b30-cc6ce3d832bf
---

# Terminal Projection

PROVIDES terminal completion, removal of the sealed run's payload directory, type-specific terminal validation, resumable status, finding-count projection, and rendered journal projection for typed verification runs
SO THAT agents, CI jobs, and launchers
CAN close a scoped verification run with a terminal status and optional terminal metadata and inspect the run's durable state from its journal history in every checkout of the repository

## Assertions

### Test.Scenario: terminal projection

- [rejected-finish-seals](tests/verify-lifecycle.scenario.l1.test.ts):
  - Given a started run with recorded scope and findings
  - When finish records a rejected terminal status
  - Then it records terminal completion, seals the journal, and renders a terminal projection from the event history
- [render-sealed-review](tests/verify-render.scenario.l1.test.ts):
  - Given a sealed review run with terminal completion
  - When render is requested
  - Then it renders the journal projection including the authoritative finding count and the per-disposition counts — `blocking`, `debt`, `filed` — from the event history, listing `filed` findings in their own labeled section apart from `blocking` and `debt`, without appending journal events

### Test.Compliance: finish

- [terminal-status-required](tests/verify-lifecycle.compliance.l1.test.ts): ALWAYS: `finish` requires a terminal status in the journal terminal-status vocabulary before it records terminal completion or seals the journal
- [type-terminal-validation](tests/verify-lifecycle.compliance.l1.test.ts): ALWAYS: when a verification type registers terminal validation, `finish` rejects a supplied terminal status outside the type's terminal vocabulary, or a terminal status or terminal metadata that conflicts with the run evidence, before recording terminal completion or sealing the journal
- [terminal-rejection-reason](tests/verify-terminal-reason.compliance.l1.test.ts): ALWAYS: a rejected terminal completion reports the reason naming the unmet terminal requirement — the status the verification type seals with, the status the run's recorded evidence requires, or that the type accepts no terminal metadata
- [scope-type-checked](tests/verify-lifecycle.compliance.l1.test.ts): ALWAYS: `finish` rejects an unsupported scope type or a malformed changeset scope before it records terminal completion or seals the journal
- [repeated-finish](tests/verify-lifecycle.compliance.l1.test.ts): ALWAYS: a repeated `finish` returns the existing terminal projection and appends no second terminal completion event
- [repeated-finish-selector](tests/verify-lifecycle.compliance.l1.test.ts): ALWAYS: a repeated `finish` rejects a selector that conflicts with a present recorded-input sidecar before it projects a terminal run from journal history
- [second-finish-status](tests/verify-lifecycle.compliance.l1.test.ts): ALWAYS: a second `finish` with a different terminal status returns the terminal projection recorded by the first `finish` and appends no additional terminal completion event

### Test.Compliance: bound runs

- [bound-finish-reconciles](tests/verify-finish-reconcile.compliance.l1.test.ts): ALWAYS: the first `finish` of a run bound to expectations reconciles the run's final recorded evidence before it records terminal completion, and on any unaccounted, unexpected, or drifted entry records no terminal completion, seals nothing, and reports the reconciliation result `reconcile` reports, so a reconciliation an earlier evidence prefix passed authorizes no sealing
- [malformed-expectations](tests/verify-finish-malformed-context.compliance.l1.test.ts): ALWAYS: the first `finish` of a run whose run-context event carries an expectations value that is not a valid expectations document refuses the run, recording no terminal completion, sealing nothing, and naming the malformed field, while a run-context event that carries no expectations value makes the run unbound
- [bound-finish-seals](tests/verify-finish-sealing.compliance.l1.test.ts): ALWAYS: the first `finish` of a bound run that reconciles records terminal completion and seals exactly as `finish` of a run without expectations does, so a run whose recorded coverage its verification type rejects seals `rejected` rather than being refused
- [bound-repeat](tests/verify-finish-repeat.compliance.l1.test.ts): ALWAYS: a repeated `finish` of a bound run returns the recorded terminal projection without reconciling again

### Test.Compliance: status and render

- [status-render-selector](tests/verify-status.compliance.l1.test.ts): ALWAYS: `status` or `render` rejects a selector that conflicts with a present recorded-input sidecar before it projects a terminal run from journal history
- [status-report](tests/verify-status.compliance.l1.test.ts): ALWAYS: `status` reports the run token, verification type, scope type, sealed state, last journal sequence, terminal status when present, and next legal lifecycle actions
- [finding-counts](tests/verify-status.compliance.l1.test.ts): ALWAYS: `finish`, `status`, and `render` report the run token and, from the journal projection of every sealed run, audit and review alike, the finding count per disposition — `blocking`, `debt`, `filed` — with the authoritative total beside them
- [render-unsealed](tests/verify-render.compliance.l1.test.ts): ALWAYS: `render` projects an unsealed run read-only — reporting `sealed: false` with no terminal status, appending no journal event, and sealing no run
- [drive-mode-actions](tests/verify-drive-mode.compliance.l1.test.ts): ALWAYS: status and render next actions filter by the recorded drive mode, so an unsealed spx-driven run advertises no caller evidence-append action such as `scope add` or `finding add`

### Test.Mapping: [run-lookup](tests/verify-run-lookup.mapping.l1.test.ts)

A command's own branch key is the one `SPX_VERIFY_BRANCH` names, and without it the one of the branch or detached head the calling checkout stands on. For a verification type and a run token, `status` and `render` look for the run under every branch key of the run store the repository's checkouts share on one machine, whatever their own branch key is, append no journal event, and report the branch key that holds the run beside its projection. `finish`, `scope add` and `finding add` look under their own branch key alone.

| Case             | Command                              | Branch keys that hold the token                              | Outcome                                                                                |
| ---------------- | ------------------------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| own-key          | `status`, `render`                   | the command's own alone                                      | the run's projection and that key                                                      |
| other-key-sealed | `status`, `render`                   | one other, whose run is sealed                               | the run's projection and that key                                                      |
| other-key-open   | `status`, `render`                   | one other, whose run is unsealed                             | the run's projection and that key, with the next actions the run admits under that key |
| no-key           | `status`, `render`                   | none                                                         | refused, with a message that no checkout of the repository holds the token             |
| two-keys         | `status`, `render`                   | two, whether or not one is the command's own                 | refused, with a message that names both branch keys                                    |
| write-named-key  | `finish`, `scope add`, `finding add` | the one `SPX_VERIFY_BRANCH` names, other than the checkout's | carried out on the run                                                                 |
| write-from-other | `finish`, `scope add`, `finding add` | one other than the command's own                             | refused as not found, and the run's journal stays as it was                            |

### Test.Compliance: payload directory

- [payload-removed-at-seal](tests/verify-payload-removal.compliance.l1.test.ts): ALWAYS: `finish` that seals a run removes the run's payload directory, from whichever worktree it runs under the run's branch key, a `finish` that records no terminal completion removes nothing, and `render` and `input` for that run succeed
- [payload-removal-failure](tests/verify-payload-removal.compliance.l1.test.ts): ALWAYS: when removing the payload directory of a sealed run fails, `finish` leaves the run sealed, reports the terminal projection as it would without the failure, and returns a removal failure naming the directory in its result, and a later `start` removes the directory
- [run-relative-terminal-metadata](tests/verify-payload-removal.compliance.l1.test.ts): ALWAYS: `finish` whose terminal metadata a run-relative name selects reads the file of that name in the run's payload directory, and rejects a name whose path, resolved through symbolic links, lies outside that directory before recording terminal completion

### Audit: payload directory

- seal-removes-payload-directory: ALWAYS: `finish` removes the run's payload directory through the injected filesystem after it seals the run journal, removes nothing when it records no terminal completion, and returns a failed removal, naming the directory, in its result; a `finish` that removes the directory before the seal, or through any other filesystem access, fails.
- payload-directory-addressing: ALWAYS: `finish` resolves a run-relative terminal-metadata name against the run's payload directory, which it obtains from the state module's branch scope addressing under the run's opening namespace, and rejects a name whose path, resolved through symbolic links by the injected filesystem, lies outside that directory before any read; a `finish` that composes the payload directory's path itself, or reads before that check, fails.

### Test.Scenario: real boundary

- [agrees-with-real-repository](tests/terminal-projection.scenario.l2.test.ts):
  - Given one verification run started, scoped, given a finding and finished, once against the in-memory file tree and the recording git runner and once against a temporary git repository on the real file system
  - When `status` and `render` read each run
  - Then both report the same terminal status, finding counts and rendered projection, and on the real file system the sealed run's payload directory is gone
