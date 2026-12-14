---
id: 01a27337-e3f4-712a-9a9e-3c43df3c39a2
---

# Worktree CLI

PROVIDES Commander.js bindings for `spx worktree status [worktree...]`, `spx worktree status --all`, `spx worktree claim --session-id <id>`, and `spx worktree release [--session-id <id>]`, with shared worktree-root resolution, controlling-process resolution, the silent-stdout claim contract, grouped human-readable status output, machine-parseable status output, and exit codes the marketplace consumers depend on
SO THAT `/handoff`, `/pickup`, manual repair flows, and compatibility flows
CAN claim, query, and release worktree occupancy with predictable output, exit codes, and shared worktree identity rules

## Test.Scenario: claim and release

- [controlling-pid-override](tests/worktree-controlling-process.scenario.l1.test.ts):
  - Given `SPX_WORKTREE_CONTROLLING_PID` names a live process
  - When the controlling process is resolved
  - Then the claim records that pid with its host and start time
- [known-agent-ancestor-pid](tests/worktree-controlling-process.scenario.l1.test.ts):
  - Given no override and a process ancestry in which an ancestor's command names a registered coding-agent runtime
  - When the controlling process is resolved
  - Then the claim records that ancestor's pid rather than the transient hook between it and spx
- [immediate-parent-fallback-pid](tests/worktree-controlling-process.scenario.l1.test.ts):
  - Given no override and no ancestor whose command names a registered coding-agent runtime
  - When the controlling process is resolved
  - Then the claim records the immediate parent process
- [claim-unclaimed-worktree](tests/worktree-cli.scenario.l1.test.ts):
  - Given a worktree with no existing claim
  - When the claim handler runs for that worktree
  - Then a claim for the worktree is written under the resolved `.spx/worktrees` scope and the handler reports success
- [claim-refuses-live-holder](tests/worktree-cli.scenario.l1.test.ts):
  - Given a worktree whose claim holder is live on the same host
  - When the claim handler runs for that worktree
  - Then the handler reports failure and leaves the live holder's claim unchanged
- [release-held-worktree](tests/worktree-cli.scenario.l1.test.ts):
  - Given the running worktree holds a claim
  - When the release handler runs
  - Then the claim is removed
- [release-refuses-other-session](tests/worktree-cli.scenario.l1.test.ts):
  - Given the running worktree claim belongs to a different session
  - When the release handler runs
  - Then the handler reports failure and leaves that claim unchanged
- [release-by-explicit-session-id](tests/worktree-cli.scenario.l1.test.ts):
  - Given a running worktree claim recorded by session `S` with a live controlling process other than the caller's and no `SPX_WORKTREE_CONTROLLING_PID` override
  - When the release handler runs with `--session-id S`
  - Then the claim is removed
- [release-fails-without-session-id](tests/worktree-cli.scenario.l1.test.ts):
  - Given no session identity resolves from `--session-id` or any registered coding-agent identity variable
  - When the release handler runs
  - Then the handler reports failure

## Test.Scenario: status queries

- [status-live-and-free](tests/worktree-cli.scenario.l1.test.ts):
  - Given a worktree whose claim holder is live on the same host, one with no claim, and one whose holder is dead
  - When the status handler runs
  - Then the live worktree reports `running` with the holder's pid — and in `--format json` carries the holder's `pid`, `session`, and `host` — while the unclaimed and dead-holder worktrees report `free`
- [status-default-current-worktree](tests/worktree-cli.scenario.l1.test.ts):
  - Given no worktree argument
  - When the status handler runs from within a worktree
  - Then it reports that worktree's occupancy, matching what claim and release resolve from the running directory
- [status-all-pool-discovery](tests/worktree-cli.scenario.l1.test.ts):
  - Given `--all` from inside a git worktree pool
  - When the status handler runs
  - Then it reports every first-seen worktree root from git's worktree list using the same occupancy shape as multi-target status and emits an array for `--format json` even when the pool contains one worktree
- [status-rejects-all-with-operands](tests/worktree-cli.scenario.l1.test.ts):
  - Given `--all` and explicit worktree operands
  - When the status handler runs
  - Then it rejects the ambiguous target selection
- [status-resolves-target-worktree-scope](tests/worktree-cli.scenario.l1.test.ts):
  - Given a worktree claimed under its own git-common-dir scope
  - When the status handler runs with that worktree's path from an unrelated directory
  - Then it resolves the claim scope from the target worktree, not the caller's directory, and reports `running`
- [status-multi-sibling-text-output](tests/worktree-cli.scenario.l1.test.ts):
  - Given shell expansion supplies multiple sibling paths to `spx worktree status` with at least one path resolving to a worktree
  - When text output renders
  - Then it reports each first-seen resolved worktree under its parent-directory group with that worktree's basename and occupancy, emits no line whose worktree name is `undefined`, and exits 0
- [status-grouped-parent-headings](tests/worktree-cli.scenario.l1.test.ts):
  - Given text status reports one or more worktrees whose roots share or differ by parent directory
  - When text output renders
  - Then output groups worktrees under parent-directory headings and renders each child with its basename plus `-` for `free` or a runtime-qualified running pid for `running`
- [status-by-path](tests/worktree-cli.scenario.l1.test.ts):
  - Given a claimed pool worktree
  - When `spx worktree status` runs from inside it, against its root path, against a path within it, and against a path that is not a worktree
  - Then the first three report the occupancy the claim gives, and the fourth exits non-zero

## Test.Mapping: [worktree-target-resolution](tests/worktree-name-resolution.mapping.l1.test.ts)

Worktree status targets and explicit relative scope overrides map deterministically to their target claim or refusal.

| Case               | Target or scope input                                                    | Result                                                           |
| ------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| worktree-root      | exact path of a git worktree root                                        | resolves to that worktree's occupancy claim                      |
| current-dot        | `.` or `./` from inside a worktree                                       | resolves to that worktree's occupancy claim                      |
| nested-path        | any path inside a worktree                                               | resolves to that worktree's occupancy claim                      |
| unique-basename    | bare basename matching exactly one git-observed worktree root            | resolves to that worktree's occupancy claim                      |
| ambiguous-basename | bare basename matching multiple git-observed worktree roots              | refused as ambiguous                                             |
| relative-scope     | explicit relative `.spx/worktrees` override on claim, release, or status | resolves from command working directory to one shared scope path |

## Test.Property: claim name normalization

- [safe-scope-token-name](tests/worktree-name.property.l1.test.ts): ALWAYS: the worktree claim name derived from any basename is a safe scope token: lowercased, drawn only from letters, digits, hyphen, and underscore, with no leading, trailing, or repeated hyphen from collapsing unsafe runs.

## Test.Compliance: CLI contracts and output safety

- [silent-packaged-claim](tests/worktree-cli.compliance.l2.test.ts): ALWAYS: a successful `spx worktree claim` executed through `node bin/spx.js` writes nothing to stdout and exits 0, so manual repair and compatibility flows can call it without adding model-visible context.
- [claim-nonzero-on-live-holder](tests/worktree-cli.compliance.l1.test.ts): ALWAYS: `spx worktree claim` exits non-zero when a live same-host holder already owns the worktree claim, and it leaves that holder's claim unchanged.
- [packaged-json-status](tests/worktree-cli.compliance.l2.test.ts): ALWAYS: `spx worktree status [worktree...] --format json` executed through `node bin/spx.js` writes parseable JSON naming each first-seen resolved worktree's two-state occupancy — and, for a `running` worktree, the holder's `pid`, `session`, and `host` — and exits 0 when at least one worktree is reported, so `/pickup` can branch on `running` or `free`.
- [json-array-status-all](tests/worktree-cli.compliance.l1.test.ts): ALWAYS: `spx worktree status --all --format json` writes a JSON array of occupancy objects for every git-observed worktree and exits 0, so pool-management flows can discover and read pool occupancy without constructing the worktree list.
- [nonzero-stderr-on-failure](tests/worktree-cli.compliance.l1.test.ts): ALWAYS: a `spx worktree` subcommand exits non-zero when its operation fails, writing a diagnostic to stderr.
- [unresolved-never-free](tests/worktree-name-resolution.compliance.l1.test.ts): NEVER: status reports a path outside every worktree as a `free` worktree — single-target status refuses such a path with a diagnostic, and multi-target status excludes unresolved paths from reported occupancy.
- [escaped-text-status-output](tests/output-escaping.compliance.l1.test.ts): ALWAYS: every externally-originated value the text status report and the status refusals render — a worktree's parent directory and basename, and the operand a refusal names — carries its terminal-control bytes escaped, while the tree glyphs, labels, agent-runtime names, and line structure the product authored keep their bytes.
- [escaped-json-status-output](tests/output-escaping.compliance.l1.test.ts): ALWAYS: the JSON status report reaches the terminal with no raw control byte or DEL outside its own line structure, each written in JSON's own notation so a machine consumer decodes the holder's session, host, and pid verbatim.

## Audit: CLI boundaries

- no-agent-named: NEVER: this spec names a concrete coding agent, an agent-specific environment variable, or a host multiplexer.
