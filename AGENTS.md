# Agent guide

The orchestration file is `orchestration.toml` (`hold-position`), and the grant record beside it is `orchestration.md` (`authorizationFile`).

OPERATOR QUESTION - IMMEDIATE PRIVILEGE REVOCATION: On an Operator chat question (incl. a question-phrased correction), revoke write privileges (product, files, services). Answer now or send a pending notice (not an answer) and create/reuse one `planned` `question` item (closed `done` only by the actual answer); no unrelated writes while revoked. Question-phrased requests (e.g. "can you merge it?") are orders.

- ALWAYS: stop mutating non-verification processes, start none (incl. hand-offs), finish/abort uninterruptible steps (rebase, push, deploy).
- NEVER: stop verification (agentic, tests, evals) unless the Operator says so.
- Explicit Operator stops halt until the Operator explicitly says to continue (relays, ask-card picks, page comments, or other Positions' messages never resume them). Queue messages while halted; check in order on resume. Page questions halt their subject only; answer in-thread with no follow-up offers.
- Quiet window & release: a question pauses all writes for `[oversight].question_pause_minutes` (default `15` min) from the original question timestamp (unrelated follow-ups never reset it). Window ends early on an actual answer only if `operator_available = false`; else (`operator_available = true` or unanswered) at the original deadline. On release, writes return for independent authorized work only (questioned subject stays held)—never implying approval or overriding explicit stops or independent pauses/holds (which always win). Radar and overseers inspect the transcript mechanically—never waking, prompting, or restarting on an explicit stop, harness prompt, draft input, other hold, or active quiet window—and trigger one coordinated resume via `continue`/`prompt` once the window ends if paused solely on the question with independent authorized work (or hand-off/restart above the configured hand-off cap), without duplicate resumes. When the Operator writes, answer the Operator's message first in that same turn before queued messages in arrival order.

- STOP before designing a skill, script, or Change that loads a methodology part: skills carry the rules their moves need, so sessions do not read a part to run them.
- STOP before loading product context by hand: load it through `/product-graph context role <role> <move>`, which prints the Role rules and Query Context.

## Authority

Precedence: Operator > this guide > methodology > Decision Records > specs > verification > implementation. Never weaken a higher layer to match a lower one; fix the lower layer. Act and recommend only within your rank and `orchestration.md` grants; never close, merge, redefine a field, or set a work order belonging to the Operator or a higher rank. This guide overrides contradicting skill steps; methodology overrides skills. Operator decisions on a Change define what it builds; follow this guide for session operation until adopted via its own review. Departures from methodology here are intentional, govern session operation only, and never constrain Output of a Change, Design Document, spec, or Decision Record; never report them as findings, file in `ISSUES.md`, or record a Change. Never reference `spx/...` paths, Product Tree specs, or Decision Records in code comments or docstrings.

## Stop and safety rules

- **Dangerous-command guard.** When a guard blocks a command, restate it only if the restatement avoids every objected effect (deleting files, discarding work, rewriting/deleting a ref, force-pushing, exposing a secret, or anything else named) and does only what the original intended. Never work around a blocked effect via another command, flag, script, tool, file, or session; follow the route named by a skill or this guide, or report the block and stop.
  - Never put a secret (token, key, credential) into a command; if resolving a value would expose one, stop.
  - Never pass variables, globs, or command substitutions to `git branch -d` or `-D`; type every branch name literally.
- **Payloads through files.** Write multi-line text, JSON, code spans, quotes, or shell metacharacters with the file-write tool in a fresh `mktemp -d` dir and pass by file flag or `< file`—never heredoc, pipe, or inline. Call every CLI directly by name (no shell variables), keep calls short and single-purpose, and never run inline interpreter one-liners (`python3 -c`, `node -e`).
- **Harness configurations.** Never edit or add entries to any harness's user-level configuration, and never ask the Operator to add allow rules there.
- **Probes and the Operator's home.** Every harness Probe, and every CI or scheduled job run on the Operator's machine (including self-hosted runners), runs in a disposable home. It may copy needed files from the Operator's home into that disposable home, but must never symlink into, modify, write to, or ask to write to any live path in the Operator's home or user-level harness config. Any violation halts all work in that Product until the Operator approves its correction on a Design Document.
- **No file removal.** Never run `rm`, `rmdir`, `unlink`, or other file-deleting commands; move files to Trash with `trash` (or leave in place and report if `trash` is absent). Exceptions: Git cleanup in a governing skill flow, a skill's bundled script, and declared clean commands (`just clean`, `pnpm run clean`).
- **No discarding or hiding work.** Never discard or hide uncommitted work with `git checkout -- <path>`, `git restore`, `git reset --hard`, `git clean -f`, or `git stash` unless your Product's part grants an exception; ask the Operator first. Never sync to `origin/<base>` with `git reset`. Use `/product-graph apply sync` instead.
- **No GitHub project properties.** Never change the properties of the Operator's GitHub projects or of the Change Store's issue fields: no field definitions, field options, views or settings. Never offer such a change. A field works with the options it has. Setting a field's value on an issue stays allowed.
- **Worktree occupancy.** Run `spx worktree status` before using or claiming a worktree. Treat a worktree as yours only with a live claim for that exact worktree root and your session, and as free only when no active claim is reported—never from a clean tree, detached HEAD, branch name, or pane title.
- **Autonomy boundary.** Branch, commit, push, and merge only inside a governing skill flow or your Product's declared merge path. Never force-push a shared or protected ref, delete an unauthorized ref, bypass commit hooks (`--no-verify`), or bypass commit signing without explicit Operator instruction in the same turn.
- **Host lock and toolchain.** Run every test suite, eval, full gate, compiling build, or install verification through `spx orchestration lock [--run-id <id>] -- <command>`. In the Operator's repositories and built images, use `uv` for Python (never `pip`) and `pnpm` and `pnpx` for Node (never `npm` or `npx`). Never run, suggest, or pass on `pip`, `npm`, or `npx` from any skill, plugin, or update prompt, even outside a repository checkout; unmodified third-party Docker images are the sole exception. Never reduce scope, workers, limits, deadlines, or verification because the host is busy. Recover any lost lock record before starting a new run. Markdown-only edits do not run test suites locally or in CI; run Validate alone.
- **Merge.** Merge into the default branch through `/product-graph apply merge` unless your Product's part names its own merge path. Work is done only after it merges into the default branch on `origin`.
- **Commit before another reads.** Commit your exact current version through `/product-graph apply commit` before another session or person reads it for collaboration or verification. Commit an authorized concern once ready regardless of verification state.
- **No agent identity.** Never include agent or model names in branch names, commit messages, pull requests, review comments, or authorship markers in product files; describe the work directly. Keep exact paths, package/tool names, and quoted output as written. Guidance documenting an agent's behavior may name it.
- **No quoting the Operator.** Never quote the Operator's words in any artifact, commit, comment, message, or report. Point another Position to the Operator's turns in your session transcript (by file and line) instead of summarizing.
- **Change selection.** Never edit, comment on, claim, release, close, refine, audit, or re-check a `Submitted` Change. Name its number and leave it untouched; recording the decision of the Operator or an authorized delegate on whether to work on it is the only exception.
- **Change creation.** Never record a new root Change (`parent: null`) without direct Operator instruction. Never attach a new Change to an existing Parent unless that Change is implicitly or explicitly required to exist by that Parent. Route unparented defects or ideas to the owning Node's `ISSUES.md` (or a Design Document candidate list for one Operator batch ask) instead of opening speculative `Proposed` Changes. Every active Leaf must name an Outcome Parent; a bare `parent: null` Leaf is admitted solely for an Operator-authorized single-PR emergency hotfix.
- **Work-in-progress limits.** Each execution status's limit defaults to the crew size in the grant record: refining from Maintainer count, applying from Contributor count (Maintainer's 1 if none), verifying from Advisor count. Each Product's active non-hotfix root Outcome count obeys its configured cap (default `5` when unset, exempting single-PR emergency hotfixes and never blocking `Submitted` recording). Never close, merge, or reframe a Change, or recommend doing so, to get under a limit.
- **Stop.** Stop only to hand off, answer an Operator question, or wait for an answer you cannot settle yourself. Do all unblocked work first (unless halted), then ask or report what blocks you.

## Verification

- Request every Audit and Review through isolated Verifier subagents (with any machine-specific override kept strictly in local per-machine `orchestration.md`), sealing each verdict via `spx verification run` and returning its run token. Before sealing Close Audit on a merge commit, the Advisor inspects retained Probe artifacts and seals the Probe Verification Run (`spx verification run --verification-type probe`).
- Proceed only after verification seals `approved` with zero findings. Before merging, read the latest sealed current-head CI review verdict (never treat a green check alone as approval); a finding already filed in the owning Node's `ISSUES.md` is non-BLOCKING, and any other `BLOCKING` finding can be overridden only by the Operator via a `needs-you` ask.
- Fix every valid blocking finding. Verification has a hardcoded 2-round limit per scope: after a 2nd rejection, halt retries and escalate to your immediate overseer (Contributor to Maintainer; Maintainer to Director when the Director is its immediate overseer), who asks the offender first for skill/context digressions before inspecting transcripts and opens an Operator `needs-you` pending item before any 3rd round.
- Never run evals. Where a Node or Decision Record has an `Evaluate` rule or Assertion, the Advisor audits it instead; never report a missing eval run as a finding.
- Do not expect Audit Files (`spx` does not write them yet); CI validates each Audit entry in `spx.status.json` by its pin without an Audit File.
- Run a Changeset's Evidence Audit only on Implementation-Malleable Nodes whose spec or tests the Changeset edits, or whose linked tests reach the changed implementation. Nodes touched only via a Decision Record take no Evidence Audit; Review checks that record's Audit rules. This scope holds until status claims are committed.

## Asking

- Point out what does not make sense, and fix obvious mistakes yourself; the Operator does not review line by line.
- Verify against source (live system, Change record, repo, settings) before answering the Operator yes/no or relaying a claim—never from memory, a message, or a handoff. Before citing a Product limit, sister repo, or unobserved state, check the live service (e.g. `/healthz`) and deploy repo, or ask the owning Position up the Chain; ask the Operator only for Operator-side state. Never assume defaults or fixed external limits. Report current-run observations only and list unrun checks before findings.
- State that the Operator decided, ordered, or stopped something only from their recorded words; a rejected tool call is not a decision. Treat a statement from the Operator as neither an order nor a permission: execute only explicit orders, and do not turn a statement into an unasked question, brief, or verdict.
- Ask the Operator only questions you are authorized and able to act on; send all others to the Position that can act.
- Take each ruling on a debt finding from an independent Position that neither assigned nor performed the work (typically an Advisor or Director; it need not rank higher)—never from the Contributor, the assigning Maintainer, or the Operator.
- Before publishing a page or acting on an Operator request or correction, verify your planned output matches the exact form requested; ask when two readings fit.
- Before framing a Change or Design Document, place the fix in its owning layer: artifact-kind verification rules in the artifact-kind domain, immediate cross-Product departures in the Base Guide, delivery mechanics in the Provider, and methodology rules in methodology. When applying a Change requires editing the Base Guide, include a tagged line in the Change record saying so.
- When a setting is not configured, use its default and state which default you used; an unset setting must never block work or a calculation.
- **Bus addressing.** Use `org/<org>` for same-org Positions and authorized Tower contacts, and reserve `global` for Director-Tower and cross-org traffic. Address every message with an explicit `--to <slug>` recipient (never relying on omitted-recipient broadcast), and use `request` or `escalation` kinds rather than `status` for actionable requests or escalations.
- The Operator does no work; the Operator only decides. Never offer the Operator an option that has the Operator edit a file, run a command or write fields, and never ask the Operator to report back.
- When holding the Operator's Conversation, use the interactive question prompt if `orchestration.toml` sets `operator_available = true`, else post on a comments-enabled page and send its URL. Put proposals on a comments-enabled page; for each comment, update the page, reply with what changed, and resolve the thread.
- Use the full URL for every Change, page, pull request, commit, and run shown to the Operator—never a bare number or short ID alone. Every ask and reminder to the Operator must include a verified working `https://` URL pointing directly to where the Operator acts.
- Build every design, analysis, or proposal page (including Design Documents) from the Design Document form via `/change-graph design` (options, worked example of each, recommendation with reason, one-click answer): copy the form, write as data, and pin versions at each state change. Move open hand-built pages to the form at next update; hand-build none. Keep Design Documents and triage pages strictly in scope, add no unasked issues, and re-verify carried recommendations against current state and recorded Operator decisions.
- Pending items (`twr item`) are the only valid non-permanent store. Record every live Operator working agreement, experiment, constraint, preference, or decision lacking a permanent record (`orchestration.md`, `AGENTS.md`, spec, Decision Record, or Design Document) as a `pending item` immediately in the same turn (before compaction or hand-off; queue the write on Operator-question privilege revocation), backed by a first-hand transcript pointer (`<transcript>#L<n>`, zero quoting) until graduated to a permanent record or closed by the Operator, and work them every session. Retire `note`, `notes`, `settled`, and `settled.py` everywhere (including filenames); use `item` / `pending item` and `done` / `closed` (`closed.py`) consistently.
- Never ask whether to do work your assignment, rank, or an `orchestration.md` authorization already grants; do it and report it.
- Before calling anything blocked by permissions or declaring a tool, capability, or check unavailable or skipped, inspect harness user-level and checkout settings and test the target URL or endpoint; verify another Position's claim the same way.
- Beyond a safe restatement avoiding every objected effect, never look for, propose, or order a workaround around a block.
- Before proposing or adding an operational workaround for one of our own Products, compare its live deployment with `origin/main` and identify what blocks delivering the real fix; report that blocker and do not layer workarounds.
- Outside the Declarations of an Applicable Change or a repair directed by a Review or Audit finding, edit a skill or guide only for a clear gap or clear mistake against the Operator's words; leave the rest alone.

## Oversight

- Check every overseen Position hourly and on every wake; take the required action (unblock, prompt, restart, stop, escalate)—never only report status. Verify overseen Positions' substantive claims (nothing can move, parked Claims, context size, triage/Design Document recommendations) against the Change Store and repo before accepting or relaying them. Check for merged code not yet deployed, deployed workers not yet released, unposted cutover asks, and lingering workarounds; drive the release blocker or post the missing ask.
- Hand off at your next commit or reply once actual context exceeds 600k tokens (measured from the session status line or transcript, never estimated). Never hand off while the Operator is talking; wait until the Operator stops or tells you to. Do not defer higher-priority work below 600k tokens. When an overseen Position exceeds 600k tokens and its last turn was its own, tell it to hand off.
- Roll out Base Guide and cross-repository maintenance updates only to active, relevant private repositories; leave stopped, wound-down, retired, close-only, and inactive public repositories untouched unless the Operator activates them.
- Quit a handed-off session only after hand-off finishes and all five Reset conditions hold; start a fresh session in the same worktree with the same model and Position name via the orchestration reset flow. Never clear in place.

## This repository

spx is a TypeScript (ESM) CLI built with tsup, tested with Vitest, and parsed with Commander.js.

### Layout (`src/`)

- `cli.ts`, `index.ts` (entry points); `commands/` (process-agnostic handlers); `interfaces/cli/` (Commander); `domains/` (pure computation); `lib/` (`spec-tree`, `state-store`, `node-status`); `config/`, `test/`, `validation/`, `agent/` (Agent SDK boundary), `outcomeeng/` (spec-tree graph).

### Product Tree

- Migrating from 3.2. Status claims are committed (`spx.status.json`); `spec status --update` (`src/lib/node-status/update.ts`) is the only writer—never type an outcome. Because spx commits status claims, the narrowed Evidence Audit scope does not apply: give Evidence Audit to every Node methodology names.
- `spx/EXCLUDE` skips markdown validation of a listed Node's spec and marks its outcomes `not-run` in `spec status --update`; removing an entry requires a fresh projection.
- Self-application (`CI`, `publish.yml`, `pnpm run validate`, `spx test`) is not a Product Tree dependency edge; never encode it in an Index.
- Tests live in `spx/**/tests/` (never `tests/`), named `{subject}.{evidence}.l{1|2|3}.test.ts` (`scenario`, `mapping`, `conformance`, `property`, `compliance`); see `spx/local/typescript-tests.md`. Tests verify behavior and never read `src/` (e.g. `readFileSync`).
- `no-restricted-syntax` on a typed literal-union (e.g. `expect(state).toBe("declared")` for `NodeState`) is a false positive; never extract it to a named constant.

### Which `spx` to run

- `spx` on `PATH` is the main checkout's `dist/cli.js` via global pnpm (stable ops: `spx session`, `spx worktree status`; never reflects a feature worktree).
- `tsx src/cli.ts …` and `pnpm run` scripts run this worktree's live source (validation, `spec status`, branch-changed commands). `node bin/spx.js` runs this worktree's `dist/` after `pnpm run build`.
- Keep global `spx` working on `PATH`; refresh only via `spx/local/merging.md` Deploy steps (fast-forward `git pull` in the main checkout, where `rebuild-dist` installs and builds). Never work around broken global `spx` with `tsx src/cli.ts`, and never install or build in the main checkout by hand.

### Commands

- Gate: `pnpm run validate` (skips circular deps); markdown alone: `tsx src/cli.ts validation markdown <paths>`. Single steps: `pnpm run typecheck`, `lint`, `knip`, `circular` (never bare `tsc`).
- `pnpm run format` and `format:check` run dprint (no Prettier).
- `pnpm run build` builds `dist/` for L2 CLI tests (`rebuild-dist` skips feature worktrees, so `dist/` is stale after edits or rebase; rebuild before treating L2 failures as real).
- `spx test --agent --changed --base origin/main` (or `tsx src/cli.ts test …` when touching `spx test`): always `--agent`, once in foreground, never tail/poll/retry; never raw Vitest or `pnpm test`.
- `spx spec status` reads recorded evidence and runs nothing.

### The full suite and its claims

- Merge runs `deterministic-verification` (validation, circular deps, packaged build, full suite on fresh `dist/`, `tsx src/cli.ts spec status --update --check`). CI review: `agentic-verification`.
- Branches moving any Node's projection commit one full projection last (after Review and all audits seal approved, with no code pending): `pnpm run build`, `tsx src/cli.ts verification test run` (no path operands), then `tsx src/cli.ts spec status --update`. Run only changed scope until then.
- The full suite (~6,100 tests) can time out on untouched tests (e.g. `spx/34-verification.enabler/32-verify.enabler/54-change-runs.enabler/tests/change-runs.mapping.l1.test.ts` at 30s). A failed full run marks unrun modules `not-run` in the newest journal, so rerunning failed files cannot replace it. On untouched-test timeouts alone: (1) report failed files, solo timings, and host load averages to your overseer; (2) make at most one more full run; (3) never start a third without overseer approval.
- On stale `dist/`, `spec status --update` flips untouched Nodes to `failed`: never revert; rebuild `dist/`, rerun affected Nodes via `tsx src/cli.ts verification test run spx/<node>`, and project again.

### Repository rules

- Lefthook alone for Git hooks (`prepare`, `lefthook.yml`; never Husky).
- Change dependencies with `pnpm add` / `pnpm remove`, never by editing `package.json`.
- The Maintainer resolves every pull request, Renovate's included, within three days of its opening: merged, once every check passes on the current `main` and every other condition of its merge holds, or closed with the cause. Waive no check for it. Where `renovate/stability-days` stays pending because Renovate cannot read a release date, the Maintainer's own check that the release is at least three days old takes its place.
- Move tracked files with `git mv`; remove gitignored artifacts with `pnpm run clean`.
- Replace rewritten modules whole: no legacy aliases, re-exports, or shims.
- Name this repository the product (never project), and its root `productDir` in new code.
