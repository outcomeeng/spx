---
id: 01a1544a-a86d-7d78-b38c-b81076b8641f
---

# Evidence References

PROVIDES the leading slug that opens each Assertion of a node spec and each decision rule of a decision record, and the evidence references a node spec declares — each reference's verification type and key, read from an assertion's evidence tag or from a 4.0 row's slug link or Audit group, and, for a link, whether its target resolves — and every test a node spec links, read from the spec into the tree snapshot, and the audit rules a node spec or decision record holds
SO THAT every consumer that reports, selects, validates, or projects verification results by assertion
CAN key a result by the leading slug of an Audit Assertion, the rule slug of an audit tag, or the node-local evidence path its assertion declares, and judge each leading slug, without parsing spec text itself

## Assertions

### Test.Property: evidence references

- [tagged-assertions-in-order](tests/evidence-references.property.l1.test.ts): For every generated node spec under a methodology declaration that selects only the 3.x grammar, the evidence references of its node equal its tagged assertions in order of appearance, one each

### Test.Mapping: [link-resolution](tests/evidence-references.mapping.l1.test.ts)

A link target the source reads maps to a resolved reference and an absent target maps to a dangling reference; neither outcome is a read failure, and a `readText` rejection that is not a file-not-found rejection stays a read failure.

| Case            | Link target                                              | Outcome              |
| --------------- | -------------------------------------------------------- | -------------------- |
| read-target     | a target the source reads                                | a resolved reference |
| absent-target   | a target the source reports as a missing file            | a dangling reference |
| unreadable-link | a target whose `readText` rejects with no file-not-found | a read failure       |
| unreadable-spec | the node's own spec, whose `readText` rejects likewise   | a read failure       |

### Test.Mapping: [declared-grammar-links](tests/evidence-references.mapping.l1.test.ts)

For each methodology declaration a product can make, a path segment of a link target names a descendant node exactly when the declared grammar accepts it as a node directory, and the link resolves or dangles under that classification.

| Case             | Declaration                             | Directory the link enters                                            | Link     |
| ---------------- | --------------------------------------- | -------------------------------------------------------------------- | -------- |
| three-x-node     | a 3.x line                              | a directory of a 3.x kind, such as `21-child.enabler`                | dangles  |
| three-x-folder   | a 3.x line                              | a directory of a 4.0-only kind, such as `21-child.capability`        | resolves |
| four-zero-node   | 4.0, alone or migrating from a 3.x line | a directory of an output kind, such as `21-child.capability`         | dangles  |
| four-zero-folder | 4.0, alone or migrating from a 3.x line | a directory with a three-digit index, such as `100-child.capability` | resolves |

### Test.Scenario: source without text reads

- [no-read-text](tests/evidence-references.scenario.l1.test.ts):
  - Given a source that exposes no `readText`
  - When `readSpecTree` runs
  - Then every node carries no evidence references

### Test.Mapping: [tag-forms](tests/evidence-references.mapping.l1.test.ts)

Each evidence tag form on an assertion line maps to one evidence reference only under a methodology declaration that selects the 3.x grammar; under a declaration that selects the 4.0 grammar alone, no tag form maps to a reference.

| Case           | Tag on the line                                      | Declaration selects the 3.x grammar             | Declaration selects the 4.0 grammar alone |
| -------------- | ---------------------------------------------------- | ----------------------------------------------- | ----------------------------------------- |
| test-link      | a `test` link to `tests/capture.scenario.l1.test.ts` | test, keyed `tests/capture.scenario.l1.test.ts` | none                                      |
| eval-link      | an `eval` link to `evals/capture-title/eval.toml`    | eval, keyed `evals/capture-title/eval.toml`     | none                                      |
| probe-link     | a `probe` link to `probes/capture/probe.md`          | probe, keyed `probes/capture/probe.md`          | none                                      |
| linked-audit   | an `audit` link to `audits/recovery-message.md`      | audit, keyed `recovery-message`                 | none                                      |
| slugged-audit  | an audit tag of rule slug `recovery-message`         | audit, keyed `recovery-message`                 | none                                      |
| pathless-audit | an audit tag with no rule slug                       | audit, unkeyed                                  | none                                      |
| legacy-review  | a review tag with no link                            | audit, unkeyed                                  | none                                      |

### Test.Mapping: [leading-slug](tests/evidence-references.mapping.l1.test.ts)

The leading-slug reader maps each line of a node spec or decision record, of either file form, to the leading slug it opens: a row is a list item that starts its line outside a fenced code block and opens with a slug in the methodology's slug grammar, plain or as the text of a link, then a colon at the end of the line or before a space, and a Mapping or Evaluate heading carries the slug of its subsection; a row whose opening token, plain or as the text of a link, before a colon at the end of the line or before a space, and a Mapping or Evaluate heading whose slug, plain or as the text of a link, starts with a lowercase letter and holds only lowercase letters, digits and hyphens but breaks the slug grammar map to that malformed token; every other line maps to none, and no line fails the read.

| Case                   | Line                                                                                       | Result                       |
| ---------------------- | ------------------------------------------------------------------------------------------ | ---------------------------- |
| plain-row              | `- line-verbatim: NEVER: a task drops a character.`                                        | slug `line-verbatim`         |
| linked-row             | `- [line-verbatim](tests/capture.compliance.l1.test.ts): NEVER: a task drops a character.` | slug `line-verbatim`         |
| scenario-row           | `- capture-basic:`, its step lines below it                                                | slug `capture-basic`         |
| digit-in-word          | `- retry-in5s: ALWAYS: a failed capture retries.`                                          | slug `retry-in5s`            |
| digit-led-word         | `- retry-in-5s: ALWAYS: a failed capture retries.`                                         | malformed `retry-in-5s`      |
| reserved-word          | `- title: ALWAYS: a task keeps its title.`                                                 | slug `title`                 |
| mapping-heading        | `### Test.Mapping: priority-order`                                                         | slug `priority-order`        |
| linked-mapping-heading | `### Test.Mapping: [priority-order](tests/priority.mapping.l1.test.ts)`                    | slug `priority-order`        |
| evaluate-heading       | `### Evaluate: capture-title`                                                              | slug `capture-title`         |
| malformed-heading      | `### Test.Mapping: [priority-order-2](tests/priority.mapping.l1.test.ts)`                  | malformed `priority-order-2` |
| keyword-row            | `- ALWAYS: a submitted line yields a task.`                                                | none                         |
| prose-row              | `- Given a node, when it is read, then it reports its state`                               | none                         |
| step-line              | `- Given the line "buy milk"`, indented two spaces under a Scenario row                    | none                         |
| group-heading          | `### Test.Compliance: capture`                                                             | none                         |
| no-space               | `- line-verbatim:NEVER: a task drops a character.`                                         | none                         |
| digit-first-word       | `- capture-2fa: ALWAYS: a code is asked once.`                                             | malformed `capture-2fa`      |
| uppercase              | `- Line-verbatim: NEVER: a task drops a character.`                                        | none                         |
| capitalized-label      | `- Idempotence: for every input, sanitizing twice equals sanitizing once`                  | none                         |
| double-hyphen          | `- line--verbatim: NEVER: a task drops a character.`                                       | malformed `line--verbatim`   |
| fenced-row             | `- line-verbatim: NEVER: a task drops a character.` inside a fenced code block             | none                         |

### Test.Mapping: [row-references](tests/evidence-references.mapping.l1.test.ts)

Under a methodology declaration that selects the 4.0 grammar, an untagged row or a Mapping or Evaluate heading of a node spec of either file form maps to at most one evidence reference: a slug linked to a test file, eval rule, or probe protocol maps to a reference of that verification type keyed by its node-local path, which resolves or dangles as a tag's link target does, and a plain leading slug under a group heading that reads `Audit` or `Audit: <subject>`, at any heading level, maps to an audit reference keyed by that slug; under a declaration that selects only the 3.x grammar, no such row or heading maps to a reference.

| Case                | Row or heading                                                                                          | Group heading                  | Declaration             | Reference                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------ | ----------------------- | ----------------------------------------------------- |
| test-slug-link      | `- [capture-basic](tests/capture.scenario.l1.test.ts):`                                                 | `### Test.Scenario: capture`   | 4.0                     | test, keyed `tests/capture.scenario.l1.test.ts`       |
| mapping-slug-link   | `### Test.Mapping: [priority-order](tests/priority.mapping.l1.test.ts)`                                 | the heading itself             | 4.0                     | test, keyed `tests/priority.mapping.l1.test.ts`       |
| evaluate-slug-link  | `### Evaluate: [capture-title](evals/capture-title/eval.toml)`                                          | the heading itself             | 4.0                     | eval, keyed `evals/capture-title/eval.toml`           |
| probe-slug-link     | `- [representative-capture](probes/representative-capture/probe.md): the capture field keeps the line.` | `### Probe: capture`           | 4.0                     | probe, keyed `probes/representative-capture/probe.md` |
| plain-test-row      | `- line-verbatim: NEVER: a task drops a character.`                                                     | `### Test.Compliance: capture` | 4.0                     | none                                                  |
| audit-row           | `- recovery-message: ALWAYS: the message names the line.`                                               | `### Audit`                    | 4.0                     | audit, keyed `recovery-message`                       |
| audit-subject-row   | `- recovery-message: ALWAYS: the message names the line.`                                               | `### Audit: messages`          | 4.0, migrating from 3.2 | audit, keyed `recovery-message`                       |
| unslugged-audit-row | `- ALWAYS: the message names the line.`                                                                 | `### Audit`                    | 4.0                     | none                                                  |
| three-x-heading     | `- recovery-message: ALWAYS: the message names the line.`                                               | `### Compliance`               | 4.0                     | none                                                  |
| three-x-declaration | `- recovery-message: ALWAYS: the message names the line.`                                               | `### Audit: messages`          | 3.2                     | none                                                  |

### Test.Compliance: evidence tags

- [first-real-tag](tests/evidence-references.compliance.l1.test.ts): ALWAYS: an assertion line yields at most one evidence reference: for its first real evidence tag the one the `tag-forms` Mapping states, and, when it holds none, only the one the `row-references` Mapping states; a real tag stands on a list item that opens with `-`, nested or not, under `## Assertions` and outside a fenced code block, and is a link tag with a path or an audit tag with a slug anywhere on the line outside a code span, or an audit tag without a slug or a legacy review tag followed on the line by nothing beyond an optional closing parenthesis and an optional sentence-final period; bracketed text elsewhere in an assertion is prose
- [duplicate-audit-slug](tests/evidence-references.compliance.l1.test.ts): NEVER: a spec holding two audit tags with one rule slug reads successfully; the read fails naming the spec and the slug

### Test.Compliance: linked tests

- [every-linked-test](tests/evidence-references.compliance.l1.test.ts): ALWAYS: beside its evidence references, a node carries the node-local path of every test its spec links, in order of appearance and each path once: under a declaration that selects the 3.x grammar the target of every real `test` link tag, several on one line included, and under a declaration that selects the 4.0 grammar the test linked on the slug of each row and Mapping heading that stands under a test group heading, or is one, outside a fenced code block; a declaration that migrates from 3.x to 4.0 yields both, on one line the test of the slug before those of the tags.
- [linked-test-path](tests/evidence-references.compliance.l1.test.ts): ALWAYS: the path of a linked test is its link's target without its query and fragment, percent-decoded, or left as written when its escapes do not decode, whether or not the file exists; a target that is not node-local, such as a tree-absolute path, a path that climbs with `../`, a path into a descendant node, a URL, or an empty target, yields no linked test and fails no read.
- [references-unchanged](tests/evidence-references.compliance.l1.test.ts): NEVER: the linked tests of a node add to, remove from, or reorder its evidence references, which `first-real-tag` limits to one for each line.

### Test.Compliance: audit rules

- [audit-rule-extent](tests/evidence-references.compliance.l1.test.ts): ALWAYS: the audit-rule reader takes each list item that opens with `-` at the start of its line as one rule, together with the indented lines that follow it up to the next line that starts without indentation, nested items and lines after an empty line included; a fenced code block neither belongs to a rule nor ends it, and a paragraph, a table row, a numbered item, an item that opens with `*`, and an indented item with no rule above it are no rule.
- [audit-rule-forms](tests/evidence-references.compliance.l1.test.ts): ALWAYS: in every section of a node spec or decision record, under a declaration that selects the 3.x grammar a rule is an audit rule when one of its lines carries, outside a code span, an audit or legacy review tag that has a slug or a link, or one that has neither and ends the line as `first-real-tag` states; under a declaration that selects the 4.0 grammar, when the nearest heading above it reads `Audit` or `Audit: <subject>`, at any heading level, whether or not the rule opens with a slug; under a declaration that migrates from 3.x to 4.0, when either holds.
- [audit-rule-text](tests/evidence-references.compliance.l1.test.ts): ALWAYS: the reader returns the text of each audit rule in document order, its lines without their indentation and joined by one space, and a repeated rule as often as it stands.

### Audit: slug grammar

- slug-grammar-owner: ALWAYS: the slug grammar and the row and heading openings the leading-slug reader matches are declared once in the spec-tree library and exported from `src/lib/spec-tree/index.ts`; node status and markdown validation take leading slugs and audit references from that library and declare no slug or audit-tag pattern of their own

### Audit: link grammar

- link-grammar-vocabulary: ALWAYS: the tag and link-text vocabulary the reader matches comes from the link grammar's declarations in `src/lib/spec-tree/link-grammar.ts`
