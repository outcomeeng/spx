# CLI Architecture

CONSTRAINS CLI command-interface layering, user-supplied argument sanitization, terminal-text composition, JSON terminal serialization, and the relayed-document pass-through channel
TO CLI command descriptors under `src/interfaces/cli/`, pure diagnostic and composition primitives under `src/lib/` and `src/lib/terminal-text/`, and separate composed-text versus pass-through output channels sharing each standard stream, building on [spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md](spx/24-host.substrate/21-process.substrate/15-process-lifecycle.adr.md) and refining [spx/15-worktree-management.pdr.md](spx/15-worktree-management.pdr.md) and [spx/19-language-registration.adr.md](spx/19-language-registration.adr.md)
SO THAT CLI descriptors remain thin invocation adapters without owning backend transport mechanics, externally-originated values are escaped once where embedded while product-authored styling and line structure survive, and relayed foreign documents travel byte-for-byte on an explicit channel

## Verification

### Test.Compliance: terminal output channels

- composed-and-relayed-channels: ALWAYS: on standard output and standard error alike, the composed-text write accepts only `TerminalText` carrying the escaping decisions made where values were embedded, while the pass-through write relays a foreign document byte-for-byte.
- shared-stream-redirect: ALWAYS: on each standard stream, redirecting the composed-text write also receives pass-through output unless the relay is redirected separately, because both channels share one stream.
- no-double-escape-type: NEVER: the external-value or external-token composition accepts a value already typed as `TerminalText`; re-escaping composed text fails to compile.

### Audit: CLI layering

- cli-interface-location: ALWAYS: CLI command-interface modules — dispatch primitives, command descriptors, and package-script invariants — live under `src/interfaces/cli/`.
- cli-adapters-not-backends: ALWAYS: CLI-interface modules adapt invocation-host state (Commander wiring, argv/options, stdin/stdout/stderr, process exit, terminal state, and backend-selecting environment reads) into explicit command inputs and injected capabilities; backend API mechanics, authentication, pagination, and backend subprocess command construction live with the backend concern that owns them.
- shared-lib-utilities: ALWAYS: shared pure terminal-diagnostic helpers consumed by multiple interface layers, including argument sanitization and terminal-text composition, live under `src/lib/` and are imported directly without compatibility re-export shims.
- no-misplaced-layers: NEVER: command-interface policy lives under `src/lib/` or compatibility re-export shims stand outside a shared utility's canonical owner.
- no-backend-transport-in-cli: NEVER: a hosted backend's transport mechanics live under `src/interfaces/cli/` merely because its production adapter uses a process, network client, or environment-bound credential.

### Audit: terminal text and pass-through

- escape-at-embedding: ALWAYS: every value originating outside the product's own source — a subprocess reading, filesystem path, excerpted file content, environment variable, argv operand, caught-error message, or API response — is escaped where it is embedded in a composed report through `src/lib/terminal-text/`; a document relayed whole selects the pass-through channel instead.
- preserve-authored-bytes: ALWAYS: product-authored segments of terminal-destined text keep their bytes through composition so product styling and multi-line diagnostic structure survive escaping.
- no-write-site-escaping: NEVER: escape an externally-originated value at the process-stream write site, where authored and external segments can no longer be distinguished.
- no-double-escaping: NEVER: escape a value twice by re-composing text a caller already composed.
- json-terminal-composition: ALWAYS: a JSON document destined for the terminal is serialized through the primitive's JSON composition so JSON grammar escapes its values and DEL without altering what a machine consumer decodes.
- channel-matches-output-kind: ALWAYS: each command's output channel matches what its standard output is — a relayed foreign document (agent-authored release notes, a session file, a context bundle's exact bytes, or a subprocess's own output) selects the pass-through channel, and a product-composed report selects the composed-text write as `TerminalText`.
- provenance-at-producer: ALWAYS: the provenance of a value reaching a composed write is decided where the value is produced, so a producer of product-authored text returns `TerminalText` rather than a plain string a consumer must brand.
- no-channel-mismatch: NEVER: relay a composed product report through the pass-through channel, or compose a relayed foreign document as though the product had authored it.
- no-pass-through-flag: NEVER: express the pass-through claim as an argument, flag, or option on the composed-text write; the claim is a property of the separate channel.
