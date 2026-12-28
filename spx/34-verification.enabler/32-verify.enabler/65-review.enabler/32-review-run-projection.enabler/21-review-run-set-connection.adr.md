# Review Run-Set Connection

The review verification type connects to the run-set projection through review-owned pure functions in `src/domains/verify/review-run-set.ts`: a finding-identity extractor mapping a validated review finding to the run-set identity-field record — verification type `review`, a normalized subject, the review-owned empty rule component, and the SPX finding summary as the fingerprint — and a reviewed-unit scope key composed of the anchor side and path; the judgment of a run, which is no reviewed unit, takes one review-owned constant as its key. The subject of a finding is the form and the path of the first piece in its `fault`; the subject of a finding whose first piece is wording of the record, which has no path, is that form alone. Payload-shaped adapters narrow journal payloads through the review payload validators and are the review-supplied values for the typed extractor parameters the run-set context projection accepts, per [`spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler/21-run-set-architecture.adr.md`](spx/34-verification.enabler/32-verify.enabler/54-run-set-orchestration.enabler/21-run-set-architecture.adr.md). Review supplies no prior-context narrowing selector, so the projection compares a sealed review with every earlier sealed review of its merge period. The comparison follows the seal: a Reviewer receives no finding and no verdict of an earlier review.

## Rationale

The run-set architecture routes verification-type identity extraction through consumer-supplied typed parameters, so review's connection is a small module that owns the mapping and nothing else. It imports review payload contracts from the verify domain and identity-field contracts from the run-set domain — the dependency graph stays acyclic (`review-run-set → {verify, run-set}`, `run-set → verify`) where placing the mapping in either imported module would blur the substrate/type boundary or create a cycle.

The identity mapping keeps only what survives a merge period. The form and the path of the first piece name where the fault stands across commits, and the SPX finding summary names what the fault is, in the summary the review payload model requires of every finding. A second look adds its piece after the others, so the first piece stays the one the Reviewer named. Line, text, provider record identity, URL, and body move with each re-publication of the same fault, and the outcome says whether the changeset brought it in — a fault that `blocks` after being `older` is the same finding, so a changed outcome never fabricates a resolved-plus-new pair. A finding of a run sealed in the earlier form does not conform to the finding schema, so it takes the whole-payload identity and matches no finding of a later run. Review has no rule vocabulary, so the identity record's rule component is a review-owned empty constant rather than a fabricated taxonomy. The reviewed-unit scope key excludes the unit's commit and coverage state for the same reason: coverage gaps compare which units a run reviewed, and every run records fresh commits and fresh coverage observations for the same units.

A Reviewer who knows an earlier review can follow it, in the faults it names and in those it missed, and a second review made that way does not stand on its own. The projection therefore takes sealed reviews alone, the newest included, and sorts their findings once no Reviewer can act on the result.

A prior-context narrowing selector is omitted rather than stubbed: review prior context has no partition vocabulary to filter by — the run set is already addressed by merge period, verification type, scope type, and run-set scope key — and the projection's selector parameter remains open for a review filter if one ever earns its place.

The payload-shaped adapters stay total over journal payloads: evidence reaching them has already passed the review validators at fold time, but a non-conforming payload maps to a whole-payload canonical identity instead of throwing, so the projection remains a total function of its inputs.

## Invariants

- Two validated review findings share an identity key exactly when their subjects and SPX finding summaries are equal.
- A finding's subject is determined by the form and the path of the first piece in its `fault` alone, and by the form alone for a piece of the record; subjects of two forms are never equal.
- A validated review finding's identity is invariant under changes to the line and text of its first piece, every other piece of `fault` and `against`, second look, ground, outcome, carrier, URL, provider identity, body, and original commit.
- Two reviewed units share a scope key exactly when their anchor side and path are equal; two judgments always share one, and a judgment and a reviewed unit never do.
- The payload-shaped adapters are deterministic and total: identical payloads produce identical identity records and scope keys, whether or not the payload conforms to the review schemas.

## Verification

### Testing

- ALWAYS: the finding-identity extractor composes the identity-field record from the source-owned review verification-type token, a normalized subject built from the form and the path of the first piece in `fault`, and from the form alone for a piece of the record, the review-owned empty rule constant, and the SPX finding summary as the fingerprint ([property])
- NEVER: the line or text of the first piece, any other piece of `fault` or `against`, second look, ground, outcome, carrier, URL, provider identity, body, or original commit participate in review finding identity ([property])
- NEVER: commit, coverage state, line, position, URL, or provider identity participate in the reviewed-unit scope key ([property])
- ALWAYS: payload-shaped adapters narrow through the review payload validators and map a non-conforming payload to a whole-payload canonical identity instead of throwing ([property])

### Audit

- NEVER: an unsealed review run enters the comparison of a review run set, as the newest run or as an earlier one ([audit])
- ALWAYS: review run-set connection functions live in `src/domains/verify/review-run-set.ts` as pure functions with no filesystem, process, journal-storage, or command-layer imports, importing review payload contracts from the verify domain and identity-field contracts from the run-set domain ([audit])
- NEVER: review redefines merge-period identity, run-set addressing, or the finding-identity key function — the connection consumes the run-set domain's exports ([audit])
- ALWAYS: connection functions are exercised through constructed typed evidence and the domain's public generators; `vi.mock()`, `jest.mock()`, and module interception never stand in for payloads or the projection ([audit])
