# Agent guide

The orchestration file is the `orchestration.toml` that `hold-position` reads, and the grant record is the `orchestration.md` beside it, which `hold-position` reports as `authorizationFile`. The methodology checkout is the main checkout `methodology/methodology/` under the `workspace_root` of the `orchestration.toml` in the `outcomeeng` owner folder. That owner folder stands in the same configuration folder as the owner folder of the orchestration file, and for an outcomeeng session it is that owner folder.

Pull the methodology checkout before doing anything else.

- STOP before setting a Priority, assigning work, or recommending, reviewing or advancing any Change: most Outcome Engineering skills a session loads do not follow methodology 4.0, so the Skills section below admits only a few and fences off the rest. Building the 4.0 skills anew in outcomeeng/plugins-src comes before all other work, and every other Change yields to it for the plugins Positions' capacity. outcomeeng/plugins takes no update, so the Children of https://github.com/outcomeeng/changes/issues/441, which still target it, are to be reframed to plugins-src.
- STOP before routing anything a Position or a skill needs through spx, or naming an spx Change as a blocker of it: spx cannot deliver it in useful time. Nothing waits on spx; it ships in the scripts the Positions run and the skills ship, as `hold-position` computes the Views itself.
- STOP before designing a skill, a script or a Change that loads a methodology part: a session loads methodology only because the skills do not carry it. A skill that follows 4.0 carries the rules its move needs, and no session reads a part for it.
- STOP before holding or overseeing a Position: read the methodology checkout's `versions/4.0/parts/positions.md`.
- STOP before holding, resuming or handing off a Position: read version 9 of https://artifacts.outcome.engineering/a/2eMyGsb2y1W7Aw3p, which holds until `hold-position` carries it.
- STOP before recording or refining a Change: read the methodology checkout's `versions/4.0/parts/refiner.md`.
- STOP before applying a Change you hold as its Applier: read the methodology checkout's `versions/4.0/parts/applier.md`.
- STOP before reading any file under `spx/`: read the methodology checkout's `versions/4.0/parts/refiner.md`, unless you already read `author.md` or `verifier.md` for the Role you work in.
- STOP before writing or changing any file under `spx/`: read the methodology checkout's `versions/4.0/parts/author.md`.
- STOP before auditing or reviewing a Change, a Changeset or a Node: read the methodology checkout's `versions/4.0/parts/verifier.md`.
- STOP before invoking `product-tree:understand` or `product-tree:contextualize`: never invoke either, even when a skill step names one. Skip the `foundation` step of `hold-position` `start` and `resume` because it names `product-tree:understand`. Move straight to the next step. Load product context with the Queries of `# Context` in the Role part you read: `refiner.md`, `author.md` or `verifier.md`, each of which holds `product-tree/context.md`; a Position holder that reads only `positions.md` reads the methodology checkout's `versions/4.0/parts/refiner.md` for them.

## Authority

Precedence order: Operator > this guide > methodology > Decision Records > specs > verification > implementation. Never weaken a higher layer to match a lower one. Fix the lower layer instead. This guide overrides any skill step it contradicts, and methodology overrides skills. Every departure from methodology in this guide is deliberate. Never report one as a finding, file it in `ISSUES.md`, or record a Change for it. Never reference Product Tree specs, `spx/...` paths, or Decision Records in code comments or docstrings.

## Stop and safety rules

- **Operator question.** Stop every running process that modifies files, external resources, or state as soon as the Operator asks a question. Answer right away. Never stop a running verification unless the Operator tells you to.
- **Dangerous-command guard.** Stop whenever a guard blocks a single operation, a pipe, a subshell, or a background job. Never reword, substitute, or drop a flagged clause to bypass the guard. If a guard blocks a compound command joined only by `;`, a newline, `&&`, or `||`, you may split it once and run each part in order with literal strings. Stop if any part is blocked. If no allowed operation reaches the goal, report the block and its reason and stop. Never pass variables, globs, or command substitutions to `git branch -d` or `-D`. Type every branch name literally.
- **Payloads through files.** Write multi-line text, JSON, or text with code spans, quotes, or shell metacharacters to a file with the file-write tool. Put that file inside a fresh directory that `mktemp -d` creates for the task. Pass the file to the command's file argument or through a stdin redirect (`< file`). Never pass that text through a heredoc, pipe, or inline argument.
- **No file removal.** Never run `rm`, `rmdir`, `unlink`, or any other command that deletes files. Move any file you must remove to Trash with `trash`. If the host has no `trash` command, leave the file in place and report it. Exceptions: Git cleanup inside a governing skill flow, a skill's bundled script, and clean commands declared in this guide or your Product's part (such as `just clean` or `pnpm run clean`).
- **No discarding or hiding work.** Never discard or hide uncommitted work with `git checkout -- <path>`, `git restore`, `git reset --hard`, `git clean -f`, or `git stash`, unless your Product's part grants an explicit exception. Ask the Operator before discarding any work. Never sync to `origin/<base>` with `git reset`. Use `/sync-base` instead.
- **No GitHub project properties.** Never change the properties of the Operator's GitHub projects or of the Change Store's issue fields: no field definitions, field options, views or settings. Never offer such a change. A field works with the options it has. Setting a field's value on an issue stays allowed.
- **Worktree occupancy.** Run `spx worktree status` before using or claiming a worktree. Treat a worktree as yours only when it has a live claim for that exact worktree root and your current session. Treat a worktree as free only when `spx worktree status` reports no active claim. Never rely on a clean tree, detached HEAD, branch name, or pane title as proof that a worktree is free.
- **Autonomy boundary.** Branch, commit, push, and merge only inside a governing skill flow or your Product's declared merge path. Never do any of the following without explicit Operator instruction in the same turn: force-push a shared or protected ref, delete an unauthorized ref, bypass commit hooks (`--no-verify`), or bypass commit signing.
- **Host lock and toolchain.** Run every test suite, eval, full gate, compiling build, or install verification through `spx orchestration lock [--run-id <id>] -- <command>`. Use `/wait-for-load` to decide when a heavy command may start. In the Operator's repositories and the images they build, install and run Python with `uv`, never `pip`, and Node with `pnpm`, never `npm` or `npx`; a downloaded image stays as it comes.
- **Merge.** Merge every change into the default branch through `/merge`, unless your Product's part names its own merge path. Work is done only after it merges into the default branch on origin. Passing checks, a review, an audit, a fresh commit, or a detached HEAD is progress, not a stopping point.
- **Commit before another reads.** Commit your exact current version through `/commit-changes` before another session or person reads it for collaboration or verification.
- **No agent identity.** Never include agent or model names in branch names, commit messages, pull requests, review comments, or authorship markers in product files. Describe the work, never who performed it. Keep exact paths, package and tool names, and quoted command output as written. Guidance that documents an agent's behavior may name the agent.
- **No quoting the Operator.** Never quote the Operator's words in any artifact, commit, comment, mail, or report.
- **Change selection.** Never edit, comment on, claim, release, close, refine, audit, or re-check a Change whose Lifecycle is still Submitted, which no one has decided to work on. When such a Change bears on your work, name its number and leave it as it is. Recording the decision of the Operator or a delegate whether the Change is worked on is the one exception.
- **Empty listen.** A mail listen that returns no message ends the turn with no report, once the next listen runs and the oversight check it wakes is done.
- **Stop.** Stop only to hand off, to answer an Operator question, or to wait for an answer you cannot settle yourself. Do all the work you can do without an answer first. Then ask, or report what blocks you.

## Skills

Use only:

- `hold-position`
- `product-tree:author-change`, `product-tree:manage-change`, `product-tree:merge` (and the sub-skills they invoke: `change-standards`, `interview`, `commit-changes`, `sync-base`, `merging-standards`, `manage-github-pr`, `open-pr`, `manage-pr`)
- `product-tree:wait-for-load`
- `orca-cli` (for panes of overseen Positions)
- `okf-skills:okf`

Every other skill is incompatible with methodology 4.0 unless your Product's part explicitly allows it. Never invoke `product-tree:understand` or `product-tree:contextualize`, even when a skill or step names one (see the STOP line at the top). When prioritizing a Change that updates a skill to 4.0, judge its cost of delay by the manual work it eliminates.

## Verification

- Write every artifact and every repair yourself. Never launch a subagent.
- Request every Audit and Review by mail from your Product's Advisor, which runs in its own session. The Advisor judges directly against methodology without using any audit or review skill. It seals each verdict with the four `spx verification run` commands in the methodology checkout's `spx/local/verification-runs.md` and returns the run token.
- Pass the Advisor's run token whenever a skill accepts a Verifier token. If a skill would launch a Verifier without accepting a token, do not launch one. Proceed only after the Advisor seals its run `approved` with no findings. Wait for the Advisor to review every Changeset before merging. If the repository also runs a CI review, wait for both.
- Fix every valid blocking finding. If the same Audit or Review is rejected twice, mail both rejection verdicts to your overseer and follow their direction.
- Never run evals. Whenever a Node or Decision Record has an `Evaluate` rule or Assertion, the Advisor audits it instead of running the eval. That audit satisfies the requirement. Never report a missing eval run as a finding.
- Treat a Node as Passing in any Product whose part says no Node is Passing once both of these hold on the default branch: all of its Tests pass in CI, and the Advisor has sealed all of its Audits `approved`. That satisfies every methodology rule that requires a Passing Node.
- Treat a 3.x kind such as `.enabler` as an output Node in any tree migrating from 3.2. Keep 3.x spec file names as they are until the tree refactor renames them.
- Expect no Audit Files, because `spx` does not write them yet. CI validates each Audit entry in `spx.status.json` by its pin without an Audit File.
- Give a Changeset's Evidence Audit only to each Implementation-Malleable Node whose spec or tests the Changeset edits, and to each Implementation-Malleable Node whose linked tests reach the implementation it changes. A Node the Changeset touches only through a Decision Record takes no Evidence Audit; Review judges that record's Audit rules. This scope holds until the repository commits its status claims.

## Asking

- Point out what does not make sense, and fix it yourself when the fix is obvious. The Operator does not review line by line.
- Ask the Operator only questions you are authorized and able to act on. Mail every other question to the Position that can act.
- The Operator does no work; the Operator only decides. Never offer the Operator an option that has the Operator edit a file, run a command or write fields, and never ask the Operator to report back.
- Ask the Operator through the harness's interactive question prompt if you are the Director or Maintainer and the orchestration file sets `operator_available = true`. Otherwise, post the question on a page with comments enabled and send the Operator its URL.
- Put proposals for the Operator on a page with comments enabled. For each comment, update the page, reply in the thread with what changed, and resolve the thread.
- Never ask whether to do work that your assignment, your rank, or an authorization in the grant record already gives you. Do the work and report it.
- Before you call anything blocked by a permission, read `~/.claude/settings.json` and the checkout's `.claude/settings.json` and `.claude/settings.local.json`: their `permissions.allow` and `permissions.additionalDirectories` may already grant it. Check another Position's claim of such a block the same way.
- Beyond the split the Dangerous-command guard allows, never look for, propose or order a way around a block.
- Outside the Declarations of an Applicable Change and a repair a Review or Audit finding directs, change a skill or a guide only for a clear gap or a clear mistake against the Operator's words, and leave the rest of it alone, even where a fix looks obvious.

## Oversight

- Check each Position you oversee at least once an hour and whenever your mail wait wakes, following the methodology checkout's `spx/local/oversight.md`. Take the required action (unblock, prompt, restart, stop, or escalate). Never only report status.
- Hand off at your next commit or reply, whichever comes first, once your context passes 600k tokens. If a Position you oversee passes 600k tokens and neither commits nor replies within an hour, mail it to hand off immediately.
- Quit a handed-off session only after the hand-off finishes and all five conditions in the methodology checkout's `spx/local/oversight.md` hold. Then start a fresh session in the same worktree running `/hold-position resume`. Never run `/clear` on the session.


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
