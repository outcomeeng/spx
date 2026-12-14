---
id: 01a271d0-a510-73d4-8af5-ea3ced87ccd6
malleability: implementation
---

# Agent

OWNS coding-agent session identity, resume, search, and closure coordination over the abstract coding-agent harness drivers registered in [spx/33-harness-environment.substrate/harness-environment.spec.md](spx/33-harness-environment.substrate/harness-environment.spec.md)
SO THAT users and managed workflows operating any registered coding-agent harness in a product worktree
CAN find, continue, bind evidence to, and close the exact native coding-agent session from the SPX CLI without coupling core agent coordination to any concrete harness

## Test.Compliance: harness home and driver purity

- [resume-home-resolution](tests/agent-home-resolution.compliance.l1.test.ts): ALWAYS: agent resume coordination resolves each registered harness driver's session store from its declared agent-home environment variable precedence before falling back to its user-scope directory, per [spx/33-harness-environment.substrate/15-agent-harness.pdr.md](spx/33-harness-environment.substrate/15-agent-harness.pdr.md).
- [search-home-resolution](tests/agent-home-resolution.compliance.l1.test.ts): ALWAYS: agent search coordination resolves each registered harness driver's session store from its declared agent-home environment variable precedence before falling back to its user-scope directory, per [spx/33-harness-environment.substrate/15-agent-harness.pdr.md](spx/33-harness-environment.substrate/15-agent-harness.pdr.md).
- [declared-harness-compliance](tests/declared-harness.compliance.l1.test.ts): ALWAYS: agent-domain contract compliance exercises every registered coding-agent harness driver declaring resume or search support with zero skipped harnesses.
- [host-free-agent-execution](tests/host-free-agent.compliance.l2.test.ts): ALWAYS: agent-domain resume and search coordination tests execute and pass in a host-free environment with no host multiplexer binaries on `PATH` and no host multiplexer environment variables set.

## Audit: agent coordination boundaries

- distinct-from-handoff-sessions: ALWAYS: coding-agent session coordination treats agent-native sessions as distinct from SPX handoff session files under `.spx/sessions/`.
- exact-session-identity: ALWAYS: coding-agent session coordination exposes each native session's exact identity so a consuming workflow binds evidence to that session and closes it.
- no-harness-named: NEVER: this spec names a concrete coding-agent harness, agent id, CLI binary, or harness-specific environment variable; concrete driver facts belong solely to child substrates under `spx/33-harness-environment.substrate/`.
