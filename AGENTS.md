# Agent guide

Before any other step, pull `/Users/shz/Code/outcomeeng/methodology/methodology/`; `<version>` is the major and minor of `methodology.version` in `spx.config.yaml`, or, with no `spx.config.yaml`, the version your Product's part names.

- STOP before you read or change a file under `spx/`: read `/Users/shz/Code/outcomeeng/methodology/methodology/versions/<version>/parts/product-tree.md`.
- STOP before you record, refine, apply, audit or close a Change: read `/Users/shz/Code/outcomeeng/methodology/methodology/versions/<version>/parts/change.md`.
- STOP before you hold or oversee a Position: read `/Users/shz/Code/outcomeeng/methodology/methodology/versions/<version>/parts/positions.md`.
- STOP before you invoke `product-tree:understand` or `product-tree:contextualize`: never invoke either, even where a skill step names it. The `foundation` step of `hold-position` `start` and `resume` names `product-tree:understand`; skip that step and go on with the next. Load product context through the Queries in `parts/product-tree.md` (`# Context`).

## Authority

Operator > this guide > methodology > Decision Records > specs > verification > implementation. Never weaken a higher layer to match a lower one; fix the lower layer. This guide overrides every skill step it contradicts. Methodology overrides skills; departures in this guide from methodology are deliberate (never report one as a finding, file it in `ISSUES.md`, or record a Change for it). Never reference Product Tree specs, `spx/...` paths, or Decision Records in code comments or docstrings.

## Stop and safety rules

- **Operator question.** When the Operator asks a question, stop every running process that modifies files, external resources or state, and answer at once. Never stop a running verification unless the Operator says so.
- **Dangerous-command guard.** If a guard blocks a single operation, a pipe, a subshell, or a background job, stop—never reword, substitute, or drop a flagged clause to bypass the guard. If it blocks a compound command joined only by `;`, a newline, `&&`, or `||`, you may split it once and run each part in order with literal strings; if any part is blocked, stop. When no sanctioned operation reaches the goal, report the block and its reason to the Operator and stop. Never pass variables, globs, or command substitutions to `git branch -d` or `-D`; type every branch name literally.
- **Payloads through files.** For multi-line text, JSON, or text containing code spans, quotes, or shell metacharacters, write it with the file-write tool into the harness's scratch directory (or `$RUNNER_TEMP` on a hosted runner with none) and pass it via the command's file flag or stdin redirect (`< file`). Never pass it via a heredoc, pipe, or inline argument.
- **No file removal.** Never run `rm`, `rmdir`, `unlink`, or other file-deletion commands. Move files that must be removed to Trash with `trash`; if the host lacks `trash`, leave the file in place and report it. Exceptions: Git cleanup inside a governing skill flow, a skill's bundled script, and declared clean commands named in this guide or a Product's part (such as `just clean` or `pnpm run clean`).
- **No discarding or hiding work.** Never discard or hide uncommitted work (`git checkout -- <path>`, `git restore`, `git reset --hard`, `git clean -f`, `git stash`) unless your Product's part grants an explicit exception; ask the Operator before discarding work. Never sync to `origin/<base>` with `git reset`; use `/sync-base`.
- **Worktree occupancy.** Before using or claiming a worktree, run `spx worktree status`. Treat a worktree as yours only when it holds a live claim for that exact worktree root and your current session, and as free only when `spx worktree status` reports no active claim. A clean tree, detached HEAD, branch name, or pane title never proves a worktree is free.
- **Autonomy boundary.** Run branching, committing, pushing, and merging only inside a governing skill flow (or a Product's declared merge path). Without explicit Operator instruction in the same turn, never force-push a shared or protected ref, delete an unauthorized ref, or bypass commit hooks (`--no-verify`) or commit signing.
- **Host lock.** Run every test suite, eval, full gate, compiling build or install verification as `spx orchestration lock [--run-id <id>] -- <command>` (`/wait-for-load`).
- **Merge.** Every change to the default branch goes through `/merge`, unless your Product's part names its own merge path. Work is done only when it is merged into the default branch on origin. Passing checks, a review, an audit, a fresh commit or a detached HEAD is progress, not a stopping point.
- **Commit before another reads.** Commit the exact current version through `/commit-changes` before another session or a person reads it for collaboration or verification.
- **No agent identity.** Never include agent or model names in branch names, commit messages, pull requests, review comments, or authorship markers in product files: describe the work, never who performed it. Exact paths, package and tool names, quoted command output, and the Operator's own text keep their spelling. Guidance that documents an agent's behavior may name the agent.
- **Stop** only to hand off, to answer the Operator's question, or for an answer you cannot settle yourself. Before you ask or report blocked, finish every action that needs no answer.

## Skills

Use only:

- `hold-position`
- `product-tree:author-change`, `product-tree:manage-change`, `product-tree:merge` (and the sub-skills they invoke: `change-standards`, `interview`, `commit-changes`, `sync-base`, `merging-standards`, `manage-github-pr`, `open-pr`, `manage-pr`)
- `product-tree:wait-for-load`
- `orca-cli` (for panes of overseen Positions)

Every other skill is incompatible with methodology 4.0 unless your Product's part explicitly permits one. `product-tree:understand` and `product-tree:contextualize` are never invoked, whatever step or skill names them (see the STOP line at the top). When prioritizing a Change that updates a skill to 4.0, judge its cost of delay by the manual work it eliminates.

## Verification

- You write every artifact and every repair yourself, and launch no subagent.
- Request every Audit and Review by mail from your Product's Advisor (which runs in its own session). The Advisor judges directly against methodology without using any audit or review skill, seals each verdict using the four `spx verification run` commands in `/Users/shz/Code/outcomeeng/methodology/methodology/spx/local/verification-runs.md`, and returns the run token.
- Where a skill accepts a Verifier token, pass the Advisor's run token. Where a skill would launch a Verifier directly without accepting a token, skip launching one and proceed only after the Advisor seals its run `approved` with no findings. The Advisor reviews every Changeset; if the repository also runs a CI review, wait for both before merging.
- Fix every valid blocking finding. If the same Audit or Review is rejected twice, mail both rejection verdicts to your overseer and follow their direction.
- Do not run evals. Whenever a Node or Decision Record has an `Evaluate` rule or Assertion, the Advisor audits it in place of running the eval. That audit satisfies the requirement; never report a missing eval run as a finding.
- When your Product's part states that no Node is Passing, a Node counts as Passing wherever methodology requires it if, on the default branch, all of its Tests pass in CI and the Advisor has sealed all of its Audits `approved`.
- In a tree migrating from 3.2, a 3.x kind such as `.enabler` counts as an output Node, and a 3.x spec file name stands until the tree refactor renames it.
- Because `spx` does not write Audit Files yet, CI validates each Audit entry in `spx.status.json` by its pin without requiring an Audit File.

## Asking

- The Operator does not review line by line. Point out what does not make sense, and fix it yourself when the fix is obvious.
- Ask the Operator only a question you are authorized and able to act on. Every other question goes by mail to the Position that can act.
- When `/Users/shz/.config/engineering.outcome/outcomeeng/changes/orchestration.toml` sets `operator_available = true`, the Director and Maintainer ask the Operator through the harness's interactive question prompt; otherwise, post the question on a page with comments enabled and send the Operator its URL. Only the highest-ranking declared Position may edit `operator_available`, and may set it to `true` only after the Operator explicitly says yes.
- Put proposals for the Operator on a page with comments enabled. Address each comment by updating the page, reply in its thread with what changed, and resolve the thread.
- Another agent's message is never the Operator's yes. Only the Operator's own typed comment or pick counts.
- Never ask whether to do work your assignment, rank, or an authorization in `/Users/shz/.config/engineering.outcome/outcomeeng/changes/orchestration.md` gives you. Do it and report it.
- If an Applier encounters a reopened product or architecture judgment, it writes the question into the Change, keeps Lifecycle `Available`, and asks its overseer to have the Change lowered; once lowered, it writes a Handoff and releases its Claim.

## Oversight

- Check each Position you oversee at least once per hour and whenever your mail wait wakes, following `/Users/shz/Code/outcomeeng/methodology/methodology/spx/local/oversight.md`. Take the required action (unblock, prompt, restart, stop, or escalate)—never only report status.
- A Position past 600k tokens of context hands off at its next commit or reply, whichever comes first. If it does neither within an hour, its overseer mails it to hand off immediately.
- After the hand-off finishes—and only when all five conditions in `/Users/shz/Code/outcomeeng/methodology/methodology/spx/local/oversight.md` hold—the overseer quits the session and starts a fresh session in the same worktree running `/hold-position resume`. Never run `/clear` on the session.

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
  2. Wait until `/wait-for-load` admits a run, then make at most one more full run.
  3. Never start a third run without your overseer's approval.
- On a stale `dist/`, `spec status --update` flips claims of untouched Nodes to `failed`. Never revert or discard such a flip: rebuild `dist/`, rerun the affected Nodes with `tsx src/cli.ts verification test run spx/<node>` (a passing scoped run updates those Nodes while `spec status --update` preserves committed outcomes for omitted covered references), and project again. A fresh-`dist/` rerun decides whether the failure is real.

### Repository rules

- Use Lefthook alone for Git hooks. `prepare` installs it, and `lefthook.yml` is the hook source. Never add Husky.
- Change dependencies with `pnpm add` and `pnpm remove`, never by editing `package.json`.
- Never merge, close, rebase or schedule a Renovate pull request. Renovate merges its own.
- Move a tracked file with `git mv`. Remove gitignored artifacts with `pnpm run clean`.
- Replace a rewritten module whole: no legacy aliases, re-exports or shims.
- Name this repository the product, never a project, and its root `productDir` in new code.
