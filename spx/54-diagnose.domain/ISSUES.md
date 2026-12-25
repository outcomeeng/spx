# Issues

## Three diagnose tests settle no Assertion

**Evidence:** No Assertion of `diagnose.spec.md` links these test files:

- `tests/config.mapping.l1.test.ts`: the diagnose config descriptor rejects an
  empty `checks` array and an empty `expectedPlugins` array, resolves a
  populated section to its typed facts, and resolves an absent section to empty
  defaults.
- `tests/resolve.mapping.l1.test.ts`: fact resolution returns a supplied
  manifest unchanged, resolves the check set and facts from configuration
  without one, defaults the check set to every available check, carries
  methodology facts into configuration-derived manifests, and rejects a
  configured check outside the available set.
- `tests/worktree-status-probe.compliance.l1.test.ts`: worktree-touching probes
  never execute worktree status, and the canonical checkout branch resolves from
  its own working directory under inherited Git context.

**Impact:** The Node's test Evidence includes three tests that settle no
Assertion of its spec, and the status claim keys no result to the behaviors they
check.

**Settlement condition:** `diagnose.spec.md` derives an Assertion of the matching type
for each behavior these tests check, or an existing Assertion states it, and
each such Assertion links the test file that checks it.

## Harness vocabulary alignment

**Evidence:** [`spx/33-harness-environment.substrate/15-agent-harness.pdr.md`](spx/33-harness-environment.substrate/15-agent-harness.pdr.md) names the three scopes that hold agent harness state and the owner of each, while `diagnose` specs, diagnostic provider names, manifest vocabulary, command text, and report text still carry pre-alignment `agent`, `runtime`, and `session` wording.

**Impact:** Readers and callers cannot tell from the diagnostic name or report text alone which scope (user scope, agent home, or repository) a plugin-installation or marketplace check inspects.

**Settlement condition:** Align this domain's specs, diagnostic provider names, manifest vocabulary, command text, and report text with [`spx/33-harness-environment.substrate/15-agent-harness.pdr.md`](spx/33-harness-environment.substrate/15-agent-harness.pdr.md) so each plugin-installation or marketplace check names the scope it inspects (user scope, agent home, or repository).
