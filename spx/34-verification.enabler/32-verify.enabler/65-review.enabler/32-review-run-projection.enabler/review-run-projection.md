# Review Run Projection

PROVIDES review envelope, reviewed-unit, and finding projection over validated review terminal metadata and review evidence from `spx/34-verification.enabler/32-verify.enabler/65-review.enabler/21-review-evidence-model.enabler`, plus review's finding-identity and reviewed-unit connection to the run-set context projection from `spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler`
SO THAT review producers, GitHub backends, local renderers, and other delivery surfaces
CAN render formal-review-shaped evidence from individual verification runs and compare a sealed review with the earlier ones of its merge period without parsing rendered review text

## Assertions

### Scenarios

- Given a reviewed file with no finding, when review scope evidence is recorded, then the run projection includes the reviewed unit without adding a finding ([test](tests/review-scope.scenario.l1.test.ts))

### Mappings

- Review terminal metadata maps provider identity when present, actor, state, body, submitted time, commit identity, and URL when present into the review run projection ([test](tests/review-envelope.mapping.l1.test.ts))
- The findings of a review run that holds a judgment map to its terminal status: at least one finding with the outcome `blocks` maps to `rejected`, and none, with or without `older` findings, maps to `approved`; `finish` refuses a supplied terminal status and an envelope state `approved` or `changes_requested` that says otherwise, while the envelope state `commented` and the coverage state of a reviewed unit change nothing ([test](tests/review-envelope.mapping.l1.test.ts))
- A review run without a judgment maps to its terminal status by its labels, its coverage states, and its envelope: an earlier finding labeled `BLOCKING` or `DEBT` or a reviewed unit in a finding coverage state maps to `rejected`; without either, the envelope state `approved` maps to `approved` and `changes_requested` to `rejected`, and `commented` or no terminal metadata preserves the supplied status; `finish` refuses a supplied status or an envelope state that says otherwise, and terminal metadata that holds `judges` or `withdrawn`, and a run sealed before keeps the status it was sealed with ([test](tests/review-envelope.mapping.l1.test.ts))
- The findings of the judgment map to a sealed or a refused `finish`: each one recorded once, or withdrawn once with a reason and a confirming session, maps to the terminal status the outcomes give; one that is neither, one that is both or is withdrawn twice, a finding or a withdrawal that does not stand in the judgment, a `finish` without terminal metadata or with metadata that names no judge, and a second look or a withdrawal whose session is the first of `judges` or stands not in it map to a refused `finish` that names the unmet requirement and the finding or the session it concerns, seals nothing, and records no terminal completion ([test](tests/review-envelope.mapping.l1.test.ts))
- Review finding input maps provider identity when present, original commit identity, body, URL when present, and the SPX finding metadata — `ground`, `fault`, `against`, `outcome`, `summary`, the `carrier` of an `older` finding, and the `secondLook` of a finding that had one — into the review run projection, with each piece in the fields of its form and in its order, so the projection invents no field ([test](tests/review-comment.mapping.l1.test.ts))
- Earlier finding input maps provider identity when present, original commit identity, body, URL when present, and the disposition, summary, entry reference, and base-ref evidence it carries into the review run projection, together with the path, line or position, side, and diff hunk of an anchored one; an unanchored one maps without line, position, side, or diff hunk, and one that concerns the changeset as a whole maps without a path, so the projection invents none of those fields ([test](tests/review-comment.mapping.l1.test.ts))
- The judgment maps its Change reference and checksum, or the reason why there is none, into the review run projection, and the terminal metadata maps `judges` in order and each withdrawn finding with its reason and session beside the findings ([test](tests/review-comment.mapping.l1.test.ts))

### Properties

- For every run set of sealed reviews, run evidence projects through the review finding-identity extractor and reviewed-unit scope key into active, resolved, reopened, and coverage-gap groups, and the judgment of a run, which is no reviewed unit, opens no coverage gap ([test](tests/review-run-set.property.l1.test.ts))

- Review finding identity composes the review verification type, a subject, and the SPX finding summary, where the subject is the form and the path of the first piece in `fault`, and the form alone for a piece of the record, and is invariant under changes to the line and the text of that piece, every other piece of `fault` and `against`, second look, ground, outcome, carrier, URL, provider identity, body, and original commit ([test](tests/review-run-set-identity.property.l1.test.ts))
- The reviewed-unit scope key composes the anchor side and path and is invariant under changes to commit, coverage state, line, position, URL, and provider identity ([test](tests/review-run-set-identity.property.l1.test.ts))
- Payload-shaped review identity adapters are total: a validated review payload maps through its schema fields and a non-conforming payload maps to a whole-payload canonical identity without throwing ([test](tests/review-run-set-identity.property.l1.test.ts))

### Compliance

- ALWAYS: review payload projection preserves provider identity and SPX finding metadata as structured fields rather than deriving review identity from rendered text ([audit])
- ALWAYS: review prior-run context consumes merge-period identity, run-set addressing, and the finding-identity key from `spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler` rather than redefining them ([audit])
