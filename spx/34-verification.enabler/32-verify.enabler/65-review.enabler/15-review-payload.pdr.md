# Review Payload

Review verification runs store a platform-neutral review envelope and review comments that are anchored to a diff line, unanchored to a path, or unanchored to the changeset as a whole. GitHub formal reviews are an external shape SPX can ingest or project, while the product model stays provider-neutral: review terminal metadata records submission identity and state, and comment data records human-readable findings, whether anchored or unanchored. A review finding's SPX metadata carries one disposition, `BLOCKING`, `DEBT`, or `FILED`: `BLOCKING` and `DEBT` name a defect the changeset introduces and are the only dispositions the envelope-derived terminal status reads; `FILED` names a defect that is observable at the scope's base ref, so the changeset does not introduce it, and the finding names both that base-ref evidence and where the defect is carried: the open Change that covers it, or the list put to the Operator.

## Rationale

Formal review systems separate the review submission from inline comments. Preserving that shape lets SPX persist review evidence once and project it to GitHub, local output, or other delivery surfaces without making one provider's API the product model.

The disposition is one axis, extended rather than paired with a second field, so the projection reads one value per finding. `DEBT` names a defect this changeset introduces and rejects the run as `BLOCKING` does; `FILED` names a defect outside the changeset that is carried elsewhere, so a Reviewer records it without rejecting the run. A defect the changeset introduces keeps `BLOCKING` or `DEBT` even when an open Change covers it, because the base-ref evidence a `FILED` finding carries is what places the defect outside the changeset.

## Product properties

1. Review `finish` records the review envelope as verification-type terminal metadata with provider identity when present, actor, state, body, submitted time, commit identity, and URL when present. Review states `approved` and `changes_requested` derive terminal status when evidence does not already determine it; review state `commented` and omitted terminal metadata do not derive terminal status, so the supplied terminal status is preserved unless finding or scope evidence creates a conflict. Review evidence determines rejection only through a finding whose disposition is `BLOCKING` or `DEBT` or a reviewed unit whose coverage state is a finding; a run whose findings are all `FILED` takes the envelope's status, with those findings retained under their own disposition.
2. A review comment is anchored or unanchored. An anchored comment records path, line or position, side, and diff hunk. An unanchored comment carries neither line nor position, and records no side and no diff hunk; it records a path when it concerns one path, and no path when it concerns the changeset as a whole. A comment carrying some but not all of line-or-position, side, and diff hunk is neither shape and is invalid. Every comment, anchored or unanchored, records provider identity when present, original commit identity, URL when present, body, and SPX finding metadata when the comment is a finding: the disposition (`BLOCKING`, `DEBT`, or `FILED`) and summary, plus, for a `FILED` finding, the carrier reference — either the open Change that covers the defect, in the canonical `owner/repo#number` form, or the list put to the Operator, as an `https://` URL, and never both — and base-ref evidence, a location observable at the scope's base ref.
3. Reviewed scope units and review findings remain separate evidence: a reviewed scope unit records provider identity when present, path, optional line or position range, side, commit identity, coverage state, and optional URL; a reviewed unit can be clean, and an anchored finding anchors to the reviewed unit it concerns, while an unanchored finding concerns no reviewed unit.

## Verification

### Testing

- ALWAYS: review terminal metadata validation accepts platform-neutral review envelope payloads with or without provider identity and without requiring GitHub-specific command vocabulary ([conformance])
- ALWAYS: review finding validation accepts platform-neutral review comment payloads in the anchored shape, carrying a path, a line or position, a side, and a diff hunk, and in the unanchored shape, carrying none of line, position, side, and diff hunk, with a path or without one, and rejects a payload carrying only part of the anchor, without requiring GitHub-specific command vocabulary ([conformance])
- ALWAYS: a `FILED` review finding without its carrier reference, with a carrier reference in neither form or in both, or without base-ref evidence, is rejected before any journal event appends, naming the failing field path ([compliance])
- ALWAYS: review scope validation accepts platform-neutral reviewed-unit payloads carrying GitHub-shaped anchors without requiring GitHub-specific command vocabulary ([conformance])
- ALWAYS: review projection maps review envelopes and review comments into separate structured fields ([mapping])
- ALWAYS: review evidence determines rejection only through a finding whose disposition is `BLOCKING` or `DEBT` or a reviewed unit in a finding coverage state; a run whose findings are all `FILED` takes the envelope's status ([mapping])
- ALWAYS: clean reviewed units can be recorded through scope evidence without inventing a finding ([compliance])
- NEVER: the review payload schema makes GitHub provider fields mandatory for non-GitHub backends or local runs ([property])

### Audit

- ALWAYS: review payload specifications keep platform provider identity optional and distinguish provider projection from the SPX product model ([audit])
