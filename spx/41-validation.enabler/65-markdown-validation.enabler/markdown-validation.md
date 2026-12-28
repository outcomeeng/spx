---
id: 01a2297a-635c-70ef-880a-b2224070aba4
malleability: spec
---

# Markdown Validation

PROVIDES markdownlint-cli2-based link integrity and structural quality checking for markdown files in `spx/` and `docs/`
SO THAT `spx validation all` and `spx validation markdown`
CAN catch broken cross-references and structural defects before they reach the repository

## Assertions

### Test.Compliance: openings and front matter

- required-openings: ALWAYS: a product spec or Product Vision (root `<name>.product.md`, root `<name>.spec.md` declaring `kind: product`, or `<slug>.product.md` / migration-compatible `<slug>.spec.md` inside `<index>-<slug>.product`) carries no required opening, every ADR and PDR carries its decision statement — the first prose paragraph after its title — at every methodology version, and every output-node spec carries the opening resolved from its registered kind or parent kind.
- context-renderable-failures: ALWAYS: context-renderable Markdown fails validation when an ADR or PDR has no decision statement, a required output-node opening is absent or malformed, an admitted output-node kind has no resolvable opening, front matter is malformed, a node spec's `id` is absent from a canonical-form 4.0 spec (`*.spec.md`, `<slug>.product.md` inside `<index>-<slug>.product`, or root `<name>.product.md` under a pure 4.0 declaration or declaring `kind: product`; a 3.x root `<name>.product.md` without `id` remains admitted while `methodology.migratingFrom` is on `3.x`), is not a UUIDv7 in canonical lowercase hyphenated form, or repeats another node spec's `id`, an explicit `malleability` value is unsupported, strict UTF-8 decoding fails, a Markdown decision citation is unresolved, or an outcome-record filename differs from its owning node slug.

### Test.Scenario: node identity

- [missing-id](tests/markdown-validation.scenario.l1.test.ts):
  - Given a canonical-form node spec inside `spx/` whose front matter carries no `id`
  - When validation runs
  - Then an error is reported naming the file
- [untracked-missing-id](tests/markdown-validation.scenario.l1.test.ts):
  - Given a canonical-form node spec inside `spx/` that git does not track and whose front matter carries no `id`
  - When validation runs in a git repository
  - Then an error is reported naming the file
- [untracked-malformed-id](tests/markdown-validation.scenario.l1.test.ts):
  - Given a node spec inside `spx/` that git does not track and whose `id` is not a UUIDv7 in canonical lowercase hyphenated form
  - When validation runs in a git repository
  - Then an error is reported naming the file, the line of the `id`, and the value
- [malformed-id](tests/markdown-validation.scenario.l1.test.ts):
  - Given a node spec inside `spx/` whose `id` is not a UUIDv7 in canonical lowercase hyphenated form
  - When validation runs
  - Then an error is reported naming the file, the line of the `id`, and the value
- [duplicate-id](tests/markdown-validation.scenario.l1.test.ts):
  - Given two node specs inside `spx/` that carry one `id`
  - When validation runs
  - Then an error is reported for each spec naming the file, the line of the `id`, and the other spec's path
- [partly-tracked-duplicate-id](tests/markdown-validation.scenario.l1.test.ts):
  - Given two node specs inside `spx/` that carry one `id` and of which git tracks only one
  - When validation runs in a git repository
  - Then an error is reported for each spec naming the file, the line of the `id`, and the other spec's path
- [prior-form-without-id](tests/markdown-validation.scenario.l1.test.ts):
  - Given a prior-form node spec with no `id`
  - When validation runs
  - Then no error is reported for the missing `id`
- [product-vision-missing-id](tests/markdown-validation.scenario.l1.test.ts):
  - Given a `<slug>.product.md` inside a 4.0 `<index>-<slug>.product` directory, or a root `<name>.product.md` under a pure 4.0 declaration (with no `methodology.migratingFrom`) or declaring `kind: product`, whose front matter carries no `id`
  - When validation runs
  - Then an error is reported naming the file
- [migrating-root-product-without-id](tests/markdown-validation.scenario.l1.test.ts):
  - Given a 3.x root `<name>.product.md` carrying neither `kind: product` nor `id` under a migrating declaration (`methodology.version` on `4.0` with `methodology.migratingFrom` on `3.x`)
  - When validation runs
  - Then no error is reported for the missing `id`

### Test.Scenario: links

- [valid-relative-link](tests/markdown-validation.scenario.l1.test.ts):
  - Given a markdown file with a valid relative link to an existing file
  - When validation runs
  - Then no error is reported for that link
- [broken-relative-link](tests/markdown-validation.scenario.l1.test.ts):
  - Given a markdown file with a relative link to a non-existent file
  - When validation runs
  - Then an error is reported identifying the file, line number, and broken target
- [valid-heading-fragment](tests/markdown-validation.scenario.l1.test.ts):
  - Given a markdown file with a valid heading fragment reference (e.g., `./file.md#heading`)
  - When validation runs
  - Then no error is reported
- [broken-heading-fragment](tests/markdown-validation.scenario.l1.test.ts):
  - Given a markdown file with a heading fragment referencing a non-existent heading
  - When validation runs
  - Then an error is reported
- [colon-in-path](tests/markdown-validation.scenario.l1.test.ts):
  - Given a markdown file path contains a colon
  - When markdownlint reports an error for that file
  - Then markdown validation reports the file, line number, and rule detail instead of dropping the error
- [tree-absolute-link](tests/markdown-validation.scenario.l1.test.ts):
  - Given a markdown file inside `spx/` with a tree-absolute link (e.g., `spx/foo.md`)
  - When `spx validation markdown` runs
  - Then the link resolves from the product root

### Test.Scenario: command

- [default-directories](tests/markdown-validation.scenario.l1.test.ts):
  - Given `spx/` and `docs/` directories exist
  - When `spx validation markdown` runs with no arguments
  - Then both directories are validated
- [directory-operand](tests/markdown-validation.scenario.l1.test.ts):
  - Given `spx/` is supplied as a positional operand
  - When validation runs
  - Then only the specified directory is validated
- [pipeline-step](tests/markdown-validation.scenario.l1.test.ts):
  - Given a directory whose Markdown fails validation
  - When `spx validation all` runs on it
  - Then markdown validation executes as a step and its failure fails the pipeline
- [command-registered](tests/markdown-validation.scenario.l1.test.ts):
  - Given the `spx` CLI
  - When a user runs `spx validation markdown`
  - Then the command is registered and executes markdown validation
- [broken-link-exit](tests/markdown-validation-command.scenario.l2.test.ts):
  - Given a directory with a broken link
  - When a user runs `spx validation markdown` on it
  - Then the process exits with code 1 and the error output identifies the broken link
- [missing-file-operand](tests/markdown-validation.scenario.l1.test.ts):
  - Given a file scope contains a missing markdown file path
  - When `spx validation markdown` runs with that path as a positional operand
  - Then the command reports the skipped scope in output and exits 0 when no markdown target remains
- [unrelated-path-operand](tests/markdown-validation.scenario.l1.test.ts):
  - Given a file scope contains a path that is neither an existing directory nor a markdown file
  - When `spx validation markdown` runs with that path as a positional operand
  - Then the command reports the skipped scope in output and exits 0 when no markdown target remains
- [mixed-operands](tests/markdown-validation.scenario.l1.test.ts):
  - Given file scope contains both a valid markdown target and an unrelated file
  - When `spx validation markdown` runs with those paths as positional operands
  - Then validation runs for the markdown target and the skipped unrelated file is reported in output

### Test.Scenario: headings

- [spx-sibling-headings](tests/markdown-validation.scenario.l1.test.ts):
  - Given `spx/` contains duplicate sibling headings
  - When validation runs
  - Then MD024 errors are reported for the sibling duplicates
- [spx-nested-headings](tests/markdown-validation.scenario.l1.test.ts):
  - Given `spx/` contains the same heading under different parent sections
  - When validation runs
  - Then no MD024 error is reported
- [docs-sibling-headings](tests/markdown-validation.scenario.l1.test.ts):
  - Given `docs/` contains duplicate sibling headings
  - When validation runs
  - Then no MD024 errors are reported
- [docs-other-errors](tests/markdown-validation.scenario.l1.test.ts):
  - Given `docs/` contains other markdown errors
  - When validation runs
  - Then those non-MD024 errors are still reported

### Test.Scenario: scope

- [exclude-direct-files](tests/markdown-validation.scenario.l1.test.ts):
  - Given `spx/EXCLUDE` lists a node path
  - When validation runs
  - Then direct markdown files in that node directory are skipped while child-node markdown files remain in scope
- [exclude-declared-links](tests/markdown-validation.scenario.l1.test.ts):
  - Given a declared-state node has `[test]` links to files that do not exist yet
  - When that node is listed in `spx/EXCLUDE`
  - Then those broken links in the node's direct markdown files are not reported
- [exclude-equals-failures](tests/markdown-validation-command.scenario.l2.test.ts):
  - Given repository `spx/EXCLUDE` lists markdown-skipped nodes
  - When markdown validation runs against `spx/` with node-status excludes disabled
  - Then the listed nodes equal the direct spec-node markdown failures exposed by that run
- [markdown-extension-scope](tests/markdown-validation.scenario.l1.test.ts):
  - Given a directory scope contains a broken `.markdown` file and no broken `.md` file
  - When validation runs on the directory
  - Then no error is reported for the `.markdown` file
  - And when validation runs on that direct `.markdown` file, then the broken link is reported
- [file-set-unchanged](tests/markdown-validation.scenario.l1.test.ts):
  - Given a validated markdown directory
  - When validation runs
  - Then its file set remains unchanged with no config files or generated artifacts added

### Test.Mapping: [malleability-values](tests/markdown-validation.mapping.l1.test.ts)

An explicit `malleability` of `spec`, `verification`, or `implementation` and an absent `malleability` map to no error; any other value maps to an error naming the file, the line, and the value.

| Case           | `malleability`   | Result                                       |
| -------------- | ---------------- | -------------------------------------------- |
| spec           | `spec`           | no error                                     |
| verification   | `verification`   | no error                                     |
| implementation | `implementation` | no error                                     |
| absent         | absent           | no error                                     |
| other          | any other value  | an error naming the file, the line and value |

### Test.Mapping: [enabled-rules](tests/markdown-validation.mapping.l1.test.ts)

MD001 (heading increment), MD003 (heading style), MD009 (no trailing spaces), MD010 (no hard tabs), MD024 (no duplicate headings — `siblings_only` for `spx/`, disabled for `docs/`), MD025 (single top-level heading) and MD047 (file ends with newline) are enabled, and every other built-in rule is disabled.

| Case        | Rule                          | `spx/`          | `docs/`  |
| ----------- | ----------------------------- | --------------- | -------- |
| md001       | MD001, heading increment      | enabled         | enabled  |
| md003       | MD003, heading style          | enabled         | enabled  |
| md009       | MD009, no trailing spaces     | enabled         | enabled  |
| md010       | MD010, no hard tabs           | enabled         | enabled  |
| md024       | MD024, no duplicate headings  | `siblings_only` | disabled |
| md025       | MD025, single top-level       | enabled         | enabled  |
| md047       | MD047, file ends with newline | enabled         | enabled  |
| other-rules | every other built-in rule     | disabled        | disabled |

### Test.Mapping: [pipeline-participation](tests/markdown-validation.mapping.l1.test.ts)

Markdown full-pipeline participation defaults to run.

| Case    | Participation configured | Participation |
| ------- | ------------------------ | ------------- |
| default | none                     | run           |

### Test.Mapping: [command-link-resolution](tests/markdown-validation.mapping.l1.test.ts)

Link type resolution for command behavior: inside `spx/`, a tree-absolute link (`spx/foo.md`) resolves from the product root; in `docs/`, a product-absolute link (`/spx/foo.md`) resolves from the product root.

| Case                  | Location | Link          | Resolves from    |
| --------------------- | -------- | ------------- | ---------------- |
| spx-tree-absolute     | `spx/`   | `spx/foo.md`  | the product root |
| docs-product-absolute | `docs/`  | `/spx/foo.md` | the product root |

### Test.Mapping: [rule-link-resolution](tests/markdown-validation.mapping.l1.test.ts)

Link type resolution for local rule behavior: inside `spx/`, a node-local relative link (`tests/foo.md`) resolves from the citing file's directory to a target inside the citing node; in `docs/`, a relative link (`./foo.md`) resolves from the file's directory; an external URL (`https://...`) is not checked; an HTML link (`<a href="...">`) is not checked.

| Case           | Location          | Link             | Result                                                           |
| -------------- | ----------------- | ---------------- | ---------------------------------------------------------------- |
| spx-node-local | `spx/`            | `tests/foo.md`   | resolves from the citing file's directory inside the citing node |
| docs-relative  | `docs/`           | `./foo.md`       | resolves from the file's directory                               |
| external-url   | `spx/` or `docs/` | `https://...`    | not checked                                                      |
| html-link      | `spx/` or `docs/` | `<a href="...">` | not checked                                                      |

### Test.Property: node identity

- [uuid-v7-admission](tests/markdown-validation.property.l1.test.ts): For every generated UUID, validation admits the `id` exactly when the UUID is version 7 in the RFC 9562 variant and written in lowercase hyphenated form

### Test.Compliance: links and scope

- [id-uniqueness-scope](tests/markdown-validation.compliance.l1.test.ts): ALWAYS: `id` uniqueness is judged across every node spec under `spx/` whichever paths a run validates, and a spec listed in `spx/EXCLUDE` contributes its `id` without being reported itself
- [broken-links-fail-all](tests/markdown-validation.compliance.l1.test.ts): ALWAYS: broken links fail `spx validation all`
- [default-directories-only](tests/markdown-validation.compliance.l1.test.ts): NEVER: validate directories outside `spx/` and `docs/` by default — these are the well-known spec tree directories coupled to Claude skills
- [ambiguous-links](tests/markdown-validation.compliance.l1.test.ts): ALWAYS: inside `spx/`, a link with a `../` climb, a link with a leading-slash anchor, a relative link whose path enters a descendant node's directory, and a link whose href separates path segments with a backslash, written raw or as `%5C`, each fail markdown validation, naming the file, the line, and the link
- [tree-absolute-evidence-link](tests/markdown-validation.compliance.l1.test.ts): ALWAYS: inside `spx/`, an assertion evidence link — a link whose text is `test`, `eval`, or `probe` — whose href is tree-absolute fails markdown validation, naming the file, the line, and the link, whether or not its target resolves to a tracked file; a tree-absolute link with any other text is admitted
- [untracked-link-target](tests/markdown-validation.compliance.l1.test.ts): ALWAYS: when the product root is a git repository, a link inside `spx/` that resolves to no file git tracks fails markdown validation as a broken link
- [unlinked-decision-path](tests/markdown-validation.compliance.l1.test.ts): ALWAYS: inside `spx/`, a decision path — a path that begins `spx/`, ends in `.adr.md` or `.pdr.md`, and resolves to a decision tracked in the product — written as text outside a link, bare or in an inline code span, fails markdown validation, naming the file, the line, and the path; a decision filename without the `spx/` prefix, an `spx/` path that resolves to no tracked decision, and a decision path inside a fenced code block are not checked

### Test.Mapping: [slug-errors](tests/markdown-validation.mapping.l1.test.ts)

Inside `spx/`, under a methodology declaration that selects the 4.0 grammar, markdown validation maps the leading slugs the spec-tree leading-slug reader reads from one node spec or decision record to the errors it reports, each naming the file, the line, and the slug: one for each row or heading that repeats an earlier leading slug of the file, one for each row or heading whose leading slug is the reserved word `title`, and one for each row or heading the reader maps to a malformed token, naming that token; a row with no leading slug and no malformed token is admitted.

| Case            | Leading slugs of one file                                                                             | Errors                                          |
| --------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| no-slug         | none: every row opens `- ALWAYS:`, `- NEVER:`, or `- Given`                                           | none                                            |
| unique          | `capture-basic` at line 9 and `line-verbatim` at line 12                                              | none                                            |
| partly-slugged  | `capture-basic` at line 9, and the row `- ALWAYS: a submitted line yields a task.` at line 12         | none                                            |
| repeated        | `capture-basic` at lines 9 and 14                                                                     | one, naming line 14 and `capture-basic`         |
| heading-and-row | `priority-order` on the heading `### Test.Mapping: priority-order` at line 20 and on a row at line 31 | one, naming line 31 and `priority-order`        |
| thrice          | `capture-basic` at lines 9, 14, and 22                                                                | two, naming lines 14 and 22 and `capture-basic` |
| reserved        | `title` at line 9                                                                                     | one, naming line 9 and `title`                  |
| malformed       | the malformed token `retry-in-5s` at line 9                                                           | one, naming line 9 and `retry-in-5s`            |
| heading         | the malformed token `priority-order-2` on the heading `### Test.Mapping: priority-order-2` at line 20 | one, naming line 20 and `priority-order-2`      |
| label           | the row `- Idempotence: for every input, sanitizing twice equals sanitizing once` at line 12          | none                                            |
| two-files       | `capture-basic` once in each of two files                                                             | none                                            |

### Test.Compliance: slug scope

- [slug-scope](tests/markdown-validation.compliance.l1.test.ts): ALWAYS: markdown validation judges the leading slugs of every node spec and decision record inside `spx/` that a run validates, of either file form, and judges no leading slug in any other Markdown file, such as `ISSUES.md`, `PLAN.md`, an Outcome record, a Knowledge entry, or a file in `docs/`, nor any leading slug under a methodology declaration that selects only the 3.x grammar

### Test.Compliance: linter dependencies

- linter-production-dependencies: ALWAYS: `package.json` declares `markdownlint-cli2` and `markdownlint-rule-relative-links` under `dependencies` and under no other dependency field, so every installation of `spx` carries both

### Audit: installation

- always-available: ALWAYS: markdown validation runs through the linter packages it imports directly — no runtime discovery, no skip path
