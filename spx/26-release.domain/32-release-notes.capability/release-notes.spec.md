---
id: 01a2b33f-f0d9-7f0c-a681-7ac5f5edeb56
malleability: spec
---

# Release Notes

PROVIDES agent-authored release notes generated from the release data and the product context selected for the release's changes
SO THAT a published release
CAN carry human-readable notes that describe and group the release's changes

## Assertions

### Test.Scenario: changelog file

- changelog-path-resolved:
  - Given the resolved configuration
  - When the release-notes output path is resolved
  - Then it is the configured changelog file, `CHANGELOG.md` by default, within the product working tree
- notes-written:
  - Given a staged artifact carrying the release's version section
  - When release-notes generation completes
  - Then that artifact exists at the resolved changelog path

### Test.Conformance: structure

- keep-a-changelog: Only staged artifacts conforming to the Keep a Changelog structure are promoted to the resolved changelog path

### Test.Mapping: audit-verdict

The answer of the faithfulness auditor maps by its first whitespace-delimited token to what happens to the notes.

| Case     | First token     | Notes                                            |
| -------- | --------------- | ------------------------------------------------ |
| approved | `APPROVED`      | approved, whatever explanatory text follows      |
| rejected | `REJECTED`      | rejected                                         |
| invalid  | any other token | rejected, and the verdict is reported as invalid |

### Test.Property: inputs

- same-inputs-for-both: For every release input and selected product context, the producer and the faithfulness auditor receive identical shared standards, commit subjects and bodies, changed paths, and product context; the producer additionally receives the checked canonical staged artifact path seeded from existing changelog content, and the auditor receives the generated release section
- every-owner-contributes: Every changed implementation path contributes context for each distinct candidate owner and governing lowest common ancestor resolved across the release-range endpoint trees; shared or multiply claimed paths retain every candidate, deleted paths resolve from the earlier endpoint, and a path unresolved at both endpoints fails before the producer or auditor runs

### Test.Compliance: generation

- every-commit-stays: NEVER: a commit's conventional type removes it from the producer's or auditor's inputs; every release commit remains available for judgment, including decision and specification changes
- atomic-promotion: ALWAYS: structurally validated, faithfulness-audited staged notes atomically replace the checked canonical changelog path without exposing partial content
- tree-optional-context-required: ALWAYS: absence of a spec tree permits generation from release data, while failure to read selected context fails before agent invocation
- changelog-containment: ALWAYS: the resolved changelog path is lexically and canonically contained within the product working tree, staged and promoted read-back use checked canonical artifact paths through a no-follow artifact reader, promotion revalidates the checked final target binding before atomically replacing it from a fully written temporary sibling, final-path symlink swaps fail before promoted notes are accepted, ancestor-directory swaps fail before promotion is accepted, and a configured changelog path that escapes through traversal, symlink resolution, a final output-path symlink, an existing directory target, or an existing file ancestor is rejected

### Audit: judgment of changes

- effect-for-users: ALWAYS: generation and auditing first interpret each change in the product's scope, audiences, and capabilities, from product specification through decisions, specifications, evidence and implementation, and notes group the changes by their effect for users; notes that describe a change without such an effect, spread one effect over several entries, or present a changed declaration as implemented behavior fail, and so do standards that allow one of these.
- shared-standards-block: ALWAYS: producer and auditor carry the one standards block of `src/domains/release/release-notes-standards.ts` unchanged; a second statement of these standards in a prompt fails, and so does an exclusion by commit type or by implementation terms.
- intent-and-delivery: ALWAYS: the standards read intent from the product specification, decisions and specifications, and delivered behavior from evidence and implementation; a standard that takes a specification alone as proof of behavior fails.

### Audit: composition

- injected-agent-runner: ALWAYS: the producer runs through the agent interface of `src/agent/`, in a working directory the caller names, with file read, write and edit alone and a mode that waits for nobody; a producer started another way fails.
- pure-notes-composition: ALWAYS: the composition in `src/domains/release/` reaches agents, paths, files, staging and promotion through injected inputs alone; an import of a file-system or process module there fails.
- context-read-boundary: ALWAYS: the command layer reads the product context once, over both release endpoints and through the public spec-tree surface, and hands the same context to both agents; a read of context inside the prompt assembly, or a second selection for the auditor, fails.

### Audit: staging

- staged-then-promoted: ALWAYS: the agent writes a staged file seeded from the existing changelog, and only validated notes reach the changelog, through the promotion boundary and the atomic file write; an agent that is given the changelog path itself fails, and so does a promotion by another way of writing.
- containment-check-times: ALWAYS: the changelog path is checked before the agent runs, before the staged notes are read back, after they are read back, and before the promotion is accepted; a missing check fails.
- validated-notes-proceed: ALWAYS: the release proceeds only on notes that conform to the structure, passed the auditor, and read back from the changelog with the staged bytes; a path to success that skips one of the three fails.
- artifact-validation-tests: ALWAYS: every test injects the agent runner, level-1 tests validate artifacts in memory, and one level-2 test uses real temporary files; a test that starts a model, or a level-1 test that touches the disk, fails.

### Test.Scenario: real boundary

- agrees-with-real-file-system:
  - Given one release whose staged notes follow the Keep a Changelog structure, once in memory and once in a temporary product directory
  - When release-notes generation runs over each with one controlled agent
  - Then both hold the same changelog
- real-symlink-unpromoted:
  - Given a temporary product directory whose changelog path is a symbolic link to a file outside that directory
  - When release-notes generation runs
  - Then it fails, and the linked file does not change
