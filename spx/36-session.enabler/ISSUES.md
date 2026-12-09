# Open Issues

## Handoff re-derives git state in two places

`handoffCommand` still resolves repository state through two independent paths for one `cwd`: `resolveSessionConfig` calls `resolveSessionsScopeDir`, which calls `detectGitCommonDirProductRoot` (`git rev-parse --show-toplevel` + `--git-common-dir`) to locate `.spx/sessions`, while `resolveSessionGitRef` separately calls `gatherGitFacts` plus branch/head probes to evaluate the handoff-base gate.

Observed while reconciling coordination notes on June 25, 2026.

Impact: every `spx session handoff` repeats repository-root discovery work before it writes the session file. The handoff-base resolver now gathers its own facts in one path, but the session-store location and handoff-base gate still do not share a single repository fact packet.

Resolution condition: gather the worktree root, common git directory, branch, and head facts once for `handoffCommand`, then feed that packet to both session-directory resolution and the handoff-base gate.

## Cross-product session injection mechanics are underspecified

Root product guidance now directs agents to inject an SPX session for the plugin repository when a product workflow observes a plugin-skill follow-up. The session command model defines `.spx/sessions/` as repository-local shared state under that repository's Git common-dir, and `spx session handoff` carries git-context gates for the repository it runs in. The current guidance does not yet specify the operator-facing mechanics for writing a session into a different product's queue: which command form to use, which working directory owns the write, how to select an unoccupied worktree in the target repository, or how to satisfy that repository's handoff gate without relocating product work.

Resolution condition: define a governed cross-product session-injection workflow that names the target repository working directory, derives its shared session store through the target repository's own `spx session handoff`, verifies worktree occupancy before mutation, and records the limits imposed by [`spx/15-worktree-management.pdr.md`](spx/15-worktree-management.pdr.md).

## Session and worktree specs assert the retired `/handoff` and `/pickup` skills

**Evidence:** no installed plugin ships `/handoff` or `/pickup`; a Change's Handoff, which its `release` Transition writes, carries work to the next session. Specs, a decision, and tests under `spx/36-session.enabler` and `spx/38-worktree.enabler` still name the two skills as the flows the product serves: `spx/36-session.enabler/session.md` and `spx/38-worktree.enabler/worktree.md` name them in their `SO THAT` clauses; `spx/36-session.enabler/87-session-pick.enabler/session-pick.md` asserts that `spx session pick` launches an agent with a `pickup <reference>` prompt; `spx/38-worktree.enabler/43-worktree-cli.enabler/worktree-cli.md` names them among the flows that invoke `spx worktree release` and `status`; [`spx/36-session.enabler/43-session-store.enabler/21-list-json-contract.adr.md`](spx/36-session.enabler/43-session-store.enabler/21-list-json-contract.adr.md) cites the `/pickup` skill as a convention driver; the co-located tests carry the same names.

**Impact:** those nodes declare product behavior built on skills no installed plugin provides.

**Settlement condition:** the session and worktree nodes declare their handoff and resume behavior against the Change lifecycle and its Handoff, or against an SPX-owned session flow named without the retired skills, and their tests follow.
