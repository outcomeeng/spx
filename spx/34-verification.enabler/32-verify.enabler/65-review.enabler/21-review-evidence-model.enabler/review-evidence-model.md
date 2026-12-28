# Review Evidence Model

PROVIDES review evidence validation over platform-neutral review envelopes, reviewed units, judgments, review findings that show a fault by pieces, and earlier findings that carry a label
SO THAT review producers, GitHub backends, local renderers, and other delivery surfaces
CAN validate review payloads without requiring provider-specific command vocabulary

## Assertions

### Conformance

- Review envelope payloads conform to review-envelope-schema of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) ([test](tests/review-payload.conformance.l1.test.ts))
- Review scope payloads that record a reviewed unit conform to reviewed-unit-schema of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) ([test](tests/review-payload.conformance.l1.test.ts))
- Review finding payloads conform to review-finding-schema of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) ([test](tests/review-payload.conformance.l1.test.ts))
- Each piece of a review finding conforms to exactly one of line-piece, removed-line-piece, place-piece, absent-file-piece, missing-thing-piece, line-elsewhere-piece, and record-piece, and to piece-values, of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) ([test](tests/review-payload.conformance.l1.test.ts))
- The carrier of a review finding conforms to carrier-schema of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) ([test](tests/review-payload.conformance.l1.test.ts))
- The second look of a review finding conforms to second-look-schema of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) ([test](tests/review-payload.conformance.l1.test.ts))
- A judgment, the other review scope payload, conforms to judgment-schema of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) ([test](tests/review-payload.conformance.l1.test.ts))
- Review terminal metadata conforms to terminal-metadata-schema of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md), in a judged run and in one in the earlier form ([test](tests/review-payload.conformance.l1.test.ts))
- Earlier findings conform to earlier-finding-schema of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) ([test](tests/review-payload.conformance.l1.test.ts))

### Properties

- Every review payload, whichever backend carries it, validates without requiring a field of one platform, as provider-fields-optional of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) states ([test](tests/review-payload.property.l1.test.ts))

### Compliance

- ALWAYS: review scope and finding payloads validate through the shared verification-type evidence-validator registry before journal events append ([audit])
- ALWAYS: a refused review payload appends no journal event and gets a reason, as refusal-before-append of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) states ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- NEVER: an incomplete review finding, as incomplete-finding-refused of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) names it, is recorded ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- NEVER: a review finding with a misformed piece, as misformed-piece-refused of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) names it, is recorded ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- NEVER: a review finding whose carrier does not fit its outcome, as carrier-fits-outcome of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) names it, is recorded ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- NEVER: a review finding whose second look does not fit its outcome, as second-look-fits-outcome of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) names it, is recorded ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- NEVER: a review finding that comes before the judgment or does not answer to it, as judgment-before-findings and answer-to-the-judgment of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) name it, is recorded ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- NEVER: a second judgment, a misformed one, or one that does not name the Change as the run does, as judgment-before-findings, misformed-judgment-refused, and judgment-names-the-change-of-the-run of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) name them, is recorded ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- NEVER: a run mixes the judged and the earlier form of a review, as forms-never-mixed of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) names it ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- ALWAYS: a finding payload without a mark of either form is read by the form of its run, as unmarked-payload of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) states ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- NEVER: a misformed earlier finding, as misformed-earlier-finding-refused of the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) names it, is recorded ([test](tests/review-evidence-validation.compliance.l1.test.ts))
