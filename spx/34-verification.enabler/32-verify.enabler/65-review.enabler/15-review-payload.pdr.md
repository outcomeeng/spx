# Review Payload

Review verification runs store a platform-neutral review envelope and review comments that are anchored to a diff line, unanchored to a path, or unanchored to the changeset as a whole. GitHub formal reviews are an external shape SPX can ingest or project, while the product model stays provider-neutral: review terminal metadata records submission identity and state, and comment data records human-readable findings, whether anchored or unanchored. A review finding's SPX metadata carries one disposition, `BLOCKING`, `DEBT`, `FILED`, or `STALE`: `BLOCKING` and `DEBT` name a defect the changeset introduces, and `BLOCKING` alone rejects the run; `FILED` names a defect the changeset does not introduce — the owning node's `ISSUES.md` entry exists at the scope's base ref, or the defect is observable at the base ref and the changeset records the entry — and the finding names both the entry and the base-ref evidence; `STALE` names an `ISSUES.md` entry whose defect the Verifier can no longer observe, carries no defect, and names the entry and the evidence of absence.

## Rationale

Formal review systems separate the review submission from inline comments. Preserving that shape lets SPX persist review evidence once and project it to GitHub, local output, or other delivery surfaces without making one provider's API the product model.

The disposition is one axis, extended rather than paired with a second field, so the projection reads one value per finding. `DEBT` names a defect this changeset introduces and the merge accepts as known, so it stays in the sealed run and rejects nothing; `FILED` names a defect outside the changeset already recorded elsewhere, so a Reviewer records it without re-raising it and without rejecting the run; `STALE` records that a recorded defect is gone so the Author removes the entry through the coordination note's own workflow. A defect the changeset introduces keeps `BLOCKING` or `DEBT` whatever `ISSUES.md` says, because the entry reference and base-ref evidence a `FILED` finding carries are what place the defect outside the changeset.

## Product properties

1. Review `finish` records the review envelope as verification-type terminal metadata with provider identity when present, actor, state, body, submitted time, commit identity, and URL when present. The recorded findings alone determine the terminal status: a run with at least one `BLOCKING` finding seals `rejected`, and a run without one never seals `rejected`, so it seals `approved` when it seals, with each `DEBT`, `FILED`, and `STALE` finding retained under its own disposition. A reviewed unit's coverage state determines no terminal status, but a unit in a finding coverage state requires a recorded finding, whatever its disposition, that names the unit's path: review `finish` refuses a run holding such a unit without that finding and names the path. Review `finish` refuses a supplied terminal status that differs from the one the findings determine, and refuses review state `approved` on a run with a `BLOCKING` finding and `changes_requested` on a run without one; review state `commented` and omitted terminal metadata conflict with neither status.
2. A review comment is anchored or unanchored. An anchored comment records path, line or position, side, and diff hunk. An unanchored comment carries neither line nor position, and records no side and no diff hunk; it records a path when it concerns one path, and no path when it concerns the changeset as a whole. A comment carrying some but not all of line-or-position, side, and diff hunk is neither shape and is invalid. Every comment, anchored or unanchored, records provider identity when present, original commit identity, URL when present, body, and SPX finding metadata when the comment is a finding: the disposition (`BLOCKING`, `DEBT`, `FILED`, or `STALE`) and summary, plus the `ISSUES.md` entry reference — the note's path and the entry's heading — for a `FILED` or `STALE` finding and base-ref evidence, a location observable at the scope's base ref, for a `FILED` finding.
3. Reviewed scope units and review findings remain separate evidence: a reviewed scope unit records provider identity when present, path, optional line or position range, side, commit identity, coverage state, and optional URL; a reviewed unit can be clean, and an anchored finding anchors to the reviewed unit it concerns, while an unanchored finding concerns no reviewed unit.

## Verification

### Testing

- ALWAYS: review terminal metadata validation accepts platform-neutral review envelope payloads with or without provider identity and without requiring GitHub-specific command vocabulary ([conformance])
- ALWAYS: review finding validation accepts platform-neutral review comment payloads in the anchored shape, carrying a path, a line or position, a side, and a diff hunk, and in the unanchored shape, carrying none of line, position, side, and diff hunk, with a path or without one, and rejects a payload carrying only part of the anchor, without requiring GitHub-specific command vocabulary ([conformance])
- ALWAYS: a `FILED` or `STALE` review finding without its entry reference, or a `FILED` finding without base-ref evidence, is rejected before any journal event appends, naming the missing field path ([compliance])
- ALWAYS: review scope validation accepts platform-neutral reviewed-unit payloads carrying GitHub-shaped anchors without requiring GitHub-specific command vocabulary ([conformance])
- ALWAYS: review projection maps review envelopes and review comments into separate structured fields ([mapping])
- ALWAYS: a review run with at least one `BLOCKING` finding seals `rejected`, and a review run without one never seals `rejected`, whatever its `DEBT`, `FILED`, and `STALE` findings and its reviewed units' coverage states, with every finding retained under its own disposition ([mapping])
- ALWAYS: review `finish` refuses a run holding a reviewed unit in a finding coverage state whose path no recorded finding names, naming that path, before it records terminal completion ([mapping])
- ALWAYS: review `finish` refuses a supplied terminal status or review state that conflicts with the status the findings determine, before it records terminal completion ([mapping])
- ALWAYS: clean reviewed units can be recorded through scope evidence without inventing a finding ([compliance])
- NEVER: the review payload schema makes GitHub provider fields mandatory for non-GitHub backends or local runs ([property])

### Audit

- ALWAYS: review payload specifications keep platform provider identity optional and distinguish provider projection from the SPX product model ([audit])
