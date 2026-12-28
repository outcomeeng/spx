# Review Run-Set Connection

DEFINES subject AS, for a finding that shows its fault by pieces, the form and the path of the first piece in its `fault`, and the form alone where that piece is wording of the record, which has no path; and, for an earlier finding, which the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) defines, the side and the path of its anchor, the path alone where it has no anchor, and one review-owned constant for the changeset where it has no path

CONSTRAINS how review findings and reviewed units reach the run-set projection that compares the sealed reviews of one merge period
TO pure functions in `src/domains/verify/review-run-set.ts` that supply the finding identity and the unit key of a review as the typed parameters the projection accepts, per [`spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler/21-run-set-architecture.adr.md`](spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler/21-run-set-architecture.adr.md)
SO THAT the same fault, recorded in one form, keeps one identity across the commits of a merge period, and no Reviewer judges with the result of an earlier review in hand

## Verification

### Test.Property: finding identity

- finding-identity-fields: For every validated finding and every validated earlier finding, its identity record holds the verification type `review`, its subject, the review-owned empty rule component, and its summary as the fingerprint.
- finding-identity-equality: For every two payloads that are each a validated finding or a validated earlier finding, their identity keys are equal exactly when their subjects and summaries are equal; subjects of two piece forms, subjects of an earlier finding with an anchor, with a path alone, and without a path, and the subjects of a finding and of an earlier finding are never equal.
- finding-identity-invariance: For every validated finding, a change to the line or text of its first piece, to any other piece of `fault` or `against`, or to its second look, ground, outcome, carrier, URL, provider identity, body, or original commit leaves its identity unchanged; for every validated earlier finding, a change to its line, position, diff hunk, body, original commit, label, entry, base evidence, provider identity, or URL leaves its identity unchanged too.

### Test.Property: unit key

- unit-key-fields: For every two reviewed units, their scope keys are equal exactly when their anchor side and path are equal, whatever their commit, coverage state, line, position, URL, and provider identity.
- judgment-key: For every two judgments, their scope keys are equal, and the key of a judgment never equals that of a reviewed unit.

### Test.Property: payload adapters

- finding-adapter: For every journal payload, the finding adapter gives a validated finding and a validated earlier finding the identity finding-identity-fields states, and every other payload a canonical identity of the whole payload, without throwing.
- unit-adapter: For every journal payload, the unit adapter gives a validated reviewed unit the key unit-key-fields states, a validated judgment the one key judgment-key states, and every other payload a canonical identity of the whole payload, without throwing.

### Audit: comparison

- sealed-reviews-alone: NEVER: an unsealed review run enters the comparison of a review run set, as the newest run or as an earlier one.
- reviewer-gets-no-earlier-review: NEVER: a Reviewer receives a finding or a verdict of an earlier review; the comparison follows the seal.
- every-earlier-review-compared: ALWAYS: the projection compares a sealed review with every earlier sealed review of its merge period, and review supplies no selector that narrows them.

### Audit: module boundaries

- pure-connection: ALWAYS: the connection functions stand in `src/domains/verify/review-run-set.ts` as pure, deterministic functions without filesystem, process, journal-storage, or command-layer imports, and import the review payload contracts from the verify domain and the identity-field contracts from the run-set domain.
- run-set-keys-consumed: NEVER: review redefines the merge-period identity, the run-set addressing, or the finding-identity key function; the connection uses the exports of the run-set domain.
- real-payloads-in-tests: ALWAYS: tests exercise the connection functions through constructed typed evidence and the domain's public generators, without `vi.mock()`, `jest.mock()`, or module interception in place of a payload or the projection.
