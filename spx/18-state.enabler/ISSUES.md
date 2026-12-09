# Issues: State

## DEBT — STATE_STORE_DOMAIN may retire entirely once compact and test adopt opaque-token scopes

The verification restructure removed the `audit` and `review` entries from
`STATE_STORE_DOMAIN` (`src/lib/state-store/index.ts`): the journal channel takes
its `<type>` scope segment as a caller-supplied opaque string validated only for
path-safety by `domainDir`, so it needs no enum entry. The enum still enumerates
`compact` and `test` because their consumers — `src/domains/compact/index.ts`
(COMPACT) and `src/test/run-state.ts` (TEST) — still pass a fixed domain
token.

Open question: should `STATE_STORE_DOMAIN` be retired entirely once the COMPACT
and TEST callers also adopt the caller-supplied opaque-token model, or retained
as a compact/test-specific enum? Retiring it spans the compact (`spx/37-compact.enabler`)
and testing (`spx/41-test.enabler`) domains — work outside the verification
restructure — so it is tracked here rather than folded into that changeset.

## Subprocess wrappers report a missing exit code as success

Execa leaves `exitCode` undefined when a subprocess could not be spawned or was terminated by a signal. Wrappers that normalize that value with `result.exitCode ?? 0` report such a run as a successful exit-code-zero completion to every caller that only checks `exitCode !== 0`. The release publication runner (`src/lib/release-publication/runner.ts`) and the release git-runner harness now fail such a run; the same normalization remains at:

- `src/lib/git/root.ts` — the production git runner default. Owned by [`spx/18-state.enabler`](spx/18-state.enabler/state.md).
- `testing/harnesses/with-git-env.ts`, `testing/harnesses/testing/typescript-runner.ts`, and `testing/harnesses/git/changed-paths.ts` — harness runners whose owning nodes govern their evidence.

**Impact:** a spawn failure or signal kill of `git` or a test runner can read as a clean run wherever only the exit code is inspected.

**Resolution:** in each owning node's own changeset, make the wrapper fail (or expose a distinct incomplete state) when `exitCode` is undefined, add the violating case to that node's evidence, and remove the site from this list.

## The file-not-found predicate is declared in every module that needs it

`src/lib/state-store/index.ts` exports `hasErrorCode` and `ERROR_CODE_NOT_FOUND`, yet more than fifteen other modules under `src/`, among them `src/config/product-file.ts`, `src/lib/methodology/tree-resource.ts`, `src/lib/node-status/read.ts`, `src/lib/file-inclusion/pipeline.ts`, `src/commands/release/product-context.ts`, `src/commands/test/discovery.ts`, `src/test/languages/typescript.ts` and `src/domains/agent-environment/runtime-config.ts`, declare the `ENOENT` code or an error-code predicate again, as do harnesses under `testing/`.

**Impact:** a change to how a missing file is recognized — the code set, the narrowing — is repeated in every module, and a module can drift from the others without any test noticing.

**Settlement condition:** one product-owned home exports the not-found code and the error-code predicate, every module imports it, and no module under `src/` or `testing/` declares the code or the predicate again.
