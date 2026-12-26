# Review Evidence Model

PROVIDES review evidence validation over platform-neutral review envelopes, reviewed units, judgments, and review findings that show a fault by pieces
SO THAT review producers, GitHub backends, local renderers, and other delivery surfaces
CAN validate review payloads without requiring provider-specific command vocabulary

## Assertions

### Conformance

- Review envelope payloads conform to the platform-neutral review envelope schema: provider identity when present, actor, state, body, submitted time, commit identity, and optional URL ([test](tests/review-payload.conformance.l1.test.ts))
- Review scope payloads conform to the platform-neutral reviewed-unit schema: provider identity when present, path, optional line or position range, side, commit identity, coverage state, and optional URL ([test](tests/review-payload.conformance.l1.test.ts))
- Review finding payloads conform to the platform-neutral review finding schema: original commit identity, body, provider identity and URL when present, and SPX finding metadata with a `ground` of `broken-rule`, `wrong-result`, `untrue`, `contradiction`, `unproven`, `undeclared`, `dead-name`, or `other`, at least one piece in `fault` and at least one in `against`, an `outcome` of `blocks` or `older`, a `summary`, a `carrier` with an `older` finding alone, and a `secondLook` where the decision asks for one ([test](tests/review-payload.conformance.l1.test.ts))
- A piece of a review finding conforms to exactly one of the seven forms the [review payload decision](spx/34-verification.enabler/32-verify.enabler/65-review.enabler/15-review-payload.pdr.md) names — line, removed line, place, absent file, missing thing, line elsewhere, and record — stands on a side that admits its form, and holds no field beside those of its form ([test](tests/review-payload.conformance.l1.test.ts))
- The carrier of an `older` review finding conforms to exactly one of two shapes: `change`, the open Change that covers the fault, in the canonical `owner/repo#number` form, or `list`, the list put to the Operator, as an `https://` URL ([test](tests/review-payload.conformance.l1.test.ts))
- The second look of a review finding conforms to one shape: `session`, the session that looked, and `change`, a list of pieces that is empty for an `older` finding and holds at least one for a finding that `blocks` ([test](tests/review-payload.conformance.l1.test.ts))
- A judgment conforms to one shape: `findings`, each with ground, `fault`, `against`, summary, and body and without `outcome`, `secondLook`, and `carrier`, and `change`, which holds either `reference`, in the canonical `owner/repo#number` form, with `bodySha256`, 64 lowercase hexadecimal characters, or `none` with a reason that holds more than blanks ([test](tests/review-payload.conformance.l1.test.ts))
- Review terminal metadata conforms to the envelope with `judges`, a list of at least one session, and `withdrawn`, a list of findings of the judgment, each with a reason that holds more than blanks and the `session` that confirmed the withdrawal ([test](tests/review-payload.conformance.l1.test.ts))

### Properties

- Review payload validation accepts local review findings and provider-backed review findings without requiring GitHub provider fields for every backend ([test](tests/review-payload.property.l1.test.ts))

### Compliance

- ALWAYS: review scope and finding payloads validate through the shared verification-type evidence-validator registry before journal events append ([audit])
- ALWAYS: a review scope or finding payload rejection reason names the failing payload field path or the unmet structural requirement ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- ALWAYS: a review finding is rejected before any journal event appends, naming the failing field path, when it lacks its `ground`, `outcome`, `summary`, body, or original commit, when its `ground` or `outcome` stands outside its vocabulary, when its `summary` or body holds blanks alone, or when `fault` or `against` holds no piece ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- ALWAYS: a review finding is rejected before any journal event appends, naming the failing piece by its side and position, when a piece fits none of the seven forms or holds a field beside those of its form, when a missing thing stands in `against`, when its `line` is no whole number from 1, when its `text` or `missing` holds blanks alone, when its `path` is absolute or leaves the repository, or when its `repository` or `commit` has another form ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- ALWAYS: a review finding is rejected before any journal event appends, naming the failing field path, when it is `older` and has no `carrier`, when its `carrier` holds neither `change` nor `list`, both, or a value in another form, or when it `blocks` and has a `carrier` ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- ALWAYS: a review finding is rejected before any journal event appends, naming the failing field path, when it is `older` and has no `secondLook` or one whose `change` holds a piece, or when it `blocks` and has a `secondLook` whose `change` is empty or differs from the last pieces of its `fault` ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- ALWAYS: a review finding is rejected before any journal event appends when the run holds no judgment, or when it has no `from` and the judgment holds no finding with the same ground, `against`, summary, and body, and the same `fault` before the pieces of its second look; a `from` that is no run token is rejected ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- ALWAYS: a judgment is rejected before any journal event appends when the run holds one already, when it holds a finding with an `outcome`, a `secondLook`, or a `carrier`, when its `change` holds neither a `reference` with `bodySha256` nor `none` with a reason, or both, or when its `reference` differs from the Change identity the run was started with ([test](tests/review-evidence-validation.compliance.l1.test.ts))
- NEVER: a review finding that carries a `disposition`, an `issuesEntry`, a `baseRefEvidence`, or a `path`, `line`, `position`, `side`, or `diffHunk` outside its pieces is accepted; it is rejected before any journal event appends, naming that field ([test](tests/review-evidence-validation.compliance.l1.test.ts))
