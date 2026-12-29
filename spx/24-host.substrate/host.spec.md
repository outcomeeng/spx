---
id: 01a2bf55-007c-7766-a707-96924aec8223
---

# Host

SUPPLIES local, offline host primitives resolved from the effective invocation directory — process supervision, atomic filesystem replacement, repository access, host-wide command locking, local execution state, and configuration loading
SO THAT every product domain, capability, interface, and surface
CAN interact with the invoking machine and repository through dependency-injected local primitives without requiring network access or ambient process state

## Assertions

### Audit: host class contract

- local-and-offline: NEVER: a core host operation requires network access; any core host code path that initiates network I/O fails.
- effective-invocation-directory: ALWAYS: host substrates resolve product roots, worktrees, and execution state from the effective invocation directory rather than uninjected ambient process state; reading `process.cwd()` directly where an invocation directory enters fails.
- no-consumer-domain-imports: NEVER: a host substrate imports a higher-indexed product domain, capability, interface, or surface; dependency flows from consumers to host substrates, and a reverse import fails.
