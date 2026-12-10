# Journal

PROVIDES the `spx journal` command — the verbs `open`, `append`, `read --from <cursor>`, `seal`, `render`, `list`, and `read-set` over the agent-run-journal contract of `spx/15-agent-run-journal.enabler`, binding the backend at the edge from the environment, folding a run's terminal projection from its event history, and inspecting persisted run scopes without treating the caller-supplied `<type>` segment as product vocabulary
SO THAT the agentic verification skills an agent runs
CAN open a changeset-scoped run, append one event per significant step, read the event history from a cursor, seal the run at terminal completion, render a projection, discover runs by opaque type, branch scope, sealed state, terminal state, and recency, and read the sealed run set for a `(branch-slug, type)` scope — persisting every event to the run journal as the source of truth and streaming each event to the environment-bound surface, standard output by default or the pull-request comment under continuous integration — without naming the backend or carrying a verification-type vocabulary

## Assertions

### Scenarios

- Given a run scope whose branch and product root resolve from the git environment and whose backend binds local, when the `spx journal` commands `open`, `append`, `read --from <cursor>`, `seal`, and `render` run in sequence, then `open` reports a run token, `append` persists and streams each event, `read` returns the events at or after the cursor, `seal` closes the run, and `render` projects the event prefix ([test](tests/journal-cli.scenario.l1.test.ts))
- Given the journal domain in the CLI registry, when it registers with the program, then the `journal` command exposes exactly the `open`, `append`, `read`, `seal`, `render`, `list`, and `read-set` verbs ([test](tests/journal-cli-registry.scenario.l1.test.ts))
- Given a run scope whose backend binds github-pr and whose pull-request number resolves from the git environment, when the `spx journal` `open` and `append` commands run in sequence, then `append` streams a rendered projection containing the appended event to the run's pull-request comment identified by the run's marker ([test](tests/github-cli.scenario.l1.test.ts))
- Given a run scope whose backend binds github-pr and whose pull request has prior runs of the same verification type restored into the workflow staging directory, when `spx journal open` runs, then it hydrates each prior run into the runs directory and reports the run's per-run artifact name for the verification workflow's upload step ([test](tests/github-cli.scenario.l1.test.ts))
- Given persisted runs across branch scopes and opaque type scopes, when `spx journal list` runs with optional type, branch-scope, sealed-state, terminal-state, and limit filters, then it reports at most the requested number of matching run metadata ordered by recency without requiring the caller to locate `.spx/branch/<branch-slug>/<type>/runs/` paths ([test](tests/journal-inspection.scenario.l1.test.ts))
- Given a run selected from `spx journal list` whose branch slug differs from the current branch scope, when `spx journal read` or `spx journal render` receives that `--branch-slug`, then it reads or renders the selected run from its listed scope ([test](tests/journal-inspection.scenario.l1.test.ts))
- Given a unique run token persisted under a branch scope that differs from the current branch scope, when `spx journal read` or `spx journal render` receives that run token without `--branch-slug`, then it resolves the run across branch scopes and reads or renders the persisted run from its stored scope ([test](tests/journal-inspection.scenario.l1.test.ts))
- Given a `(branch-slug, type)` scope containing sealed and unsealed runs, when `spx journal read-set` runs for that scope with optional run and event limits, then it returns at most the requested number of sealed runs in deterministic oldest-first order with each run's token, metadata, and bounded event history, leaving cross-run resolved/reopened classification to the caller ([test](tests/journal-inspection.scenario.l1.test.ts))
- Given two runs opened in the same millisecond and sealed in reverse creation order, when `spx journal list` and `spx journal read-set` inspect their scope, then both preserve run creation order ahead of the run-token tie-breaker ([test](tests/journal-seal-ordering.scenario.l1.test.ts))

### Mappings

- Environment maps to backend: an unset `SPX_VERIFY_BACKEND` outside continuous integration, or `SPX_VERIFY_BACKEND=local`, selects the local backend; a continuous-integration GitHub pull-request environment, or `SPX_VERIFY_BACKEND=github-pr`, selects the GitHub pull-request backend; an unrecognized value is rejected naming the value and the registered backends ([test](tests/backend-selection.mapping.l1.test.ts))
- Each verb maps to its agent-run-journal contract operation — `open` to a new sealed-on-terminal stream, `append` to a sequenced event, `read --from <cursor>` to the events at or after the cursor, `seal` to a terminal seal, `render` to a projection of the event prefix, `list` to run-scope discovery, and `read-set` to the sealed run journals under one branch/type scope ([test](tests/journal-verbs.mapping.l1.test.ts))
- GitHub event name maps to pull-request context: the `pull_request` event marks the run as a continuous-integration pull request whose number resolves from `GITHUB_REF`, and any other event name — including `pull_request_target`, whose `GITHUB_REF` is the base branch ref — does not ([test](tests/journal-environment.mapping.l1.test.ts))
- The CLI reads the process environment into the journal environment snapshot: a truthy `CI` value (`1` or `true`, case-insensitive) marks continuous integration and any other value does not, `SPX_VERIFY_BACKEND` sets the backend override, and `SPX_VERIFY_BRANCH` sets the branch override ([test](tests/journal-environment.mapping.l1.test.ts))

### Properties

- A run's local persistence path is `.spx/branch/<branch-slug>/<type>/runs/run-<run-token>.jsonl` at the Git common-dir product root, with `<branch-slug>` from the state-store slug of `SPX_VERIFY_BRANCH` or the current branch and `<type>` the caller-supplied opaque scope segment ([test](tests/run-scope.property.l1.test.ts))
- Run-scope discovery enumerates only state-store run files under `.spx/branch/<branch-slug>/<type>/runs/` and is deterministic for the same product directory, branch-scope filter, type filter, state filter, terminal-state filter, and limit ([test](tests/run-scope.property.l1.test.ts))
- Run and event limit validation rejects every value outside the positive safe-integer domain before inspecting persisted runs ([test](tests/journal-inspection.property.l1.test.ts))
- The rendered projection is a pure function of a run's event prefix — the same events always render the same projection across backends and repeated calls ([test](tests/projection.property.l1.test.ts))

### Compliance

- ALWAYS: under the local backend, `append` both persists the event to the run journal and emits the event itself to standard output so the run is observable as it advances ([test](tests/streaming.scenario.l1.test.ts))
- ALWAYS: under the GitHub pull-request backend, `append` both persists the event to the run journal and emits the rendered event-history projection to the pull-request comment so the run is observable as it advances ([test](tests/github-pr-sink.scenario.l1.test.ts))
- ALWAYS: the `spx journal` CLI appends under the GitHub pull-request backend by streaming a rendered projection containing the appended event to the run's pull-request comment identified by the run's marker ([test](tests/github-cli.scenario.l1.test.ts))
- ALWAYS: streaming is best-effort once the event is durably appended — a streaming-emit failure does not fail the append, so a retry cannot duplicate a committed event ([test](tests/streaming.scenario.l1.test.ts))
- ALWAYS: under the local backend, a successful `append` returns an empty result because its event reaches the run's streaming surface directly, so `append` writes no separate result of its own ([test](tests/journal-cli.scenario.l1.test.ts))
- ALWAYS: under the GitHub pull-request backend, a successful `append` returns an empty result because its event reaches the run's streaming surface through the rendered projection, so `append` writes no separate result of its own ([test](tests/github-cli.scenario.l1.test.ts))
- ALWAYS: `append`, `read`, `seal`, and `render` reject a run token that `open` did not create rather than operating on a phantom empty run, so a mistyped or unopened token is distinguishable from a real empty run ([test](tests/streaming.scenario.l1.test.ts))
- ALWAYS: `append`, `read`, `seal`, and `render` reject a run whose run-file path resolves to a symbolic link rather than following it, so a symbolic link planted at the run path cannot redirect a run's reads or writes to another file ([test](tests/streaming.scenario.l1.test.ts))
- ALWAYS: the journal verbs resolve a run outside a git repository — including where git is unavailable — using a fallback branch identity rather than failing, so the channel still records the run ([test](tests/journal-cli.scenario.l1.test.ts))
- ALWAYS: when the github-pr backend cannot resolve a non-empty `GITHUB_REPOSITORY`, `append` rejects before constructing the streaming sink rather than succeeding while silently writing no pull-request comment ([test](tests/github-cli.scenario.l1.test.ts))
- ALWAYS: under the github-pr backend, `open` rejects when the pull-request number is unresolvable from the environment rather than opening a run that can neither hydrate prior runs nor be durably retained ([test](tests/github-cli.scenario.l1.test.ts))
- ALWAYS: under the github-pr backend, `open` rejects when reading the workflow-restored prior runs fails rather than opening a run over a corrupt restored set ([test](tests/github-cli.scenario.l1.test.ts))
- ALWAYS: the terminal projection folds from the run's event history — branch and target scope, participant identifiers, base and head identifiers, config digest, timestamps, output paths, and a terminal status of `approved`, `rejected`, `failed`, or `interrupted` — never from a bespoke end-of-run record ([test](tests/run-state.compliance.l1.test.ts))
- ALWAYS: a run is terminal evidence only when its journal is sealed and holds a terminal-completion event recognized by the namespace-agnostic `.journal.run.completed` event-type suffix; an unsealed run folds to incomplete, and `list` derives the same terminal state as `render` for non-default completion namespaces ([test](tests/run-state.compliance.l1.test.ts), [test](tests/run-state-namespace.compliance.l1.test.ts), [test](tests/journal-inspection-namespace.scenario.l1.test.ts))
- ALWAYS: `list` and `read-set` treat `<type>` as an opaque filter and scope segment; they do not validate, branch on, or classify names such as `review`, `audit`, or `audit-typescript` ([test](tests/journal-inspection.compliance.l1.test.ts))
- ALWAYS: `append` rejects an event input missing a required CloudEvents input field, and `read` rejects a cursor that is not a whole non-negative integer, before touching the run — a malformed request reports an error rather than a success whose event never reads back ([test](tests/journal-cli.scenario.l1.test.ts))
- NEVER: the journal command references a verification-type name (`audit`, `review`) — the run is scoped by the opaque `<type>` segment alone ([audit])
- NEVER: a verb argument or flag selects the backend — backend binding is resolved once from the environment ([audit])

### Test.Scenario: real boundary

- agrees-with-real-repository:
  - Given a run scope that binds the local backend, once in the in-memory file system with scripted git answers and once in a temporary git repository, where a second run file is a symbolic link to a file outside the repository
  - When `open`, `append`, `read --from 0`, `seal`, and `render` run in sequence in each, and `append` then names the linked run in the repository
  - Then both read and render exactly the appended event, and the linked run is rejected and the file it names unchanged
