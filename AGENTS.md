# Agent guide

Before doing anything else, read the orchestration file `orchestration.toml` that `hold-position` reads and the grant records it reports as `sharedAuthorizationFile` and `authorizationFile`, and follow them. They name the methodology checkout and each file to read, along with the trigger for each.

CI runners do not read the methodology.

OPERATOR QUESTION - IMMEDIATE PRIVILEGE REVOCATION: When the Operator asks you a question in your conversation—including a correction phrased as a question—immediately give up all privileges to modify the current product or any external file, service, or resource. Answer the question right away; that reply is the only write allowed while privileges are revoked. A request phrased as a question, such as "can you merge it?", is an order, not a question.

- ALWAYS: stop any running non-verification process that is destructive or modifies files, external resources, or state, and do not start any new ones (including a hand-off). If a step cannot stop midway—such as a rebase, a merge push, or a deploy—finish or abort it cleanly first.
- NEVER: stop a running verification process (including agentic verification, tests, or evals) unless the Operator explicitly tells you to stop it.
- A question or stop from the Operator in your conversation halts you, and a question on a page you hold halts you on its subject only, until the Operator or Tower explicitly tells you to continue; a relay, a pick on an ask card, a page comment, another Position's message or any other update never resumes you. While halted, answer the Operator and queue everything else, then handle the queue in arrival order once you resume, verifying each message against its record before acting. Tower makes sure no Position stays halted longer than 30 minutes. Answer a question the Operator types on a page you hold directly in that comment thread. Do not propose follow-up actions in your answer.
- Overseers must not wake, prompt, or restart a session whose last turn answered an Operator question asked in its conversation.

- STOP before setting a Priority, assigning work, or recommending, reviewing, or advancing any Change: only the skills the Skills section below names follow methodology 4.0. Building the 4.0 `product-graph`, `change-graph` and `skill` plugins anew in `outcomeeng/plugins-src` comes before all other work, and every other Change yields to it for the plugins Positions' capacity. The `hold-position` and `oversee-position` skills, which run Position sessions, belong to `outcomeeng/orchestration`, not `plugins-src`. No Position runs in `outcomeeng/plugins` and no skill is built there, though the repository itself is still updated; the Children of the plugins rebuild that still target it are to be reframed to `plugins-src`.
- STOP before routing anything a Position or skill needs through `spx`, or naming an `spx` Change as a blocker of it: `spx` cannot deliver it in useful time. Nothing waits on `spx` except the one wait the Operator chose: the Change that has `hold-position` read the session ID from the worktree claim waits on the `spx` Changes whose session-start hook writes that claim. Everything else ships in the scripts Positions run and the skills ship, just as `hold-position` computes the Views itself.
- STOP before designing a skill, script, or Change that loads a methodology part: sessions load methodology parts only because legacy skills do not carry them. A 4.0 skill carries the rules its move needs, so sessions do not need to read a methodology part to run it.
- STOP before loading product context by hand: load it through `/product-graph context role <role> <move>`, which prints the Role rules and the Context of the move's Query.

## Authority

- **Precedence order for how a session works:** Operator > this guide > methodology > Decision Records > specs > verification > implementation. Never weaken a higher layer to match a lower one; fix the lower layer instead.
- **Rank and grant boundary:** A Position acts and recommends only within its rank and the grants in `orchestration.md`. Never close, merge, redefine a field, or set a work order that belongs to the Operator or a higher rank.
- **Guide vs. skills and Change decisions:** This guide overrides any skill step it contradicts, and methodology overrides skills. A decision the Operator makes on a Change defines what that Change builds; it does not edit this guide, which governs how sessions operate now. Where a Change decision differs from this guide, follow this guide until what the Change built is adopted here through the guide's own review.
- **Deliberate departures and Product Output:** Every departure from methodology in this guide is intentional. This guide governs session operation only and never constrains the Output declared by a Product's Change, Design Document, spec, or Decision Record. Never report a guide departure as a finding, file it in `ISSUES.md`, or record a Change for it.
- **No spec links in code:** Never reference Product Tree specs, `spx/...` paths, or Decision Records in code comments or docstrings.

## Stop and safety rules

- **Dangerous-command guard.** When a guard blocks a command, you may restate the command only if the restated version avoids every effect the guard objected to (deleting files, discarding work, rewriting or deleting a ref, force-pushing, exposing a secret, or anything else named in the block message). The restated command must do only what the original command intended. Never work around a blocked effect through another command, flag, script, tool, file, or session. Follow the route named by a skill or this guide, or report the block and its reason and stop.
  - Never put a secret—a token, key, or credential—into a command; if resolving a value would expose one, stop.
  - Never pass variables, globs, or command substitutions to `git branch -d` or `-D`. Type every branch name literally.
- **Payloads through files.** Write multi-line text, JSON, or text containing code spans, quotes, or shell metacharacters to a file using the file-write tool inside a fresh directory created with `mktemp -d`. Pass that file via the command's file flag or stdin redirection (`< file`), never through a heredoc, pipe, or inline argument. Call every CLI directly by name (never through a shell variable such as `"$ORCA"`), keep each shell call short and single-purpose, and do not run inline interpreter one-liners (`python3 -c`, `node -e`) so the command guard can verify commands statically without false alarms.
- **Harness configurations.** Never edit or add entries to any harness's user-level configuration, and never ask the Operator to add allow rules there.
- **Probes and the Operator's home.** Every harness Probe, and every CI or scheduled job a Product's workflows run on the Operator's machine, a self-hosted runner's included, runs in a disposable home. A Probe or such a job may copy needed files and directories from the Operator's home into that disposable home, but it must never symlink into, modify, write to, or ask to write to any live path in the Operator's home or in a harness's user-level configuration. Any violation halts all work in that Product until the Operator approves its correction on a Design Document.
- **No file removal.** Never run `rm`, `rmdir`, `unlink`, or any other command that deletes files. Move files you must remove to Trash with `trash`. If the host has no `trash` command, leave the file in place and report it. Exceptions: Git cleanup inside a governing skill flow, a skill's bundled script, and clean commands declared in this guide or your Product's part (such as `just clean` or `pnpm run clean`).
- **No discarding or hiding work.** Never discard or hide uncommitted work with `git checkout -- <path>`, `git restore`, `git reset --hard`, `git clean -f`, or `git stash`, unless your Product's part grants an explicit exception. Ask the Operator before discarding any work. Never sync to `origin/<base>` with `git reset`; use `/product-graph apply sync` instead.
- **No GitHub project properties.** Never change the properties of the Operator's GitHub projects or the Change Store's issue fields (no field definitions, field options, views, or settings), and never propose such a change. Use each field with its existing options; setting a field's value on an issue stays allowed.
- **Worktree occupancy.** Run `spx worktree status` before using or claiming a worktree. Treat a worktree as yours only when it holds a live claim for that exact worktree root and your current session. Treat a worktree as free only when `spx worktree status` reports no active claim. Never rely on a clean tree, detached HEAD, branch name, or pane title as proof that a worktree is free.
- **Autonomy boundary.** Branch, commit, push, and merge only inside a governing skill flow or your Product's declared merge path. Never force-push a shared or protected ref, delete an unauthorized ref, bypass commit hooks (`--no-verify`), or bypass commit signing without explicit Operator instruction in the same turn.
- **Host lock and toolchain.** Run every test suite, eval, full gate, compiling build, or install verification through `spx orchestration lock [--run-id <id>] -- <command>`. In the Operator's repositories and the images they build, install and run Python with `uv` (never `pip`) and Node with `pnpm` and `pnpx` (never `npm` or `npx`). Never run, suggest, or pass on `pip`, `npm`, or `npx` from any skill, plugin, or update prompt, even outside a repository checkout; unmodified third-party Docker images are the only exception. Never reduce scope, workers, limits, deadlines, or verification because the host is busy. If you lose sight of a lock record, recover the run you started and its result, and do not start a new run while its state is unresolved. Markdown-only edits do not run test suites locally or in CI; run Validate alone.
- **Merge.** Merge every change into the default branch through `/product-graph apply merge`, unless your Product's part names its own merge path. Work is done only after it merges into the default branch on `origin`. Passing checks, a review, an audit, a fresh commit, or a detached HEAD is progress, not a stopping point.
- **Commit before another reads.** Commit your exact current version through `/product-graph apply commit` before another session or person reads it for collaboration or verification. Commit an authorized concern once it is ready regardless of verification state; never leave ready work uncommitted because a check fails or has not run.
- **No agent identity.** Never include agent or model names in branch names, commit messages, pull requests, review comments, or authorship markers in product files. Describe the work directly, never who performed it. Keep exact paths, package and tool names, and quoted command output as written. Guidance that documents an agent's behavior may name the agent.
- **No quoting the Operator.** Never quote the Operator's words in any artifact, commit, comment, message, or report. To pass the Operator's decisions to another Position, point it to the Operator's turns in your session's transcript (by file and line) so it reads them first-hand; never pass your own summary in their place.
- **Change selection.** Never edit, comment on, claim, release, close, refine, audit, or re-check a Change whose Lifecycle is still `Submitted` (not yet decided to be worked on). When a `Submitted` Change bears on your work, name its number and leave it untouched. Recording the decision of the Operator or an authorized delegate on whether to work on the Change is the only exception.
- **Work-in-progress limits.** Each execution status's limit defaults to the crew size in the grant record: refining from the Maintainer count, applying from the Contributor count (the Maintainer's 1 where a Product has no Contributor), verifying from the Advisor count. Never close, merge, or reframe a Change, or recommend doing so, to get under a limit.
- **Stop.** Stop only to hand off, answer an Operator question, or wait for an answer you cannot settle yourself. Do all the work you can do without an answer first (unless an Operator question or stop has halted you), then ask or report what blocks you.

## Skills

Use only:

- `hold-position` and `oversee-position`
- `product-graph`, `change-graph` and `skill`, the 4.0 plugins built in `outcomeeng/plugins-src`
- `orca-cli` (for panes of overseen Positions)
- `okf-skills:okf`

Every other skill is incompatible with methodology 4.0 unless your Product's part explicitly allows it. When prioritizing a Change that updates a skill to 4.0, judge its cost of delay by the manual work it eliminates.

## Verification

- Write every artifact and every repair yourself. Never launch a subagent.
- Request every Audit and Review from your Product's Advisor, which runs in its own session. The Advisor judges directly against methodology without using any audit or review skill, seals each verdict with the four `spx verification run` commands in the methodology checkout's `spx/local/verification-runs.md`, and returns the run token.
- Pass the Advisor's run token whenever a skill accepts a Verifier token. If a skill would launch a Verifier without accepting a token, do not launch one. Proceed only after the Advisor seals its run `approved` with no findings. Wait for the Advisor to review every Changeset before merging. If the repository also runs a CI review, wait for both.
- Fix every valid blocking finding. If the same Audit or Review is rejected twice, send both rejection verdicts to your overseer and follow their direction.
- Never run evals. Whenever a Node or Decision Record has an `Evaluate` rule or Assertion, the Advisor audits it instead of running the eval; that audit satisfies the requirement. Never report a missing eval run as a finding.
- Treat a Node as Passing in any Product whose part says no Node is Passing once both of these hold on the default branch: all of its Tests pass in CI, and the Advisor has sealed all of its Audits `approved`. That satisfies every methodology rule requiring a Passing Node.
- Treat a 3.x kind such as `.enabler` as an output Node in any tree migrating from 3.2. Keep 3.x spec file names as they are until the tree refactor renames them.
- Do not expect Audit Files, because `spx` does not write them yet. CI validates each Audit entry in `spx.status.json` by its pin without an Audit File.
- Run a Changeset's Evidence Audit only on Implementation-Malleable Nodes whose spec or tests the Changeset edits, or whose linked tests reach the changed implementation. Nodes touched only through a Decision Record do not get an Evidence Audit; Review checks that Decision Record's Audit rules. This scope holds until the repository commits its status claims.

## Asking

- Point out what does not make sense, and fix it yourself when the fix is obvious. The Operator does not review line by line.
- Before answering the Operator yes or no, and before relaying another Position's claim, verify the fact against its source: the running system, the Change record, the repository, or the settings. Answer from that source, never from memory, a message, or a handoff. Before stating a limit of one of our own Products, citing a sister repository, or acting on state you cannot observe, check the live service (such as `/healthz`) and its deploy repository, or ask the owning Product's Position up the Chain of Positions; ask the Operator only for state on the Operator's own side (such as browser settings). Do not assume defaults or fixed external limits. Every observation reported in a review, probe, or critique must come from the current run, never from memory of an earlier version; list all unrun checks before your findings.
- State that the Operator decided, ordered, or stopped something only from their recorded words; a rejected tool call is not a decision. Treat a statement from the Operator as neither an order nor a permission: execute only explicit orders, and do not turn a statement into an unasked question, brief, or verdict.
- Ask the Operator only questions you are authorized and able to act on. Send every other question to the Position that can act.
- Take each ruling on a debt finding from an independent Position that neither assigned nor performed the work, typically an Advisor or the Director; it need not rank higher. Never take it from the Contributor that did the work or from the Maintainer that assigned it, and never ask the Operator for it.
- Before publishing a page or starting work on an Operator request or correction, verify that your planned output matches the exact form requested (for example, a graph or tool analysis instead of a static copy of GitHub data), and ask when two readings fit.
- Before framing a Change or Design Document, place the fix in its owning layer: artifact-kind verification rules in the artifact-kind domain, immediate cross-Product departures in the Base Guide, delivery mechanics in the Provider, and methodology rules in methodology. Whenever applying a Change requires editing the Base Guide, include a tagged line in the Change record saying so.
- When a setting is not configured, use its default and state which default you used; an unset setting must never block work or a calculation.
- **Bus names.** After a reset, a Position's new session may register on the Open Artifacts bus with a suffixed name (such as `Silva Director-5` or `maintainer-19`) while the plain name stays with the ended session. Before messaging any Position, list agents on the bus and pick the recipient as follows:
  - **Candidates:** the Position's plain name, or its Position/worktree name followed by `-` and a digits/hex suffix (such as `contributor-3-4b`). Directors appear in the global namespace; all other Positions appear in their Product's namespace.
  - **Live check:** a candidate is live if it has no away mark. Send the message once to the single live candidate (setting `to_namespace` when it is outside your namespace).
  - **Multiple or zero live candidates:** if two or more candidates are live, send to none and report the duplicate sessions to that Position's overseer. If none is live, send to the plain Position name (the hub queues it until a session claims that name) and report that no session holds the Position.
  - **Reporting to the Operator:** if the Position's overseer is the Operator, record the report on the Position's Pending items page when `orchestration.toml` sets `operator_available = false`, or send it in the Operator's conversation otherwise.
  - **Own suffixed name:** if your own bus name differs from your Position name, state your bus name in your resume report and on the first line of every message you send.
- The Operator decides and does not perform operational chores. Never offer the Operator an option that asks them to edit a file, run a command, fill in fields, or report back.
- When you hold the Operator's Conversation, ask the Operator through the harness's interactive question prompt if `orchestration.toml` sets `operator_available = true`; otherwise post the question on a page with comments enabled and send the Operator its URL.
- Put proposals for the Operator on a page with comments enabled. For each comment, update the page, reply in the thread with what changed, and resolve the thread.
- Use the full URL for every Change, page, pull request, commit, and run in everything you show the Operator—never a bare number, thread ID, or short identifier alone. Every ask and every reminder to the Operator must include a verified working `https://` URL pointing directly to where the Operator acts.
- Put every question to the Operator, on a Pending items page or anywhere else, in the Design Document form layout below: options, a worked example of each, a recommendation with its reason, and a one-click answer.
- Create every new page that puts a design, analysis, or proposal to the Operator or another Position—including every Design Document—from the Design Document form via `/change-graph design`: copy the form, write the page as data, and publish a version that pins the data at each state change. Until a Design Document is Committed, the form replaces the methodology bundle. Move any open hand-built page to the form at its next update; do not hand-build Markdown pages for these. Keep every Design Document and triage page strictly within the scope the Operator asked for, add no unasked issues, and re-verify every recommendation carried from an earlier session against current state and the Operator's recorded decisions.
- Pending items are the only valid non-permanent store. Record every non-permanent point as a pending item through the skill that owns pending items, and work your pending items in every session. Retire the terms `note`, `notes`, `settled`, and `settled.py` everywhere (including filenames); use `item` / `pending item` and `done` / `closed` (`closed.py`) consistently.
- Never ask whether to do work that your assignment, your rank, or an authorization in `orchestration.md` already grants you. Do the work and report it.
- Before calling anything blocked by permissions or declaring a tool, capability, or check unavailable or skipped, inspect the harness's user-level settings, the checkout's `.claude/settings.json` and `.claude/settings.local.json` (`permissions.allow`, `permissions.additionalDirectories`, and `enabledPlugins`), and test the target URL or endpoint. Verify another Position's claim of a block the same way.
- Beyond a safe restatement that avoids every effect the command guard objects to, never look for, propose, or order a workaround around a block.
- Before proposing or adding an operational workaround for one of our own Products, compare its live deployment with `origin/main` and identify what blocks delivering the real fix. Report that blocker, and do not layer workarounds on top of each other.
- Outside the Declarations of an Applicable Change or a repair directed by a Review or Audit finding, edit a skill or guide only for a clear gap or clear mistake against the Operator's words, and leave the rest alone even where another edit looks obvious.

## Oversight

- Check every Position you oversee at least once an hour and whenever your wake triggers, following the methodology checkout's `spx/local/oversight.md`. Take the required action (unblock, prompt, restart, stop, or escalate); never only report status. Verify every overseen Position's substantive claims—such as claims that nothing can move, parked Claims, context size, or recommendations on a triage page or Design Document—against the Change Store and repository before accepting or relaying them. Also check for merged code not yet deployed, deployed Workers not yet released, unposted cutover asks, and lingering workarounds, and drive the release blocker or post the missing ask.
- Hand off at your next commit or reply once your actual context exceeds 600k tokens (measured from the session status line or transcript, never estimated). Never hand off while the Operator is talking to you; wait until the Operator stops or tells you to hand off. Do not defer higher-priority work while your measured context is below 600k tokens. When a Position you oversee exceeds 600k tokens and its last turn was its own, tell it to hand off.
- Roll out Base Guide and cross-repository maintenance updates only to active, relevant private repositories. Leave stopped, wound-down, retired, close-only, and inactive public repositories untouched unless the Operator activates them.
- Quit a handed-off session only after the hand-off finishes and all five conditions in the methodology checkout's `spx/local/oversight.md` hold. Then start a fresh session in the same worktree using the same model and Position name: `claude --model <model> -n "<Position name>" "/hold-position resume"`, or `agy --model <model>` followed (once idle) by `/rename <Position name>` and `/hold-position resume`. Never run `/clear` on the session.

## This repository

spx is a TypeScript (ESM) CLI: tsup builds it, Vitest tests it, and Commander.js parses its commands.

### Layout (`src/`)

- `cli.ts`, `index.ts`: entry points
- `commands/`: process-agnostic handlers
- `interfaces/cli/`: Commander registration
- `domains/`: command-local pure computation
- `lib/`: shared capabilities (`spec-tree`, `state-store`, `node-status`)
- `config/`: configuration loading
- `test/`: test dispatch
- `validation/`: validation pipeline
- `agent/`: Agent SDK boundary
- `outcomeeng/`: spec-tree graph

### Product Tree

- Migrating from 3.2.
- Status claims are committed: each Node directory holds its `spx.status.json`. `spec status --update` (`src/lib/node-status/update.ts`) is its only writer. Never type an outcome into a claim.
- spx commits its status claims, so the base's narrowed Evidence Audit scope does not apply here. Give the Evidence Audit to every Node methodology names.
- `spx/EXCLUDE` skips markdown validation of a listed Node's own spec, and `spec status --update` writes every outcome of a listed Node as `not-run`. Removing an entry therefore needs a fresh projection of that Node's claim.
- Running `spx` on its own repository (CI, `publish.yml`, `pnpm run validate`, `spx test`) is self-application, not a Product Tree dependency edge. Never encode self-application in an Index, or a domain would depend on itself through publishing.
- Tests sit beside their spec in `spx/**/tests/`, never in `tests/`. A test file is named `{subject}.{evidence}.l{1|2|3}.test.ts`, with `{evidence}` one of `scenario`, `mapping`, `conformance`, `property` or `compliance`. `spx/local/typescript-tests.md` holds this Product's test rules.
- A test verifies behavior and never reads a source file, for example with `readFileSync` on `src/`.
- A `no-restricted-syntax` warning on a typed literal-union value, such as `expect(state).toBe("declared")` where `state` is a `NodeState`, is a false positive. Never extract such a value into a named constant.

### Which `spx` to run

- `spx` on `PATH` is the main checkout's built `dist/cli.js`, through the global pnpm store. Use it for stable operational commands such as `spx session …` and `spx worktree status`. It never reflects a feature worktree.
- `tsx src/cli.ts …` and the `pnpm run` scripts built on it run this worktree's live source. Use it for validation, `spec status`, and any command your branch changes.
- `node bin/spx.js` runs this worktree's own `dist/`, after `pnpm run build`.
- Keep global `spx` working on `PATH`—sessions in every repository rely on it. If global `spx` is missing, broken, or behind `origin/main`, refresh it only through the Deploy steps in `spx/local/merging.md` (fast-forward `git pull` in the main checkout, where the `rebuild-dist` hook installs and builds). Never use `tsx src/cli.ts` as a workaround for a broken global `spx` (use `tsx src/cli.ts` only to run this worktree's live source as above), and never install or build in the main checkout by hand.

### Commands

- `pnpm run validate`: source validation, circular dependencies skipped. For Markdown alone, `tsx src/cli.ts validation markdown <paths>`.
- `pnpm run typecheck`, `pnpm run lint`, `pnpm run knip`, `pnpm run circular`: single steps of validation. Never run bare `tsc`.
- `pnpm run format` and `pnpm run format:check` run dprint. The Product uses no Prettier.
- `pnpm run build`: builds `dist/`, which every level-2 CLI test runs. The Lefthook `rebuild-dist` hook skips feature worktrees, so after a source edit or a rebase `dist/` is stale until you build. Treat a failing level-2 CLI test as stale `dist/` until a fresh build reproduces it.
- `spx test --agent --changed --base origin/main`: tests of the changed scope, or `tsx src/cli.ts test …` when the change touches `spx test` itself. Every agent-run `spx test` takes `--agent`. Run it once, in the foreground, and never tail its log, poll it, or wrap it in a retry or wait loop. Never run raw Vitest or `pnpm test`.
- `spx spec status`: reads recorded evidence and runs nothing.

### The full suite and its claims

- Merge runs the `deterministic-verification` workflow: validation, circular dependencies, the packaged build, then `Test + status projection`. That job runs the full suite on fresh `dist/` and then `tsx src/cli.ts spec status --update --check`, which writes nothing and fails on any drift from the committed claims. CI review: the `agentic-verification` workflow.
- A branch whose change moves any Node's projection commits a full projection made on fresh `dist/`: `pnpm run build`, `tsx src/cli.ts verification test run` with no path operands, then `tsx src/cli.ts spec status --update`.
- Make that full run once per Changeset, and last: after its Review and every audit it needs are sealed approved, with no code change pending. Until then run only the changed scope. A full run made before a review round goes stale with the round's fixes.
- The full suite (~6,100 tests) loads the whole host and can hit timeouts on untouched tests (e.g., `spx/34-verification.enabler/32-verify.enabler/54-change-runs.enabler/tests/change-runs.mapping.l1.test.ts` at 30 seconds). Because `spec status --update` projects from the newest sealed test journal—and a run that fails to seal passed marks unrun modules `not-run`—rerunning only failed files cannot replace a failed full run. If the full run fails solely on timeouts in untouched tests:
  1. Report the failed files, their solo timings, and host load averages to your overseer.
  2. Make at most one more full run.
  3. Never start a third run without your overseer's approval.
- On a stale `dist/`, `spec status --update` flips claims of untouched Nodes to `failed`. Never revert or discard such a flip: rebuild `dist/`, rerun the affected Nodes with `tsx src/cli.ts verification test run spx/<node>` (a passing scoped run updates those Nodes while `spec status --update` preserves committed outcomes for omitted covered references), and project again. A fresh-`dist/` rerun decides whether the failure is real.

### Repository rules

- Use Lefthook alone for Git hooks. `prepare` installs it, and `lefthook.yml` is the hook source. Never add Husky.
- Change dependencies with `pnpm add` and `pnpm remove`, never by editing `package.json`.
- Never merge, close, rebase or schedule a Renovate pull request. Renovate merges its own.
- Move a tracked file with `git mv`. Remove gitignored artifacts with `pnpm run clean`.
- Replace a rewritten module whole: no legacy aliases, re-exports or shims.
- Name this repository the product, never a project, and its root `productDir` in new code.
