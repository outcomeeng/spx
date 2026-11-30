# Node Status Architecture

CONSTRAINS how spx parses, classifies, reads, folds, compares and writes node status claims
TO one `src/lib/node-status/` library behind a single public surface, with an internal writer only the `spx spec status --update` orchestration reaches, an evidence provider its async factory builds after reading every claim, verification outcomes and git state through injected resolvers and an injected git runner, and a write set of git-tracked node directories
SO THAT the single-writer rule is a structural property of the boundary, the read path stays pure, and lifecycle classification is verifiable at level 1 without running a real suite

## Verification

### Test.Conformance: status file

- parse-both-shapes: ALWAYS: parsing `spx.status.json` accepts the version-1 shape and the 4.0 shape, each conforming to [spx/31-spec-domain.enabler/21-node-status.enabler/15-status-file-contract.pdr.md](15-status-file-contract.pdr.md), and reports which shape it parsed

### Test.Mapping: classification

Lifecycle classification maps persisted verification outcomes to `SPEC_TREE_NODE_STATE` values deterministically for all valid mechanism rollups.

| Case          | Persisted version-1 outcomes of the node          | State       |
| ------------- | ------------------------------------------------- | ----------- |
| no-references | no linked verification references                 | `declared`  |
| excluded      | linked references, and the node listed in EXCLUDE | `specified` |
| all-passed    | every outcome `passed`                            | `passing`   |
| any-failed    | at least one outcome `failed`                     | `failing`   |
| partial       | `passed` and `not-run` outcomes mixed             | `failing`   |
| all-not-run   | every outcome `not-run`                           | `failing`   |

### Test.Property: classification

- classification-total: Classification is total and deterministic: every combination of spec structure, EXCLUDE-membership, and persisted verification outcomes maps to exactly one `SPEC_TREE_NODE_STATE` value, and identical inputs always map to the same value.
- round-trip: Round-trip fidelity: reading a node directory the writer has populated yields the same verification outcomes and derived lifecycle state the writer recorded.

### Test.Compliance: read and write paths

- read-path-pure: ALWAYS: the read path returns `undefined` when `spx.status.json` is absent and performs no writes or verification execution when it is present
- tracked-write-set: ALWAYS: `spx spec status --update` writes `spx.status.json` only into git-tracked node directories; a node-shaped directory with no git-tracked file under it receives no written status file and any pre-existing `spx.status.json` there is removed by the stale-file sweep
- tracked-node-evidence: ALWAYS: `spx spec status --update` records a git-tracked node directory's evidence in full, including an evidence file under it that is not yet individually tracked
- structural-visibility: ALWAYS: `spx spec status` without `--update` applies no tracked filter, so a newly authored, not-yet-tracked node still appears; only the `--update` write set is restricted to git-tracked directories
- exclude-exact: ALWAYS: EXCLUDE membership matches a listed node id or the node `ref.path` after stripping the leading `spx/` root segment; membership does not cascade from an excluded ancestor to descendant nodes, which require their own listed entry

### Test.Mapping: tracked-path-query

The tracked-path query reads git-tracked paths under `productDir` through the injected git runner and yields no tracked set outside a git repository.

| Case           | `productDir`               | Tracked set                                                 |
| -------------- | -------------------------- | ----------------------------------------------------------- |
| git-repository | inside a git repository    | the git-tracked paths under it, read through the git runner |
| no-repository  | outside any git repository | none                                                        |

### Test.Property: tracked paths

- tracked-path-predicate: ALWAYS: the tracked-path predicate admits a path exactly when it is a git-tracked file or an ancestor directory of one, and admits every path when no tracked set is available

### Audit: surface

- single-surface: ALWAYS: expose the status-file parser, lifecycle classifier, reader, evidence-provider factory, and `spx spec status --update` orchestration with its verification resolver type through a single `src/lib/node-status/index.ts` public surface — consumers import the surface, not internals
- internal-writer: ALWAYS: keep the writer an internal module the `--update` orchestration alone reaches
- state-vocabulary: ALWAYS: express lifecycle values through `SPEC_TREE_NODE_STATE` — node-status declares no parallel state strings
- exclude-reader: ALWAYS: resolve EXCLUDE membership through the node-status EXCLUDE membership reader exported from `src/lib/node-status/`
- provider-factory: ALWAYS: build the evidence provider in the async factory `createNodeStatusProvider`, which closes over `productDir`, resolves each node's directory from the node entry's `id`/`ref.path`, and reads every node's `spx.status.json` and the git facts its state needs before it returns; the provider passed to `readSpecTree` answers `stateForNode` synchronously from that read, returning the derived persisted state when present and `undefined` when absent
- injected-resolvers: ALWAYS: accept per-node verification outcomes through dependency-injected resolver parameters — enables `l1` verification of classification without executing a real suite
- product-dir: ALWAYS: accept `productDir` from the caller and resolve tracked `spx/` paths under it per [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md)
- claim-comparison: ALWAYS: the public surface exposes a pure comparison over two claim sets, the committed and the regenerated, that reports each node whose state differs and each entry whose verdict or read set differs, and ignores pin commits; `spx spec status --update --check` composes it at the command edge, writing nothing, so the CI step decides its gate from that comparison

### Audit: fold and write set

- fold-over-committed: ALWAYS: the `--update` orchestration folds resolved results over the node's committed entries, reading the committed file through the library's own status reader, so an evidence reference the resolver leaves unresolved keeps its committed entry and a committed entry with a current pin and an unchanged verdict and read set stays as committed
- uncovered-test-reference: NEVER: the `--update` orchestration keeps a committed entry for a test reference no recorded run covers — the resolver distinguishes a covered-but-stale reference, whose committed entry is carried forward, from an uncovered one, which reads `not-run` with no pin; a committed eval, probe, audit or evidence entry whose pin is current stays
- injected-git-runner: ALWAYS: the `--update` orchestration accepts a dependency-injected git runner (defaulting to the production runner), resolves the tracked-path set through it, and skips a node directory git does not track — filtering at the node-directory boundary rather than per walked filesystem entry, so a tracked node's not-yet-tracked evidence stays recorded
- git-plumbing-helpers: ALWAYS: the tracked-path query and predicate are the node-status boundary's own git-plumbing helpers, governed here as the consumer that defines the tracked boundary; they read git state only through the injected git runner (`GitDependencies`), never a direct process call
- untracked-skipped: NEVER: classify or write status for a node-shaped directory that git does not track

### Audit: prohibitions

- no-module-interception: NEVER: `vi.mock()`, `jest.mock()`, or any module-interception mechanism for node-status dependencies — classification, reader, writer, and the tracked-path predicate are exercised against real temporary git repositories or an injected controlled git runner
- no-direct-git: NEVER: read git state in the node-status library through a direct `child_process` call or any path other than the injected git runner
- writer-not-exported: NEVER: export the writer from the public surface or invoke it outside the `--update` orchestration
- pure-read-path: NEVER: run tests, evals, audits, or write any file on the read path — reading persisted state is pure
- no-state-literals: NEVER: declare the four lifecycle string literals anywhere outside `SPEC_TREE_NODE_STATE`
- no-file-inclusion-exclude: NEVER: read EXCLUDE membership through file-inclusion scope resolution — lifecycle EXCLUDE membership belongs to node-status, while file-inclusion governs walked file scope
- no-test-runner: NEVER: the node-status library composes a language-specific test runner — outcomes arrive through the injected resolver

### Audit: audit slugs

- audit-slugs-from-the-reader: ALWAYS: the `--update` orchestration takes the audit slugs a node declares from the keyed audit references the spec-tree library reads from the node's spec, and folds one result per slug; the node-status library matches no audit tag or Audit row in spec text itself, so a tag inside a code span or outside the Assertions section keys no entry
