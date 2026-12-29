---
id: 01a2bf55-007c-7d65-94b8-306bc703cfa3
---

# Filesystem

SUPPLIES atomic file replacement — serializing content to a uniquely named temporary sibling of the target file and renaming it onto the target — over an injected filesystem boundary, an injected cryptographic random-bytes source, and optional injected temporary-path and exclusive-create retry policies, under [spx/24-host.substrate/21-filesystem.substrate/15-atomic-file-write.adr.md](spx/24-host.substrate/21-filesystem.substrate/15-atomic-file-write.adr.md)
SO THAT validation allowlist persistence, worktree occupancy-claim writes, release-notes promotion, and appendable-journal sealing
CAN replace a file without a concurrent reader observing a partial write, without two concurrent writers of the same target overwriting or removing one another's temporary sibling, and without a cross-device rename failure

## Assertions

### Test.Property: temporary sibling path

- same-directory-sibling: For every target path and random-bytes value, the temporary path's directory equals the target's directory, so the rename never crosses a filesystem boundary.
- deterministic-random-suffix: For every target path, the temporary path's uniqueness suffix is a deterministic function of the injected random-bytes source, so a fixed source yields a fixed temporary path and distinct sources yield distinct temporary paths.

### Test.Scenario: atomic file write

- write-and-rename-cleanup:
  - Given a successful atomic file replacement
  - When it returns
  - Then the target holds exactly the new content and no temporary sibling remains
- failure-removes-temporary:
  - Given a temporary write or rename that throws
  - When the primitive handles the failure
  - Then it removes the temporary sibling and propagates the error

### Test.Compliance: atomic replacement

- rename-temporary-sibling: ALWAYS: the target is replaced by renaming a fully written temporary sibling onto it, so a concurrent reader observes either the complete prior content or the complete new content and never a partial write.
- exclusive-create-retry: ALWAYS: an exclusive temporary-creation collision leaves the colliding sibling unchanged and retries through a freshly generated sibling until replacement succeeds or the bounded attempt count is exhausted, propagating the final collision.

### Audit: atomic file write architecture

- injected-dependencies: ALWAYS: the filesystem interface, random-bytes source, optional temporary-path factory, and optional exclusive-create collision policy are reached only through injected parameters; direct filesystem or crypto module access inside `src/lib/atomic-file-write.ts` fails.
- single-shared-primitive: ALWAYS: every atomic file replacement in the product routes through `writeFileAtomic`; a call site that re-derives its own temp-write-and-rename sequence fails.
- crypto-random-bytes-only: NEVER: the temporary-path uniqueness suffix derives from `Math.random`; any non-cryptographic suffix source fails.
- no-system-temp-rename: NEVER: the primitive writes a temporary file into the system temporary directory and renames across filesystems; any temporary path outside the target file's own directory fails.
- no-module-mocking: NEVER: `vi.mock()`, `jest.mock()`, or `memfs` substitutes for the filesystem or random-bytes boundary in tests; any module-level mock fails.
