# Session Auto-Injection

CONSTRAINS file injection during `spx session pickup` over the session frontmatter's `specs` and `files` lists
TO fresh per-pickup disk reads with path-delimited output and warn-and-continue degradation on unreadable or directory targets
SO THAT resuming agents receive current file contents while unreadable references never block or undo a committed claim

## Audit: auto-injection boundaries

- parse-frontmatter-target-lists: ALWAYS: parse the frontmatter `specs` and `files` arrays declared in [spx/36-session.domain/11-session-frontmatter.pdr.md](11-session-frontmatter.pdr.md) to determine injection targets.
- delimit-injected-files: ALWAYS: output each injected file with a clear delimiter showing its path.
- warn-on-unreadable-targets: ALWAYS: continue pickup when a listed entry cannot be read as a file — whether absent or resolving to a directory — surfacing each as a warning naming the entry.
- claim-independent-of-injection: ALWAYS: complete the claim independently of injection so an injection-target read failure never propagates past or aborts the claim.
- honor-no-inject-flag: ALWAYS: skip file reading when `--no-inject` is passed.
- never-fail-on-missing-target: NEVER: fail pickup because a listed entry cannot be read as a file.
- never-inject-unlisted-files: NEVER: inject files not listed in the session frontmatter.
- never-cache-injected-content: NEVER: cache injected file contents — always read fresh from disk.
- no-agent-named: NEVER: this decision record names a concrete coding-agent harness, agent id, CLI binary, or host multiplexer.
