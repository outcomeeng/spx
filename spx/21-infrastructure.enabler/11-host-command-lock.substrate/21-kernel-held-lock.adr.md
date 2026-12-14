# Kernel-Held Lock

CONSTRAINS the host command lock's kernel locking mechanism, descriptor inheritance, holder-record lifecycle, shared-library ownership, and dependency-injection boundary
TO an exclusive whole-file `flock` lock held by one open file description of the orchestration lock file (taken via `fs-native-extensions` pinned at `1.5.2`), inherited by the guarded child through [spx/13-cli.enabler/15-cli-architecture.adr.md](spx/13-cli.enabler/15-cli-architecture.adr.md) with `SPX_ORCHESTRATION_LOCK_FD` and `SPX_ORCHESTRATION_LOCK_FILE_ID` exported, implemented in one shared capability library under `src/lib/host-command-lock/` with all host collaborators injected, serving [spx/21-infrastructure.enabler/11-host-command-lock.substrate/15-host-command-lock.pdr.md](spx/21-infrastructure.enabler/11-host-command-lock.substrate/15-host-command-lock.pdr.md) at the lock path governed by [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md)
SO THAT the slot outlives a killed supervisor until the last process holding the inherited descriptor closes it with no stale PID, journal, or queue state, the product owns no native addon, and every admission, wait-cap, load-gate, nested, and direct-execution path stays verifiable in isolation without module replacement

## Test.Compliance: lock mechanics and holder record

- inherited-flock-slot: ALWAYS: the slot is an exclusive whole-file `flock` lock held by one open file description of the orchestration lock file, and a child that inherits the descriptor shares that description and its lock.
- nested-lock-environment: ALWAYS: the supervisor passes its locked descriptor to the child through the guarded supervision of [spx/13-cli.enabler/15-cli-architecture.adr.md](spx/13-cli.enabler/15-cli-architecture.adr.md), and exports in the child's environment, for nested calls, `SPX_ORCHESTRATION_LOCK_FD` holding the descriptor number and `SPX_ORCHESTRATION_LOCK_FILE_ID` holding the orchestration lock file's device and inode as `<device>:<inode>`.
- randomized-contention-retry: ALWAYS: a busy lock is retried after a bounded randomized delay until the wait cap expires.
- lock-file-permissions-and-checks: ALWAYS: the orchestration lock file is created once with mode 0600 inside directories created with mode 0700, opened without following a symbolic link, and checked for the invoking account's ownership and for local storage.
- holder-record-write-order: ALWAYS: after admission and before spawning the command, the supervisor writes the advisory holder record through the locked descriptor naming the run id, supervisor process id, working directory, start time, and unknown child process group, and immediately after spawn rewrites it in place with the child's process group so a supervisor dying between spawn and rewrite leaves the group unknown.

## Audit: kernel lock architecture

- no-user-space-lock-state: NEVER: a process-owned `fcntl` record lock, a PID record, a journal, or a queue file decides admission or release.
- pinned-flock-binding: ALWAYS: the lock is taken through `fs-native-extensions` pinned at exactly 1.5.2 as a production dependency, whose `tryLock` takes a nonblocking exclusive whole-file lock and whose prebuilt binary loads under Node 24 on macOS arm64 with no install script and no native build toolchain.
- no-owned-native-addon: NEVER: the product owns or builds a native addon.
- shared-library-ownership: ALWAYS: the host command lock is a shared capability library under `src/lib/host-command-lock/` behind one public surface, which owns slot admission, the load gate, the wait cap, the holder record, nested pass-through, unsupported-platform direct execution, and the terminal result.
- command-domain-thin: NEVER: the `spx orchestration` command domain owns slot, load, wait-cap, holder-record, nested pass-through, or terminal-result semantics; it consumes the public surface through its three layers.
- no-explicit-unlock: NEVER: a code path calls the binding's unlock or otherwise releases the lock explicitly; a supervisor gives up its share only by closing its descriptor after its child exits.
- in-place-holder-rewrite: ALWAYS: the orchestration lock file is rewritten in place through the locked descriptor for the holder record, and is never unlinked, renamed, or replaced while in use.
- injected-dependencies: ALWAYS: the public surface of the host command lock receives the `fs-native-extensions` lock binding, the monotonic clock, the sleep and randomized-delay source, the load sample source, and the filesystem as injected dependencies, with the production implementations as defaults, so that every admission, wait-cap, and load-gate path is exercised in isolation through the public surface.
- no-module-mocking: NEVER: `vi.mock()`, `jest.mock()`, or any module replacement substitutes for the lock binding, the clock, the load source, or the filesystem; tests inject controlled implementations through the public injection API.
