# Open Issues

## Directory-scope markdown validation reads gitignored files, and a level-1 test counts them

`validateMarkdown` in `src/validation/steps/markdown.ts` builds the ignore globs of a directory target from the node-status excludes (`getExcludeGlobsForTarget`) and the configured validation-path excludes (`validationPathExcludeGlobsForTarget`) alone. No glob comes from `.gitignore`, so a gitignored markdown file under the target is validated like a tracked one. The scenario test "lists exactly the direct spec-node markdown failures exposed with node-status excludes disabled" in `tests/markdown-validation.scenario.l1.test.ts` validates the running checkout's own `spx/` through `repositoryMarkdownProject` in `testing/harnesses/validation/markdown.ts`, so its result depends on the untracked files of the worktree it runs in.

**Evidence:** on 2026-12-09, a full run in a worktree that held gitignored probe output under `spx/31-spec-domain.enabler/43-context-ingestion.enabler/probes/context-fidelity/runs/` failed that test: it expected 13 failing node directories and found 15. `tsx src/cli.ts validation markdown spx` in the same worktree reported six `spx-link-shape` errors, all in `t0.comparison.md` files of those ignored runs. Once the ignored output was moved to Trash, the next full run passed.

**Impact:** a worktree holding ignored markdown output, such as a probe run's comparison files, fails that test and the markdown gate locally while CI's fresh checkout passes, so a local full run cannot back a status projection there. A level-1 test that reads the real repository tree also reaches the file system, which the `level-one-in-memory` rule of [spx/12-test-levels.adr.md](spx/12-test-levels.adr.md) forbids.

**Settlement condition:** directory-scope markdown validation skips files that `.gitignore` excludes, evidence shows a gitignored markdown file under a validated directory yields no error, and the test that lists the tree's markdown failures runs at level 2 or over an injected in-memory tree.
