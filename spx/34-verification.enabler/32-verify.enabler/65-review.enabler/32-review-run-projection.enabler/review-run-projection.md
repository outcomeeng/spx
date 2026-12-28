# Review Run Projection

PROVIDES review envelope, reviewed-unit, and finding projection over validated review terminal metadata and review evidence from `spx/34-verification.enabler/32-verify.enabler/65-review.enabler/21-review-evidence-model.enabler`, plus review's finding-identity and reviewed-unit connection to the run-set context projection from `spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler`
SO THAT review producers, GitHub backends, local renderers, and other delivery surfaces
CAN render formal-review-shaped evidence from individual verification runs and compare a sealed review with the earlier ones of its merge period without parsing rendered review text

## Assertions

### Scenarios

- Given a reviewed file with no finding, when review scope evidence is recorded, then the run projection includes the reviewed unit without adding a finding ([test](tests/review-scope.scenario.l1.test.ts))

### Mappings

- Review terminal metadata maps into the review run projection as the case envelope of review-projection in the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) states ([test](tests/review-envelope.mapping.l1.test.ts))
- The evidence of a review run that holds a judgment maps to its terminal status as review-terminal-status in the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) states ([test](tests/review-envelope.mapping.l1.test.ts))
- The evidence of a review run without a judgment maps to its terminal status as earlier-terminal-status in the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) states, and one sealed before keeps its status as the case sealed-earlier of review-projection states ([test](tests/review-envelope.mapping.l1.test.ts))
- The findings of the judgment map to a sealed or a refused `finish` as judgment-answers in the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) states ([test](tests/review-envelope.mapping.l1.test.ts))
- Review finding input maps into the review run projection as the case finding of review-projection in the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) states ([test](tests/review-comment.mapping.l1.test.ts))
- Earlier finding input maps into the review run projection as the case earlier-finding of review-projection in the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) states ([test](tests/review-comment.mapping.l1.test.ts))
- The judgment, `judges`, and each withdrawn finding map into the review run projection as the cases judgment and envelope of review-projection in the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) state ([test](tests/review-comment.mapping.l1.test.ts))

### Properties

- For every run set of sealed reviews, run evidence projects through the review finding-identity extractor and reviewed-unit scope key into active, resolved, reopened, and coverage-gap groups, and the judgment of a run, which is no reviewed unit, opens no coverage gap ([test](tests/review-run-set.property.l1.test.ts))

- The identity of a review finding and of an earlier finding holds to finding-identity-fields, finding-identity-equality, and finding-identity-invariance of the [run-set connection decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/32-review-run-projection.enabler/21-review-run-set-connection.adr.md) ([test](tests/review-run-set-identity.property.l1.test.ts))
- The scope key of a reviewed unit and of a judgment holds to unit-key-fields and judgment-key of the [run-set connection decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/32-review-run-projection.enabler/21-review-run-set-connection.adr.md) ([test](tests/review-run-set-identity.property.l1.test.ts))
- The payload adapters of review map every journal payload without throwing, as finding-adapter and unit-adapter of the [run-set connection decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/32-review-run-projection.enabler/21-review-run-set-connection.adr.md) state ([test](tests/review-run-set-identity.property.l1.test.ts))

### Compliance

- ALWAYS: review payload projection preserves provider identity and SPX finding metadata as structured fields rather than deriving review identity from rendered text ([audit])
- ALWAYS: the comparison of review runs takes its keys and its addressing from the run-set domain, as run-set-keys-consumed of the [run-set connection decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/32-review-run-projection.enabler/21-review-run-set-connection.adr.md) states ([audit])
