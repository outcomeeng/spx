# Open Issues

## Directory-scope markdown validation reads gitignored files, and a level-1 test counts them

`validateMarkdown` in `src/validation/steps/markdown.ts` builds the ignore globs of a directory target from the node-status excludes (`getExcludeGlobsForTarget`) and the configured validation-path excludes (`validationPathExcludeGlobsForTarget`) alone. No glob comes from `.gitignore`, so a gitignored markdown file under the target is validated like a tracked one. The scenario test "lists exactly the direct spec-node markdown failures exposed with node-status excludes disabled" in `tests/markdown-validation.scenario.l1.test.ts` validates the running checkout's own `spx/` through `repositoryMarkdownProject` in `testing/harnesses/validation/markdown.ts`, so its result depends on the untracked files of the worktree it runs in.

**Evidence:** on 2026-12-09, a full run in a worktree that held gitignored probe output under `spx/31-spec-domain.enabler/43-context-ingestion.enabler/probes/context-fidelity/runs/` failed that test: it expected 13 failing node directories and found 15. `tsx src/cli.ts validation markdown spx` in the same worktree reported six `spx-link-shape` errors, all in `t0.comparison.md` files of those ignored runs. Once the ignored output was moved to Trash, the next full run passed.

**Impact:** a worktree holding ignored markdown output, such as a probe run's comparison files, fails that test and the markdown gate locally while CI's fresh checkout passes, so a local full run cannot back a status projection there. A level-1 test that reads the real repository tree also reaches the file system, which the `level-one-in-memory` rule of [spx/12-test-levels.adr.md](spx/12-test-levels.adr.md) forbids.

**Settlement condition:** directory-scope markdown validation skips files that `.gitignore` excludes, evidence shows a gitignored markdown file under a validated directory yields no error, and the test that lists the tree's markdown failures runs at level 2 or over an injected in-memory tree.

## Validate builds no declaration graph, admits links 4.0 does not allow, and refuses row links

**Evidence:** `spx validation` departs from Methodology 4.0 in three ways. The source is
`versions/4.0/methodology/product-graph/` of the methodology repository at `02538a78`.

1. **No declaration graph.** `materialization/grammar.md`, section Links: Validate builds the
   declaration graph over Decision Record citations, `contracts/` links and Probe row links, and
   fails any cycle, any parent-to-child link and any `contracts/` link past its boundary.
   `relationships.md`, section Contract encapsulation, states that boundary and adds same-Index and
   higher-Index `contracts/` links.
2. **Links that 4.0 does not allow pass.** `materialization/grammar.md`, production `line-text`, holds
   for the text of an Assertion, of a rule and of an Opening alike: it admits a contract link, a
   decision link, a row link and a knowledge link, and no other link in any form. `node/decisions.md`,
   section Verification rules, allows less in a Decision Record: neither its rules nor its Opening
   link a Knowledge entry, and a rule names no Assertion. The slug of an Assertion links its own test
   file, eval rule or probe protocol and is not part of that text.
3. **Row links fail.** `materialization/grammar.md`, section Assertion links: a Probe Assertion links
   each row it observes by the row's file, with the row's slug as the fragment.

At `33c862fa9`, `git grep` finds no "declaration graph" and no "lowest-common-ancestor" in `src/`,
`testing/` or `spx/`, and the only cycle check under `src/validation/` is that of source imports in
`steps/circular.ts`. The link rule in `steps/markdown-link-shape-rule.ts` judges a link by its shape
and by whether git tracks its target, and takes a fragment for the anchor of a heading.

`tsx src/cli.ts validation markdown spx` on two throwaway 4.0 trees reported no problem and exited 0
with these links in place:

| Link                                                                                     | What 4.0 asks               |
| ---------------------------------------------------------------------------------------- | --------------------------- |
| Assertion to the spec file of a higher-Index Node, of a child, and of its own Node       | not allowed by `line-text`  |
| Assertion to a test file of its own Node                                                 | not allowed by `line-text`  |
| Assertion to a web page, and rule to a web page                                          | not allowed by `line-text`  |
| Opening of a spec to the spec file of a higher-Index Node                                | not allowed by `line-text`  |
| Rule, and Opening of an ADR, to a Knowledge entry                                        | not allowed in a record     |
| Assertion to a contract of a sibling with a higher Index, and of one with the same Index | fails                       |
| Assertion to a contract of a Node inside a sibling                                       | fails: past the boundary    |
| Assertion to a contract and to a Decision Record of a child                              | fails: parent-to-child link |
| Two Decision Records of different Nodes to each other                                    | fails: cycle                |

The links to another Node were tree-absolute. A node-local link that enters a child Node's directory
already fails through the descendant-node diagnostic of the link rule. With one link pointed at a
missing file, the command exited 1.

A Probe Assertion of `40-high.capability` with a link to
`spx/20-peer.capability/peer.spec.md#plain`, where that spec holds the row `plain`, failed with
"should have a valid fragment identifier". So did one with a link to a row of its own spec. A row
link in a cycle, to a child, or from a rule to an Assertion meets the same refusal, so the checks
that 4.0 asks for these links are untested, as is every cycle that holds a `contracts/` link.

**Impact:** in a Product that selects the 4.0 grammar, a spec that names its consumers, a contract link
that reaches past a boundary and a cycle of citations all pass the gate, and a correct Probe row link
does not.

**Settlement condition:** under a declaration that selects the 4.0 grammar, markdown validation or a
validation step of its own passes a row link of a Probe Assertion whose file holds a row with that
slug and that no case below covers, and fails each of the following, with a linked test for the pass and
for each failure:

- a cycle through Decision Record citations, through `contracts/` links, through Probe row links, and
  through a mix of them;
- a tree-absolute parent-to-child link of each of these three kinds;
- a `contracts/` link to a sibling with the same Index, to a sibling with a higher Index, and past the
  boundary that Contract encapsulation states;
- a row link whose file does not exist or holds no row with that slug;
- a link of any form in the text of an Assertion, of a rule or of an Opening that is not a contract,
  decision, row or knowledge link, such as one to a spec file without a row, to a test file or to a
  web page;
- a knowledge link in a rule or in the Opening of a Decision Record, and a row link in a rule to an
  Assertion.
