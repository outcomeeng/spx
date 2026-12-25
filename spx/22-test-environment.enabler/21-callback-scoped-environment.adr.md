# Callback-Scoped Temp-Directory Lifecycle

CONSTRAINS how a test harness obtains and releases a temp directory, and how the spec-tree test environment builds its fixture
TO `testing/harnesses/with-temp-dir.ts`, whose `withTempDir(prefix, callback)` creates a fresh directory under `os.tmpdir()`, runs the callback and removes the directory in a `finally` block, with `createTempDir(prefix)` and `removeTempDir(dir)` for handle-returning harnesses, and the callback-scoped `withTestEnv(config, callback)` and `withSpecTreeEnv(config, callback, options?)` in `testing/harnesses/spec-tree/` composed on it
SO THAT no harness leaks a temp directory or removes a path outside the OS temp root, and every spec-tree fixture stays isolated from production configuration

## Audit: temp-directory primitive

- temp-dir-module: ALWAYS: `withTempDir<T>(prefix, callback)` is the cleanup-owning temp-directory primitive for callback-scoped harnesses; a handle-returning harness composes on `createTempDir(prefix)` and `removeTempDir(dir)` from the same module — every harness obtains its temp directory through this module
- fresh-directory: ALWAYS: `withTempDir` creates a fresh directory under `os.tmpdir()` on every invocation and removes it before returning to its caller
- cleanup-in-finally: ALWAYS: cleanup runs in a `finally` block around the callback invocation — guaranteed on both return and throw paths
- no-hand-rolled-temp-dir: NEVER: hand-roll `mkdtemp` or a temp-directory `rm` in a harness or test body — obtain the temp directory through `testing/harnesses/with-temp-dir.ts` (`withTempDir` for callback-scoped harnesses, `createTempDir` + `removeTempDir` for handle-returning harnesses)
- removal-under-temp-root: NEVER: remove a path that falls outside `os.tmpdir()` — the resolved path is validated before removal
- async-only: NEVER: provide synchronous variants of `withTempDir`, `withTestEnv`, or their helpers — async-only, to match Node's `fs/promises` and preserve stack-trace fidelity through `finally`

## Audit: spec-tree environment

- spec-tree-environments: ALWAYS: `withTestEnv(config, callback)` is the spec-tree test environment and `withSpecTreeEnv(config, callback, options?)` wraps it for current spec-tree-shaped fixtures; both inherit cleanup from `withTempDir`
- plain-env-record: ALWAYS: the spec-tree env object is a plain record of helpers — no mutable state, no private handles, no class instances
- caller-registry-generators: ALWAYS: generators read exclusively from the kind registry the caller supplies — generator output varies with that registry, not with product configuration
- callback-scoped-only: NEVER: make `withTestEnv` or `withSpecTreeEnv` a factory that returns a handle with a manual `cleanup()` method — the spec-tree environment is callback-scoped
- no-production-registry: NEVER: import from `src/config/registry.ts` or any production registry source
- no-internal-state: NEVER: expose internal state (temp-path bookkeeping, cleanup flags) through the env object
