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
  - Given an output Node whose spec carries front matter with `malleability` and a second key, its opening, and text after the opening
  - When the spec is projected in Full
  - Then its entry holds `malleability` alone as metadata and, as content, the complete source after the front matter
- digest-document:
  - Given the same spec, and a decision with text after its decision statement
  - When both are projected in Digest
  - Then the entry of the spec holds the same metadata and the opening alone, and the entry of the decision holds no metadata and the decision statement alone

### Test.Mapping: digest-paragraph

Each kind of document maps to the one paragraph its Digest holds, or to no Digest.

| Case           | Document                                                                                                                                                                     | Digest                                                                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| node-kind      | an output Node of each 3.x and each 4.0 kind other than `variant`, whose spec holds, before its opening, a paragraph for each keyword other than its own                     | its opening, found by the keyword the kind registry resolves for that kind |
| given-registry | an output Node whose kind the given kind registry resolves to another keyword than spx's own registry, and whose spec first holds a paragraph that starts with spx's own one | its opening, found by the keyword of the given registry                    |
| variant        | a `variant` Node under each parent kind that admits one                                                                                                                      | its opening, found by the keyword of its parent's kind                     |
| decision       | a decision of each kind, under each accepted methodology version declaration                                                                                                 | its decision statement                                                     |
| product        | the Product spec, wherever it is projected                                                                                                                                   | none, because it is projected in Full                                      |

### Test.Compliance: opening

- paragraph-end: ALWAYS: a paragraph ends before the next blank or whitespace-only line or the end of the file
- keyword-line: ALWAYS: a keyword line starts at column one with the opening keyword of the Node's kind followed by one space; an indented keyword, a keyword with no space after it, or a keyword in another case makes no keyword line
- definition-line: ALWAYS: a definition line starts at column one with `DEFINES` followed by one space; an indented `DEFINES`, a `DEFINES` with no space after it, or one in another case makes no definition line
- first-opening: ALWAYS: an output Node's opening is the first paragraph whose first line that is no definition line is a keyword line, and it includes every line of that paragraph

### Test.Mapping: opening-lines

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

- decision-statement: ALWAYS: a decision statement is the first prose paragraph after the decision's title; a heading, a list, a table, a block quote, a fenced block, a thematic break, or an HTML block is no prose, and a paragraph that starts with inline markup is
- missing-digest: ALWAYS: a missing decision statement or a missing required output-Node opening fails the whole projection, naming the document, without a title fallback or generated summary
- unresolved-kind-opening: ALWAYS: an output-Node kind for which the kind registry resolves no opening keyword fails the whole projection, naming a document of that kind, without a title fallback or generated summary

### Test.Compliance: front matter

- front-matter-delimiters: ALWAYS: front matter is recognized only by opening and closing `---` lines at the start of the file
- named-keys: ALWAYS: front matter is selected only by named keys: for an output Node a source-present `malleability` alone, and for a decision or the Product spec none
- no-default-malleability: NEVER: context projection emits a default `malleability`
- unterminated-front-matter: ALWAYS: projection fails, naming the document, when a document's front matter is unterminated
- unreadable-front-matter: ALWAYS: projection fails, naming the document, when an output-Node spec's terminated front matter is not valid YAML or holds a value other than a mapping; an empty block selects no key and fails nothing
- unparsed-front-matter: ALWAYS: the terminated front matter of a decision or of the Product spec is left out of the content without being parsed, so front matter that is not valid YAML fails no projection there

### Test.Compliance: framing

- strict-decoding: ALWAYS: every source document decodes as strict UTF-8, and one that does not fails the projection, naming the document
- whitespace-kept: ALWAYS: selected source whitespace remains unchanged
- framing-line-break: ALWAYS: a framing line break is added only when required to place the closing delimiter on its own line
- text-frames: ALWAYS: text output frames each entry, in the order of the projection, as `spx-document` or `spx-reference`, with one blank line between entries
- delimiter-text-kept: ALWAYS: source text matching a delimiter remains verbatim in text output
- json-entries: ALWAYS: JSON output carries the same ordered entries, metadata, and selected source strings without text delimiters, YAML rendering, separators, or framing-only line breaks
