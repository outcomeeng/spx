# Known Issues: 48-evidence-references.capability

## Example of a plain folder under a 3.x line names a superseded node directory `spx/23-spec-tree.domain/48-evidence-references.capability/evidence-references.spec.md` `declared-grammar-links` `three-x-folder`

**Evidence:** the case `three-x-folder` of the Mapping `declared-grammar-links` calls `21-child.capability` a directory of a 4.0-only kind and says that a link into it resolves under a 3.x line. The first naming-schema version accepts the suffix `.capability`, so under a 3.x line the directory is superseded, and the Mapping `link-kinds` of [spx/23-spec-tree.domain/spec-tree.spec.md](spx/23-spec-tree.domain/spec-tree.spec.md) maps a link into a superseded node directory to `descendant-node`, which resolves to no path. A product that declares `methodology.version: 3.2.0`, read with `readSpecTree`, gave a dangling reference for a link into `21-child.capability` and a resolved one for a link into `21-child.substrate`. The test draws the kinds no version but the 4.0 one accepts, which leaves `.capability` out.

**Impact:** a reader takes a link into a `.capability` directory to resolve under a 3.x line, and it dangles.

**Settlement condition:** the case names a kind that only the 4.0 version accepts, such as `.substrate`, and the test covers it.

## Tag position admits a closing parenthesis the assertion does not state `src/lib/spec-tree/evidence-references.ts` `58` `spx/23-spec-tree.domain/48-evidence-references.capability/evidence-references.spec.md:ALWAYS:1`

**Evidence:** `TAG_POSITION_TAIL_PATTERN` admits one closing parenthesis after a pathless tag without requiring an opening parenthesis that encloses the tag. The assertion states the optional closing parenthesis and does not state that it closes a parenthesis enclosing the tag.

**Impact:** A line ending in `[audit])` whose parenthesis closes unrelated prose reads as tagged.

**Settlement condition:** The reader admits the closing parenthesis only when it closes a parenthesis enclosing the tag, or the assertion states that any closing parenthesis is admitted; a tag-position case shows the unrelated-prose form.

## Evidence-link target check reads whole files `src/lib/spec-tree/index.ts` `readNodeEvidenceReferences` `performance`

**Evidence:** `readNodeEvidenceReferences` passes the evidence-link target reader a closure that calls `readText` with the link target path, and the filesystem source's `readText` reads and decodes the whole file to learn whether the target exists. `readSpecTree` performs this read for every test, eval, and probe link of every assertion of every node, on every spec-tree read. `src/validation/lint-policy.ts` line 40 answers the same kind of question with `existsSync`.

**Impact:** Every spec-tree read buffers and decodes the full content of every linked evidence file where a presence check answers the question.

**Settlement condition:** The `SpecTreeSource` contract gains a presence-only member, the filesystem source implements it without reading the file content, and the reader uses it for link targets.

**Ruling:** Re-ruled in https://github.com/outcomeeng/spx/pull/680#issuecomment-6393133488.

## Repeated audit slug on a line with two tags passes the read `src/lib/spec-tree/evidence-references.ts` `readSpecEvidenceReferences` `spx/23-spec-tree.domain/48-evidence-references.capability/evidence-references.spec.md:NEVER:1`

**Evidence:** `readSpecEvidenceReferences` checks audit-slug uniqueness only for the first real tag of each assertion line, because it takes `evidenceTagGroups(line).at(0)` and continues. A line ending in `[audit:a] ([audit:a])` holds two audit tags with slug `a` and reads successfully with one reference. The duplicate-slug test generates duplicates only on separate lines, and the two-tag-line test draws unique slugs, so the case is unexercised.

**Impact:** The assertion that a spec holding two audit tags with one rule slug fails the read does not hold for a repeated slug on one line.

**Settlement condition:** The reader checks every real audit slug on a line against the set of slugs before it drops all but the first tag, and a two-tag-line case with a repeated slug covers it. The follow-up for lines that carry two tags takes this class too.

**Ruling:** Re-ruled in https://github.com/outcomeeng/spx/pull/680#issuecomment-6393133488.

## Audit rule slugs derived by two readers that disagree `src/lib/spec-tree/evidence-references.ts` `readSpecEvidenceReferences` `consistency`

**Evidence:** `readSpecEvidenceReferences` (`src/lib/spec-tree/evidence-references.ts` lines 100-112 and 162-197) derives the audit rule slugs a spec declares within the Assertions section only, with code span text stripped first, and throws when one spec repeats a slug. `src/lib/node-status/spec-declaration.ts` line 16 and lines 71-77 derive the same fact by matching an audit tag pattern over the whole spec source, with no section restriction and no code-span exclusion, and fold repeated slugs into a Set. The two disagree whenever an audit tag appears outside the Assertions section, inside a code span, or is repeated. `auditRuleSlugs` feeds node-status claim coverage in `src/lib/node-status/fold.ts`. The CI review of 2026-10-25T02:23:06Z on pull request 680 reported this as DEBT [consistency], and the SPX Maintainer accepted it at reviewed head 87913c5c958cf753123a5ba6bb9a018de6b52bfd in https://github.com/outcomeeng/spx/pull/680#issuecomment-6392531645.

**Impact:** Node-status claim coverage counts an audit slug that the spec-tree reader excludes, and accepts a repeated slug that the spec-tree reader rejects, so the status projection and the spec-tree snapshot report different audit rules for one spec.

**Settlement condition:** Both derivations read through the one spec-tree reader, which is the scope of outcomeeng/changes#776 ("spx reads audit and evidence tags outside code spans through one spec-tree reader"). That Change is blocked by outcomeeng/changes#317, which rewrites `src/lib/node-status/spec-declaration.ts`, and by outcomeeng/changes#480.
