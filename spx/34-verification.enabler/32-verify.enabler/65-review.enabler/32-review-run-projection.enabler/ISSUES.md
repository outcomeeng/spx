# Issues: review run projection

## A review run without any reviewed unit seals as approved

**Evidence:** `validateReviewTerminal` (`src/domains/verify/verify.ts`) reads the judgment, the recorded
findings and the terminal metadata, and requires no recorded reviewed unit. The envelope case of
`tests/review-envelope.mapping.l1.test.ts` starts a review run, records a judgment without findings and
no reviewed unit, finishes it with terminal status `approved`, and expects success. A run bound to
expectations is reconciled before it seals; an unbound run is not.

**Impact:** an unbound review run in which no file was reviewed yields the same sealed `approved`
verdict as a run that reviewed every file.

**Settlement condition:** the review specs state whether a run without a reviewed unit may seal, and
a linked test shows that `finish` behaves as stated.
