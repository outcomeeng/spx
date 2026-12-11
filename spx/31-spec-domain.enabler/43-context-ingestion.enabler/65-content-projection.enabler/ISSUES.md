# Issues: content-projection

## Digest opening lookup fails when `DEFINES ... AS ...` immediately precedes `OWNS`

`digestParagraph` (`src/lib/spec-tree/context-projection.ts:597`) searches the
blank-line-delimited paragraphs returned by `sourceParagraphs(body)`
(`src/lib/spec-tree/context-projection.ts:515-526`) using
``paragraph.startsWith(`${keyword} `)``, throwing `SpecContextProjectionError`
(`Missing ${keyword} opening in ${path}`) at line 599 when no paragraph begins
with the opening keyword followed by one space.

When a 4.0 Domain specification places a `DEFINES ... AS ...` line immediately
above `OWNS ...` with no blank line between them (observed on
`outcomeeng/artifacts/spx/18-observability.domain/observability.spec.md`),
`sourceParagraphs(body)` merges both lines into a single paragraph starting with
`DEFINES` followed by one space. Because the merged paragraph does not begin
with `OWNS` followed by one space, `digestParagraph` fails with
`Missing OWNS opening`.

Line 25 of
[`spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-content-projection.enabler/content-projection.md`](spx/31-spec-domain.enabler/43-context-ingestion.enabler/65-content-projection.enabler/content-projection.md)
states: "ALWAYS: an output node's opening is the first paragraph beginning at
column one with the case-sensitive keyword followed by one space, ending before
the next blank or whitespace-only line or end of file." The implementation
matches that assertion literally, so resolving the defect requires a spec-level
decision as well as any implementation change.

**Impact:** any context projection that selects a Digest for a 4.0 Domain
specification whose `DEFINES ... AS ...` line sits immediately above `OWNS ...`
without an intervening blank line fails the entire projection with
`Missing OWNS opening`.

**Settlement condition:** a Change settles whether 4.0 Domain specifications
must separate `DEFINES ... AS ...` from `OWNS ...` with a blank line or whether
line 25 of `content-projection.md` and `digestParagraph` recognize a column-one
opening keyword followed by one space after `DEFINES ... AS ...`, and updates
the governing assertions, implementation, and tests to agree.
