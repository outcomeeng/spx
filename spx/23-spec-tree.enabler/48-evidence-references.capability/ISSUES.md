# Known Issues: 48-evidence-references.capability

## Capability placed beneath an enabler `spx/23-spec-tree.enabler/48-evidence-references.capability/evidence-references.spec.md` `48-evidence-references.capability` `architecture`

**Evidence:** The kind registry in `src/lib/spec-tree/config.ts` lists the admitted children of an enabler, and a capability is not among them. This capability sits beneath the `spx/23-spec-tree.enabler/` enabler. Whether assembly enforces the placement is unverified.

**Impact:** The node sits where the kind registry does not admit it, so a placement check that enforces the registry rejects it.

**Settlement condition:** The node sits where the kind registry admits it, or the registry admits a capability beneath an enabler.

**Ruling:** Re-ruled in https://github.com/outcomeeng/spx/pull/680#issuecomment-6393133488.

## Tag position admits a closing parenthesis the assertion does not state `src/lib/spec-tree/evidence-references.ts` `58` `spx/23-spec-tree.enabler/48-evidence-references.capability/evidence-references.spec.md:ALWAYS:1`

**Evidence:** `TAG_POSITION_TAIL_PATTERN` admits one closing parenthesis after a pathless tag without requiring an opening parenthesis that encloses the tag. The assertion states the optional closing parenthesis and does not state that it closes a parenthesis enclosing the tag.

**Impact:** A line ending in `[audit])` whose parenthesis closes unrelated prose reads as tagged.

**Settlement condition:** The reader admits the closing parenthesis only when it closes a parenthesis enclosing the tag, or the assertion states that any closing parenthesis is admitted; a tag-position case shows the unrelated-prose form.

## Evidence-link target check reads whole files `src/lib/spec-tree/index.ts` `readNodeEvidenceReferences` `performance`

**Evidence:** `readNodeEvidenceReferences` passes the evidence-link target reader a closure that calls `readText` with the link target path, and the filesystem source's `readText` reads and decodes the whole file to learn whether the target exists. `readSpecTree` performs this read for every test, eval, and probe link of every assertion of every node, on every spec-tree read. `src/validation/lint-policy.ts` line 40 answers the same kind of question with `existsSync`.

**Impact:** Every spec-tree read buffers and decodes the full content of every linked evidence file where a presence check answers the question.

**Settlement condition:** The `SpecTreeSource` contract gains a presence-only member, the filesystem source implements it without reading the file content, and the reader uses it for link targets.

**Ruling:** Re-ruled in https://github.com/outcomeeng/spx/pull/680#issuecomment-6393133488.

## Repeated audit slug on a line with two tags passes the read `src/lib/spec-tree/evidence-references.ts` `readSpecEvidenceReferences` `spx/23-spec-tree.enabler/48-evidence-references.capability/evidence-references.spec.md:NEVER:1`

**Evidence:** `readSpecEvidenceReferences` checks audit-slug uniqueness only for the first real tag of each assertion line, because it takes `evidenceTagGroups(line).at(0)` and continues. A line ending in `[audit:a] ([audit:a])` holds two audit tags with slug `a` and reads successfully with one reference. The duplicate-slug test generates duplicates only on separate lines, and the two-tag-line test draws unique slugs, so the case is unexercised.

**Impact:** The assertion that a spec holding two audit tags with one rule slug fails the read does not hold for a repeated slug on one line.

**Settlement condition:** The reader checks every real audit slug on a line against the set of slugs before it drops all but the first tag, and a two-tag-line case with a repeated slug covers it. The follow-up for lines that carry two tags takes this class too.

**Ruling:** Re-ruled in https://github.com/outcomeeng/spx/pull/680#issuecomment-6393133488.

## Audit rule slugs derived by two readers that disagree `src/lib/spec-tree/evidence-references.ts` `readSpecEvidenceReferences` `consistency`

**Evidence:** `readSpecEvidenceReferences` (`src/lib/spec-tree/evidence-references.ts` lines 100-112 and 162-197) derives the audit rule slugs a spec declares within the Assertions section only, with code span text stripped first, and throws when one spec repeats a slug. `src/lib/node-status/spec-declaration.ts` line 16 and lines 71-77 derive the same fact by matching an audit tag pattern over the whole spec source, with no section restriction and no code-span exclusion, and fold repeated slugs into a Set. The two disagree whenever an audit tag appears outside the Assertions section, inside a code span, or is repeated. `auditRuleSlugs` feeds node-status claim coverage in `src/lib/node-status/fold.ts`. The CI review of 2026-10-25T02:23:06Z on pull request 680 reported this as DEBT [consistency], and the SPX Maintainer accepted it at reviewed head 87913c5c958cf753123a5ba6bb9a018de6b52bfd in https://github.com/outcomeeng/spx/pull/680#issuecomment-6392531645.

**Impact:** Node-status claim coverage counts an audit slug that the spec-tree reader excludes, and accepts a repeated slug that the spec-tree reader rejects, so the status projection and the spec-tree snapshot report different audit rules for one spec.

**Settlement condition:** Both derivations read through the one spec-tree reader, which is the scope of outcomeeng/changes#776 ("spx reads audit and evidence tags outside code spans through one spec-tree reader"). That Change is blocked by outcomeeng/changes#317, which rewrites `src/lib/node-status/spec-declaration.ts`, and by outcomeeng/changes#480.

## Heading pattern takes cubic time on a line with long gaps `src/lib/spec-tree/leading-slug.ts` `src/domains/verify/probe-close-gate.ts` `performance`

**Evidence:** `HEADING_PATTERN` (`src/lib/spec-tree/leading-slug.ts` line 62) and `HEADING_LINE_PATTERN` (`src/domains/verify/probe-close-gate.ts` line 113) are the same expression, `/^#{1,6}[ \t]+(?<text>.*?)[ \t]*#*[ \t]*$/u`. Its lazy text group and the two space runs after it can all match the same spaces. Measured on December 28, 2026 on the line `# x`, a run of spaces and `x`: 8 ms for 250 spaces, 44 ms for 500, 353 ms for 1,000. With a second run of spaces before the text, 4,000 spaces in each run took 15.9 seconds. SonarCloud reports both lines on `main` under rule S8786, and they are two of the findings that hold its reliability rating at C.

**Impact:** One heading line with a few thousand spaces in a spec stalls each command that reads the spec's leading slugs or its Probe groups. No spec in the tree holds such a line.

**Settlement condition:** One heading reader serves both modules and takes linear time, and a case with a long run of spaces inside a heading covers it.
