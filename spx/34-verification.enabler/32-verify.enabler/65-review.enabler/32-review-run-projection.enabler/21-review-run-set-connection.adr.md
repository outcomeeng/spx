# Review Run-Set Connection

DEFINES subject AS the form and the path of the first piece in the `fault` of a finding, and the form alone where that piece is wording of the record, which has no path

CONSTRAINS how review findings and reviewed units reach the run-set projection that compares the sealed reviews of one merge period
TO pure functions in `src/domains/verify/review-run-set.ts` that supply the finding identity and the unit key of a review as the typed parameters the projection accepts, per [`spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler/21-run-set-architecture.adr.md`](spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler/21-run-set-architecture.adr.md)
SO THAT the same fault keeps one identity across the commits of a merge period, and no Reviewer judges with the result of an earlier review in hand

## Verification

### Test.Property: finding identity

- finding-identity-fields: For every validated finding, its identity record holds the verification type `review`, its subject, the review-owned empty rule component, and its summary as the fingerprint.
- finding-identity-equality: For every two validated findings, their identity keys are equal exactly when their subjects and summaries are equal, and subjects of two forms are never equal.
- finding-identity-invariance: For every validated finding, a change to the line or text of its first piece, to any other piece of `fault` or `against`, or to its second look, ground, outcome, carrier, URL, provider identity, body, or original commit leaves its identity unchanged.

### Test.Property: unit key

- unit-key-fields: For every two reviewed units, their scope keys are equal exactly when their anchor side and path are equal, whatever their commit, coverage state, line, position, URL, and provider identity.
- judgment-key: For every two judgments, their scope keys are equal, and the key of a judgment never equals that of a reviewed unit.

### Test.Property: payload adapters

- adapters-total: For every journal payload, an adapter narrows it through the review payload validators, and maps every other payload, a finding recorded with a label and without pieces included, to a canonical identity of the whole payload without throwing.

### Audit: comparison

- sealed-reviews-alone: NEVER: an unsealed review run enters the comparison of a review run set, as the newest run or as an earlier one.
- reviewer-gets-no-earlier-review: NEVER: a Reviewer receives a finding or a verdict of an earlier review; the comparison follows the seal.
- every-earlier-review-compared: ALWAYS: the projection compares a sealed review with every earlier sealed review of its merge period, and review supplies no selector that narrows them.

### Audit: module boundaries

- pure-connection: ALWAYS: the connection functions stand in `src/domains/verify/review-run-set.ts` as pure, deterministic functions without filesystem, process, journal-storage, or command-layer imports, and import the review payload contracts from the verify domain and the identity-field contracts from the run-set domain.
- run-set-keys-consumed: NEVER: review redefines the merge-period identity, the run-set addressing, or the finding-identity key function; the connection uses the exports of the run-set domain.
- real-payloads-in-tests: ALWAYS: tests exercise the connection functions through constructed typed evidence and the domain's public generators, without `vi.mock()`, `jest.mock()`, or module interception in place of a payload or the projection.
