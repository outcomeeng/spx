# Open Issues

## The invalid-identifier generator can draw a valid draft identifier

- Review: SPX Contributor 2's full run of #1531 on 2026-12-09, reproduced on main at `f5d1fb4cd` with `SPX_PROPERTY_SEED=462209976`
- Evidence: `arbitraryInvalidDraftId` in `testing/generators/change-drafts.ts` includes `arbitraryDraftId().map((id) => id.toUpperCase())`. A draft identifier whose hex digits are all numerals, such as `00000000-0000-7000-8000-000000000000`, upper-cases to itself and stays a valid lowercase UUIDv7. With that seed, `no-overwrite-no-escape` in `tests/drafts.compliance.l1.test.ts` draws it as the invalid identifier, `delete(kind, invalidId)` resolves with `removed: false` as the store should, and the test's expectation that it rejects with `invalidId` fails after 9 runs. The other 20 tests of the Node pass with the same seed.
- Impact: any full run whose random seed reaches this case fails on a Node it did not touch, and the failed run cannot seal the passed result a status projection needs, so unrelated Changesets stall on a rerun.
- Resolution: keep the upper-case branch only for identifiers that hold at least one hex letter, so every value `arbitraryInvalidDraftId` draws is invalid, and keep seed `462209976` reproducing the case as the regression check.
