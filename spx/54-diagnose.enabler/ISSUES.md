# Issues

## Three diagnose tests settle no Assertion

**Evidence:** No Assertion of `diagnose.md` links these test files:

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

**Settlement condition:** `diagnose.md` derives an Assertion of the matching type
for each behavior these tests check, or an existing Assertion states it, and
each such Assertion links the test file that checks it.

## The diagnose failure diagnostic is cut at the display length

`handleError` in `src/interfaces/cli/diagnose.ts` composes its message through terminal text as one `externalToken`, which escapes a value and cuts it to `MAX_CLI_ARGUMENT_DISPLAY_LENGTH`, 120 characters. [`spx/13-cli.enabler/15-cli-architecture.adr.md`](spx/13-cli.enabler/15-cli-architecture.adr.md) requires a caught-error message to be escaped where it is embedded and asks for no bound; `externalValue` in `src/lib/terminal-text/` is the unbounded form.

**Impact:** a diagnose failure whose message exceeds 120 characters — a long manifest path, or several check names — reaches the operator truncated.

**Resolution:** compose the diagnostic with `externalValue`, restate the spec's sanitization assertion as escaping without a length bound, and extend the evidence in `tests/error-sanitization.compliance.l2.test.ts` with a long message.
