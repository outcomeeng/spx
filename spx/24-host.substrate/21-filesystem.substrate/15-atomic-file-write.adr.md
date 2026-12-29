# Atomic File Write

CONSTRAINS atomic file replacement across the product
TO one shared primitive under `src/lib/atomic-file-write.ts` that writes new content to a uniquely named temporary sibling in the target file's own directory using an injected cryptographic random-bytes source and renames that sibling onto the target, with injected filesystem, random-bytes, optional temporary-path factory, and optional exclusive-create collision policy consistent with [spx/17-state.adr.md](spx/17-state.adr.md)
SO THAT concurrent readers never observe partial writes, concurrent writers never clobber or remove one another's temporary siblings, renames stay within one filesystem without cross-device failures, and every failure and collision path verifies at level 1 without module replacement

## Verification

### Test.Compliance: atomic replacement

- rename-temporary-sibling: ALWAYS: file replacement writes a fully populated temporary sibling of the target and renames it onto the target, never performing an in-place truncating write.
- exclusive-create-retry: ALWAYS: exclusive temporary creation retries collisions through freshly generated sibling paths without removing the colliding sibling, and propagates the final collision once the bounded attempt count is exhausted.

### Test.Property: temporary sibling path

- same-directory-sibling: ALWAYS: the temporary file is created in the target file's own directory, so the rename stays within one filesystem.
- deterministic-random-suffix: ALWAYS: the temporary-name uniqueness suffix is a deterministic function of the injected random-bytes source.

### Audit: atomic file write architecture

- injected-dependencies: ALWAYS: the filesystem interface, random-bytes source, optional temporary-path factory, and optional exclusive-create collision policy enter through typed dependency-injected parameters so the sequence verifies at level 1 over controlled inputs.
- single-shared-primitive: ALWAYS: every atomic file replacement in the product routes through the shared primitive under `src/lib/atomic-file-write.ts` rather than re-deriving a write-and-rename sequence at the call site.
- crypto-random-bytes-only: NEVER: `Math.random` supplies the temporary-name uniqueness suffix; the injected source is a `node:crypto` random-bytes generator.
- no-system-temp-rename: NEVER: the primitive writes to the system temporary directory and renames across filesystems; the temporary sibling always lives beside the target.
- no-module-mocking: NEVER: `vi.mock()`, `jest.mock()`, or `memfs` substitutes for the filesystem or random-bytes boundary; tests inject controlled implementations and exercise the real primitive.
