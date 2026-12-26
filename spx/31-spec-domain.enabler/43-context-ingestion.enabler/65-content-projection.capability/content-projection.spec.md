---
id: 01a2ad8a-fb92-7dfc-a852-055c06fc4b87
---

# Content Projection

PROVIDES source-faithful Full and Digest document representations with text and JSON framing
SO THAT agents and automation consuming context
CAN receive complete working documents and concise navigation statements without generated summaries, duplicated metadata, or manifest noise

## Assertions

### Test.Scenario: document modes

- [full-document](tests/content.scenario.l1.test.ts):
  - Given a selected document
  - When it is projected in Full
  - Then the entry contains explicitly selected front matter followed by the complete source body
- [digest-document](tests/content.scenario.l1.test.ts):
  - Given a selected document
  - When it is projected in Digest
  - Then the entry contains the same selected metadata followed by the complete required Digest paragraph — a decision's decision statement or an output Node's opening

### Test.Mapping: [digest-paragraph](tests/content.mapping.l1.test.ts)

Each kind of document maps to the one paragraph its Digest holds, or to no Digest.

| Case           | Document                                                                                         | Digest                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| node-kind      | an output Node of each 3.x and each 4.0 kind other than `variant`                                | its opening, found by the keyword the kind registry resolves for that kind |
| given-registry | an output Node whose kind the given kind registry resolves to another keyword than spx's own one | its opening, found by the keyword of the given registry                    |
| variant        | a `variant` Node under each parent kind that admits one                                          | its opening, found by the keyword of its parent's kind                     |
| decision       | a decision of each kind, under each accepted methodology version declaration                     | its decision statement                                                     |
| product        | the Product spec, wherever it is projected                                                       | none, because it is projected in Full                                      |

### Test.Compliance: opening

- [paragraph-end](tests/content.compliance.l1.test.ts): ALWAYS: a paragraph ends before the next blank or whitespace-only line or the end of the file
- [keyword-line](tests/content.compliance.l1.test.ts): ALWAYS: a keyword line starts at column one with the opening keyword of the Node's kind followed by one space; an indented keyword, a keyword with no space after it, or a keyword in another case makes no keyword line
- [definition-line](tests/content.compliance.l1.test.ts): ALWAYS: a definition line starts at column one with `DEFINES` followed by one space; an indented `DEFINES`, a `DEFINES` with no space after it, or one in another case makes no definition line
- [first-opening](tests/content.compliance.l1.test.ts): ALWAYS: an output Node's opening is the first paragraph whose first line that is no definition line is a keyword line, and it includes every line of that paragraph

### Test.Mapping: [opening-lines](tests/content.mapping.l1.test.ts)

Each arrangement of definition lines, keyword lines and other lines below the title of an output Node's spec maps to the Digest of that Node.

| Case                | Lines below the title                                                                                                                                      | Digest                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| keyword-first       | one paragraph: a keyword line, then further lines                                                                                                          | that paragraph                                            |
| one-definition      | one paragraph: a definition line, a keyword line, then further lines                                                                                       | that paragraph                                            |
| several-definitions | one paragraph: three definition lines, a keyword line, then further lines                                                                                  | that paragraph                                            |
| defined-first       | a paragraph of a definition line and a keyword line, then a paragraph that starts with a keyword line                                                      | the first paragraph                                       |
| plain-first         | a paragraph that starts with a keyword line, then a paragraph of a definition line and a keyword line                                                      | the first paragraph                                       |
| definitions-apart   | a paragraph of definition lines alone, then a paragraph that starts with a keyword line                                                                    | the second paragraph                                      |
| line-before         | a paragraph of a line of neither form and a keyword line, then a paragraph that starts with a keyword line                                                 | the second paragraph                                      |
| line-between        | a paragraph of a definition line, a line of neither form and a keyword line, then a paragraph that starts with a keyword line                              | the second paragraph                                      |
| other-keyword       | a paragraph of a definition line and a line that starts with the keyword of another kind and not its own, then a paragraph that starts with a keyword line | the second paragraph                                      |
| definitions-only    | a paragraph of definition lines alone, and no keyword line                                                                                                 | none, and the projection fails as `missing-digest` states |

### Test.Compliance: digest selection

- [decision-statement](tests/content.compliance.l1.test.ts): ALWAYS: a decision statement is the first paragraph after the decision's title that starts as prose in Markdown
- [missing-digest](tests/content.compliance.l1.test.ts): ALWAYS: a missing decision statement or a missing required output-Node opening of a document projected in Digest fails the whole projection, naming the document, without a title fallback or generated summary
- [unresolved-kind-opening](tests/content.compliance.l1.test.ts): ALWAYS: an output Node projected in Digest for whose kind the kind registry resolves no opening keyword fails the whole projection, naming its document, without a title fallback or generated summary

### Test.Compliance: front matter

- [front-matter-delimiters](tests/content.compliance.l1.test.ts): ALWAYS: front matter is recognized only by opening and closing `---` lines at the start of the file
- [named-keys](tests/content.compliance.l1.test.ts): ALWAYS: front matter is selected only by named keys, and for an output Node only a source-present `malleability` is selected
- [no-default-malleability](tests/content.compliance.l1.test.ts): NEVER: context projection emits a default `malleability`
- [unterminated-front-matter](tests/content.compliance.l1.test.ts): ALWAYS: projection fails when the front matter of a document projected in Full or Digest is unterminated
- [unreadable-front-matter](tests/content.compliance.l1.test.ts): ALWAYS: projection fails when an output-Node spec's terminated front matter is not valid YAML or holds a value other than a mapping

### Test.Compliance: framing

- [strict-decoding](tests/content.compliance.l1.test.ts): ALWAYS: every document projected in Full or Digest decodes as strict UTF-8
- [whitespace-kept](tests/content.compliance.l1.test.ts): ALWAYS: selected source whitespace remains unchanged
- [framing-line-break](tests/content.compliance.l1.test.ts): ALWAYS: a framing line break is added only when required to place the closing delimiter on its own line
- [text-frames](tests/content.compliance.l1.test.ts): ALWAYS: text output uses ordered `spx-document` and `spx-reference` frames with one blank line between entries
- [delimiter-text-kept](tests/content.compliance.l1.test.ts): ALWAYS: source text matching a delimiter remains verbatim in text output
- [json-entries](tests/content.compliance.l1.test.ts): ALWAYS: JSON output carries the same ordered entries, metadata, and selected source strings without text delimiters, YAML rendering, separators, or framing-only line breaks
