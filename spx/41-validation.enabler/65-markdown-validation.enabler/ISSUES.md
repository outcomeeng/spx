# Open Issues

## Directory-scope markdown validation reads gitignored files, and a level-1 test counts them

`validateMarkdown` in `src/validation/steps/markdown.ts` builds the ignore globs of a directory target from the node-status excludes (`getExcludeGlobsForTarget`) and the configured validation-path excludes (`validationPathExcludeGlobsForTarget`) alone. No glob comes from `.gitignore`, so a gitignored markdown file under the target is validated like a tracked one. The scenario test "lists exactly the direct spec-node markdown failures exposed with node-status excludes disabled" in `tests/markdown-validation.scenario.l1.test.ts` validates the running checkout's own `spx/` through `repositoryMarkdownProject` in `testing/harnesses/validation/markdown.ts`, so its result depends on the untracked files of the worktree it runs in.

**Evidence:** on 2026-12-09, a full run in a worktree that held gitignored probe output under `spx/31-spec-domain.enabler/43-context-ingestion.enabler/probes/context-fidelity/runs/` failed that test: it expected 13 failing node directories and found 15. `tsx src/cli.ts validation markdown spx` in the same worktree reported six `spx-link-shape` errors, all in `t0.comparison.md` files of those ignored runs. Once the ignored output was moved to Trash, the next full run passed.

**Impact:** a worktree holding ignored markdown output, such as a probe run's comparison files, fails that test and the markdown gate locally while CI's fresh checkout passes, so a local full run cannot back a status projection there. A level-1 test that reads the real repository tree also reaches the file system, which the `level-one-in-memory` rule of [spx/12-test-levels.adr.md](spx/12-test-levels.adr.md) forbids.

**Settlement condition:** directory-scope markdown validation skips files that `.gitignore` excludes, evidence shows a gitignored markdown file under a validated directory yields no error, and the test that lists the tree's markdown failures runs at level 2 or over an injected in-memory tree.

## Validate builds no declaration graph and admits links the 4.0 grammar does not

**Evidence:** Methodology 4.0 asks Validate for two checks that `spx validation` does not make. The
source is `versions/4.0/methodology/product-graph/` of the methodology repository at `02538a78`.

- `materialization/grammar.md`, section Links: Validate builds the declaration graph over Decision
  Record citations, `contracts/` links and Probe row links, and fails any cycle, any parent-to-child
  link and any `contracts/` link past its boundary. `relationships.md`, section Contract
  encapsulation, adds same-Index and higher-Index `contracts/` links.
- `materialization/grammar.md`, production `line-text`: the text of an Assertion, a rule or an Opening
  holds a contract link, a decision link, a row link or a knowledge link, and no other. A link to
  another Node's spec file is none of these.

At `33c862fa9`, `git grep` finds no "declaration graph" and no "lowest-common-ancestor" in `src/`,
`testing/` or `spx/`, and the only cycle check under `src/validation/` is that of source imports in
`steps/circular.ts`. The link rule in `steps/markdown-link-shape-rule.ts` judges a link by its shape
and by whether git tracks its target.

`tsx src/cli.ts validation markdown spx` on a throwaway 4.0 tree reported no problem and exited 0.
The spec of `20-low.capability` in that tree held these links, each written tree-absolute from `spx/`,
and the two Decision Records cited each other:

| Link from `20-low.capability`                                   | What 4.0 asks                         |
| --------------------------------------------------------------- | ------------------------------------- |
| the spec file of `40-high.capability`                           | not a link the grammar admits         |
| the spec file of its child `30-child.capability`                | not a link the grammar admits         |
| a contract of `40-high.capability`                              | fails: higher Index                   |
| a contract of `50-inner.capability` inside `40-high.capability` | fails: past the boundary of a sibling |
| a Decision Record of `40-high.capability`, which cites back     | fails: cycle                          |

The tree tested no other case of the two checks.

With one of these links pointed at a missing file, the same command exited 1. A node-local link that
enters a child Node's directory already fails through the descendant-node diagnostic of the link rule.

**Impact:** a spec that names its consumers, a contract link that reaches past a boundary and a cycle
of citations all pass the gate of every Product that uses `spx validation`.

**Settlement condition:** under a declaration that selects the 4.0 grammar, markdown validation or a
validation step of its own fails each of the following in its tree-absolute form, with a linked test
for each:

- a cycle through Decision Record citations, through `contracts/` links, through Probe row links, and
  through a mix of them;
- a parent-to-child link of each of these three kinds;
- a `contracts/` link to a same Index, to a higher Index, and past the boundary of a sibling;
- a link in the text of an Assertion, a rule or an Opening that is not a contract, decision, row or
  knowledge link, such as one to the spec file of a consumer or a child.
