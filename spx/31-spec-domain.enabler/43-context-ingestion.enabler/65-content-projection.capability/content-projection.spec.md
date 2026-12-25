---
id: 01a2ad8a-fb92-7dfc-a852-055c06fc4b87
---

# Content Projection

PROVIDES source-faithful Full and Digest document representations with text and JSON framing
SO THAT agents and automation consuming context
CAN receive complete working documents and concise navigation statements without generated summaries, duplicated metadata, or manifest noise

## Assertions

### Test.Scenario: document modes

- full-document:
  - Given a selected document
  - When it is projected in Full
  - Then the entry contains explicitly selected front matter followed by the complete source body
- digest-document:
  - Given a selected document
  - When it is projected in Digest
  - Then the entry contains the same selected metadata followed by the complete required Digest paragraph — a decision's decision statement or an output Node's opening

### Test.Mapping: digest-paragraph

Each kind of document maps to the one paragraph its Digest holds, or to no Digest.

| Case           | Document                                                                                         | Digest                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| node-kind      | an output Node of each 3.x and each 4.0 kind other than `variant`                                | its opening, found by the keyword the kind registry resolves for that kind |
| given-registry | an output Node whose kind the given kind registry resolves to another keyword than spx's own one | its opening, found by the keyword of the given registry                    |
| variant        | a `variant` Node under each parent kind that admits one                                          | its opening, found by the keyword of its parent's kind                     |
| decision       | a decision of each kind, under each accepted methodology version declaration                     | its decision statement                                                     |
| product        | the Product spec, wherever it is projected                                                       | none, because it is projected in Full                                      |

### Test.Mapping: opening-lines

A paragraph ends before the next blank or whitespace-only line or the end of the file. A keyword line starts at column one with the opening keyword of the Node's kind, case-sensitive and followed by one space; a definition line starts at column one with `DEFINES` followed by one space. A Node's opening is the first paragraph of its spec whose first line that is no definition line is a keyword line, and the Digest holds that paragraph whole.

| Case                | Lines of the spec below its title                                                   | Digest                                                    |
| ------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------- |
| keyword-first       | a paragraph that starts with a keyword line                                         | that paragraph                                            |
| one-definition      | one definition line, then a keyword line, in one paragraph                          | that paragraph, its definition line included              |
| several-definitions | several definition lines, then a keyword line, in one paragraph                     | that paragraph, each definition line included             |
| definitions-apart   | a paragraph of definition lines, then a paragraph that starts with the keyword line | the second paragraph alone                                |
| line-between        | a definition line, a line of neither form, then a keyword line, in one paragraph    | none from that paragraph                                  |
| other-keyword       | a definition line, then the keyword line of another kind, in one paragraph          | none from that paragraph                                  |
| definitions-only    | definition lines and no keyword line                                                | none, and the projection fails as `missing-digest` states |

### Test.Compliance: digest selection

- keyword-form: NEVER: an indented keyword, a keyword with no space after it, or a keyword in another case makes a line a keyword line
- decision-statement: ALWAYS: a decision statement is the first prose paragraph after the decision's title, ending before the next blank or whitespace-only line or end of file
- missing-digest: ALWAYS: a missing decision statement or a missing required output-Node opening fails the whole projection, naming the document, without a title fallback or generated summary
- unresolved-kind-opening: ALWAYS: an output-Node kind for which the kind registry resolves no opening keyword fails the whole projection, naming a document of that kind, without a title fallback or generated summary

### Test.Compliance: front matter

- front-matter-delimiters: ALWAYS: front matter is recognized only by opening and closing `---` lines at the start of the file
- named-keys: ALWAYS: front matter is selected only by named keys, and for an output Node only a source-present `malleability` is selected
- no-default-malleability: NEVER: context projection emits a default `malleability`
- unterminated-front-matter: ALWAYS: projection fails when a document's front matter is unterminated
- unreadable-front-matter: ALWAYS: projection fails when an output-Node spec's terminated front matter is not valid YAML or holds a value other than a mapping

### Test.Compliance: framing

- strict-decoding: ALWAYS: every source document decodes as strict UTF-8
- whitespace-kept: ALWAYS: selected source whitespace remains unchanged
- framing-line-break: ALWAYS: a framing line break is added only when required to place the closing delimiter on its own line
- text-frames: ALWAYS: text output uses ordered `spx-document` and `spx-reference` frames with one blank line between entries
- delimiter-text-kept: ALWAYS: source text matching a delimiter remains verbatim in text output
- json-entries: ALWAYS: JSON output carries the same ordered entries, metadata, and selected source strings without text delimiters, YAML rendering, separators, or framing-only line breaks
