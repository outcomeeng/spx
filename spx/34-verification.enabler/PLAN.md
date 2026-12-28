# Plan: verification domain

> Reconcile against `spx/PLAN.md`, `spx/spx.spec.md`, `spx/34-verification.enabler/verification.md`, and the affected child specs and decisions first. This note is coordination, not product truth.

## Program: test verification recording and claim

### Delivered

`test` is a verification type of its own. `spx verification test run` drives Vitest through the executor of `spx/34-verification.enabler/43-execute.enabler`, the reporter of `spx/41-test.enabler/21-typescript-test.enabler` streams each module and each failing case into the run journal, and `spx spec status --update` folds the sealed runs into the claim and executes nothing. The command path stands in `spx/60-surfaces.enabler/21-cli-surface.enabler/21-verification.enabler/21-execute-run.enabler`. [`spx/34-verification.enabler/18-verification-command-modules.adr.md`](spx/34-verification.enabler/18-verification-command-modules.adr.md) gives the whole command family to one descriptor, and [`spx/34-verification.enabler/32-verify.enabler/17-drive-mode.adr.md`](spx/34-verification.enabler/32-verify.enabler/17-drive-mode.adr.md) decides what an unsealed run advertises that spx drove.

### Boundaries that hold for the open work

- **Who drives a run is independent of who judges it.** `spx verification <type> run` is the slot for every type spx executes, and [`spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md`](spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md) reserves the same slot for an agentic type that spx drives through an agent harness. Nothing fills it today: [`spx/34-verification.enabler/43-execute.enabler/execute.md`](spx/34-verification.enabler/43-execute.enabler/execute.md) and [`spx/34-verification.enabler/43-execute.enabler/21-executor-architecture.adr.md`](spx/34-verification.enabler/43-execute.enabler/21-executor-architecture.adr.md) forbid the executor to drive a verification agent, so both rules have to change before `spx verification audit run` can be built.
- **A type has one name, and it is a noun.** The token in `VERIFY_VERIFICATION_TYPE` is the token of the command path: `validation` and `evaluation`, never `validate` and `eval`.
- **Every type records scope, findings, and a terminal event in the run journal.** Whether an adapter streams them one by one or appends them at the end is a property of the adapter.
- **Path operands stay positional**, per [`spx/29-verification-path-scope.pdr.md`](spx/29-verification-path-scope.pdr.md).

### Open work

1. **The types `validation` and `evaluation`.** Neither stands in `VERIFY_VERIFICATION_TYPE` (`src/domains/verify/verify.ts`), and neither has a command path. Each registers its scope, finding, and terminal validators and its runner with the executor.
2. **Retirement of `spx test` and `spx validation`.** [`spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md`](spx/60-surfaces.enabler/21-cli-surface.enabler/13-verify-command-surface.pdr.md) puts every verification activity under `spx verification`, and both are still top-level commands. Neither retires before a per-reference **equivalence test** shows, over a fixture corpus, that the executor's outcomes match those of the command it replaces.
3. **`TestRunState`.** Once `spx test` retires, the per-group recording of `spx/41-test.enabler/43-last-run-evidence.enabler` goes. Until then [`spx/41-test.enabler/43-last-run-evidence.enabler/11-last-run-file.adr.md`](spx/41-test.enabler/43-last-run-evidence.enabler/11-last-run-file.adr.md) keeps `.spx/worktree/test/runs/` for it.
4. **Python.** The pytest adapter records no run in the journal. It takes a reporter of its own, registered through `src/test/registry.ts` as [`spx/19-language-registration.adr.md`](spx/19-language-registration.adr.md) requires.
5. **The graph from spec to test to source.** `spx/25-outcomeeng.enabler/31-spec-tree.enabler/21-graph.enabler` is to replace the TypeScript import closure that finds the tests of a changed file, and to tell from the source which results are stale.
6. **A run readable from elsewhere while it lasts.** A long run that spx drives is to be followed from outside the machine. `src/domains/journal/backend-selection.ts` binds the pull-request backend when a continuous-integration run targets a pull request, or when `SPX_VERIFY_BACKEND` names it. The executor chooses no backend of its own: its recorder operations call the `start`, append, and `finish` commands of a caller-driven run, and those resolve the backend. That was read in the code; no run that spx drives was observed under continuous integration.

### Question for the owner of the status file

An earlier version of this plan gave `spx.status.json` a state written by hand, `declared` or `specified`, so that a Node without an implementation passes CI and `spx/EXCLUDE` can go. [`spx/31-spec-domain.enabler/21-node-status.enabler/15-status-file-contract.pdr.md`](spx/31-spec-domain.enabler/21-node-status.enabler/15-status-file-contract.pdr.md) says the opposite: the claim is machine-written, and its state follows from the results. How `spx/EXCLUDE` retires is open until that decision answers it.

## Vocabulary of agent harnesses

[`spx/33-harness-environment.substrate/15-agent-harness.pdr.md`](spx/33-harness-environment.substrate/15-agent-harness.pdr.md) names the three scopes that hold agent harness state and the owner of each. A change to a spec, a command text, or a source name of this Node that says `agent`, `runtime`, or `session` names the scope it means. The run journal is evidence of verification runs, apart from agent sessions and from the session files of SPX. Command names, help text, and rendering stay under `spx/60-surfaces.enabler/21-cli-surface.enabler`.
