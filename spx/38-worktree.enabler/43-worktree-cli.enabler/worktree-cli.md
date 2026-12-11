# Worktree CLI

PROVIDES Commander.js bindings for `spx worktree status [worktree...]`, `spx worktree status --all`, `spx worktree claim --session-id <id>`, and `spx worktree release [--session-id <id>]`, with shared worktree-root resolution, controlling-process resolution, the silent-stdout claim contract, grouped human-readable status output, machine-parseable status output, and exit codes the marketplace consumers depend on
SO THAT `/handoff`, `/pickup`, manual repair flows, and compatibility flows
CAN claim, query, and release worktree occupancy with predictable output, exit codes, and shared worktree identity rules

## Assertions

### Scenarios

- Given `SPX_WORKTREE_CONTROLLING_PID` names a live process, when the controlling process is resolved, then the claim records that pid with its host and start time ([test](tests/worktree-controlling-process.scenario.l1.test.ts))
- Given no override and a process ancestry in which an ancestor's command names a known agent runtime, when the controlling process is resolved, then the claim records that ancestor's pid rather than the transient hook between it and spx ([test](tests/worktree-controlling-process.scenario.l1.test.ts))
- Given no override and no ancestor whose command names an agent runtime, when the controlling process is resolved, then the claim records the immediate parent process ([test](tests/worktree-controlling-process.scenario.l1.test.ts))
- Given a worktree with no existing claim, when the claim handler runs for that worktree, then a claim for the worktree is written under the resolved `.spx/worktrees` scope and the handler reports success ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given a worktree whose claim holder is live on the same host, when the claim handler runs for that worktree, then the handler reports failure and leaves the live holder's claim unchanged ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given a worktree whose claim holder is live on the same host, when the status handler runs, then it reports `running` with the holder's pid -- and in `--format json` carries the holder's `pid`, `session`, and `host` -- while a worktree with no claim and one whose holder is dead both report `free` ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given the running worktree holds a claim, when the release handler runs, then the claim is removed ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given the running worktree claim belongs to a different session, when the release handler runs, then the handler reports failure and leaves that claim unchanged ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given a running worktree claim recorded by session `S` with a live controlling process other than the caller's and no `SPX_WORKTREE_CONTROLLING_PID` override, when the release handler runs with `--session-id S`, then the claim is removed ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given no session identity resolves from `--session-id`, `CLAUDE_SESSION_ID`, or `CODEX_THREAD_ID`, when the release handler runs, then the handler reports failure ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given no worktree argument, when the status handler runs from within a worktree, then it reports that worktree's occupancy, the same claim and release resolve from the running directory ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given `--all`, when the status handler runs from inside a git worktree pool, then it reports every first-seen worktree root from git's worktree list using the same occupancy shape as multi-target status and emits an array for `--format json` even when the pool contains one worktree ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given `--all` and explicit worktree operands, when the status handler runs, then it rejects the ambiguous target selection ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given a worktree claimed under its own git-common-dir scope, when the status handler runs with that worktree's path from an unrelated directory, then it resolves the claim scope from the target worktree, not the caller's directory, and reports `running` ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given shell expansion supplies multiple sibling paths to `spx worktree status`, when at least one path resolves to a worktree, then text output reports each first-seen resolved worktree under its parent-directory group with that worktree's basename and occupancy, emits no line whose worktree name is `undefined`, and exits 0 ([test](tests/worktree-cli.scenario.l1.test.ts))
- Given text status reports one or more worktrees, when their roots share or differ by parent directory, then output groups worktrees under parent-directory headings and renders each child with its basename plus `-` for `free` or a runtime-qualified running pid for `running` ([test](tests/worktree-cli.scenario.l1.test.ts))

### Mappings

- Every target that denotes a worktree — the worktree root, `.` or `./` from within it, any path inside it, or a bare basename that uniquely matches a git-observed worktree root's basename — maps to that worktree's claim, while a bare basename that matches multiple git-observed worktree roots is refused as ambiguous, so status reports the occupancy claim recorded for a determinate worktree only ([test](tests/worktree-name-resolution.mapping.l1.test.ts))
- Explicit relative `.spx/worktrees` scope overrides for worktree CLI commands resolve from the command working directory, so claim, release, and status share the same absolute claim scope ([test](tests/worktree-name-resolution.mapping.l1.test.ts))

### Properties

- The worktree claim name derived from any basename is a safe scope token: lowercased, drawn only from letters, digits, hyphen, and underscore, with no leading, trailing, or repeated hyphen from collapsing unsafe runs ([test](tests/worktree-name.property.l1.test.ts))

### Compliance

- ALWAYS: a successful `spx worktree claim` executed through `node bin/spx.js` writes nothing to stdout and exits 0, so manual repair and compatibility flows can call it without adding model-visible context ([test](tests/worktree-cli.compliance.l2.test.ts))
- ALWAYS: `spx worktree claim` executed through `node bin/spx.js` exits non-zero when a live same-host holder already owns the worktree claim, and it leaves that holder's claim unchanged ([test](tests/worktree-cli.compliance.l2.test.ts))
- ALWAYS: `spx worktree status [worktree...] --format json` executed through `node bin/spx.js` writes parseable JSON naming each first-seen resolved worktree's two-state occupancy -- and, for a `running` worktree, the holder's `pid`, `session`, and `host` -- and exits 0 when at least one worktree is reported, so `/pickup` can branch on `running` or `free` ([test](tests/worktree-cli.compliance.l2.test.ts))
- ALWAYS: `spx worktree status --all --format json` executed through `node bin/spx.js` writes a JSON array of occupancy objects for every git-observed worktree and exits 0, so pool-management flows can discover and read pool occupancy without constructing the worktree list ([test](tests/worktree-cli.compliance.l2.test.ts))
- ALWAYS: a `spx worktree` subcommand executed through `node bin/spx.js` exits non-zero when its operation fails, writing a diagnostic to stderr ([test](tests/worktree-cli.compliance.l2.test.ts))
- NEVER: status reports a path outside every worktree as a `free` worktree -- single-target status refuses such a path with a diagnostic, and multi-target status excludes unresolved paths from reported occupancy ([test](tests/worktree-name-resolution.compliance.l1.test.ts))
- ALWAYS: every externally-originated value the text status report and the status refusals render — a worktree's parent directory and basename, and the operand a refusal names — carries its terminal-control bytes escaped, while the tree glyphs, labels, agent-runtime names, and line structure the product authored keep their bytes ([test](tests/output-escaping.compliance.l1.test.ts))
- ALWAYS: the JSON status report reaches the terminal with no raw control byte or DEL outside its own line structure, each written in JSON's own notation so a machine consumer decodes the holder's session, host, and pid verbatim ([test](tests/output-escaping.compliance.l1.test.ts))

### Test.Scenario: status by path

- status-by-path:
  - Given a claimed pool worktree
  - When `spx worktree status` runs from inside it, against its root path, against a path within it, and against a path that is not a worktree
  - Then the first three report the occupancy the claim gives, and the fourth exits non-zero ([test](tests/worktree-cli.scenario.l1.test.ts))
