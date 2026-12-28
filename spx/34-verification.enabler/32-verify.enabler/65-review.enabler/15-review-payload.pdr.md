# Review Payload

DEFINES finding AS one fault a review shows by pieces, with its ground, its outcome, and a summary
DEFINES piece AS one thing a finding points at, in exactly one of seven forms; the pieces in `fault` show the fault, and those in `against` are what it is measured against
DEFINES outcome AS `blocks` for a fault the changeset brings in, or `older` for a fault it does not bring in
DEFINES second look AS the search of a second session through the changeset for the change behind a fault
DEFINES judgment AS the findings as the Reviewer handed them over, with the Change they were judged against and before any outcome
DEFINES label AS the `disposition` of an earlier finding: `BLOCKING` and `DEBT` for a defect the changeset brings in, whatever an `ISSUES.md` says; `FILED` for a defect it does not bring in, as the entry and the evidence at the base show; `STALE` for an entry whose defect can no longer be observed, which is no defect itself, and whose body names the evidence that it is gone
DEFINES earlier finding AS a fault or a stale entry recorded with a label and without pieces
DEFINES mark AS a field that shows the form of a payload: `ground`, `fault`, `against`, `outcome`, `carrier`, or `secondLook` marks a finding, and `disposition`, `issuesEntry`, or `baseRefEvidence`, or a `path`, `line`, `position`, `side`, or `diffHunk` outside pieces, marks an earlier finding
DEFINES form of a run AS `judged` for a review run that holds a judgment, or `earlier` for one that holds none

GOVERNS the evidence a `review` verification run records, from the Reviewer's judgment to the sealed status, whichever platform carries the review
SO THAT producers of a review, surfaces that deliver it, and a merge that reads its verdict
CAN RELY ON one provider-neutral record that names its form: in a judged run every finding shows its fault by pieces and answers to the judgment, and the findings alone decide the verdict, while a run in the earlier form keeps the rules of its labels

## Verification

### Test.Conformance: payload shapes

- review-envelope-schema: ALWAYS: a review envelope holds actor, state, body, submitted time, and commit identity, and provider identity and URL when present; it is accepted with or without provider identity.
- reviewed-unit-schema: ALWAYS: a reviewed unit holds path, side, commit identity, and coverage state, and provider identity, a line or position range, and URL when present.
- review-finding-schema: ALWAYS: a finding holds its original commit identity and a body, and, in a group of its own for the metadata of SPX, a `ground` of `broken-rule`, `wrong-result`, `untrue`, `contradiction`, `unproven`, `undeclared`, `dead-name`, or `other`, at least one piece in `fault` and at least one in `against`, an `outcome` of `blocks` or `older`, and a `summary`, and provider identity and URL when present; its `summary` and its body hold more than blanks.
- carrier-schema: ALWAYS: a `carrier` holds exactly one of `change`, the open Change that covers the fault, in the canonical `owner/repo#number` form, and `list`, the list put to the Operator, as an `https://` URL.
- second-look-schema: ALWAYS: a `secondLook` holds `session`, the session that looked, and `change`, the pieces it found, which is empty where it found none.
- judgment-schema: ALWAYS: a judgment, recorded as scope evidence, holds `findings`, each with ground, `fault`, `against`, summary, and body, in the values review-finding-schema and the piece forms admit, and no other field, and empty where the Reviewer found no fault, and `change`, which is either `reference`, in the canonical `owner/repo#number` form, with `bodySha256`, the SHA-256 of the text of that Change's record as 64 lowercase hexadecimal characters, or `none` with the reason why there is none, which holds more than blanks.
- terminal-metadata-schema: ALWAYS: the terminal metadata of a run in the earlier form holds the envelope alone, and that of a judged run holds the envelope, `judges`, a list of at least one session that judged, the one that made the judgment first and the one that seals last, and `withdrawn`, the findings of the judgment taken back, each with a reason that holds more than blanks and the `session` that confirmed it.
- earlier-finding-schema: ALWAYS: an earlier finding holds its original commit identity and a body, and, in the group for the metadata of SPX, a `disposition` of `BLOCKING`, `DEBT`, `FILED`, or `STALE`, a `summary`, an `issuesEntry` with the path of the note and the heading of the entry, which a `FILED` or `STALE` one needs and any other may carry, and `baseRefEvidence`, a location at the scope's base, which a `FILED` one needs and any other may carry, and provider identity and URL when present; it is either anchored, with a path, a line or position, a side, and a diff hunk, and then concerns the reviewed unit of that path, or unanchored, with none of line, position, side, and diff hunk, with a path only where it concerns one, and in either case without a reviewed unit it concerns.

### Test.Conformance: piece forms

- line-piece: ALWAYS: a line piece holds `path`, `line`, and `text`, and names a line as it stands at the scope's head.
- removed-line-piece: ALWAYS: a removed-line piece holds `path`, `line`, `text`, and `side` with the value `removed`, and names a line as it stood at the scope's base.
- place-piece: ALWAYS: a place piece holds `path` alone, and names the place of a file.
- absent-file-piece: ALWAYS: an absent-file piece holds `path` and `absent` with the value `true`, and names a file that stands neither at the base nor at the head.
- missing-thing-piece: ALWAYS: a missing-thing piece holds `missing`, what is missing, and `path`, the place where it should stand, and stands in `fault` alone.
- line-elsewhere-piece: ALWAYS: a line-elsewhere piece holds `repository`, `commit`, `path`, `line`, and `text`, and names a line of a file in another repository at a commit.
- record-piece: ALWAYS: a record piece holds `record` with the value `true` and `text`, and names wording of the record of the Change under review; it stands only in a run whose judgment names a Change.
- piece-values: ALWAYS: a `path` is relative to the repository and stays inside it, a `line` is a whole number from 1, a `text` or `missing` holds more than blanks, a `repository` has the form `owner/repo`, and a `commit` is a full commit identity.

### Test.Compliance: refused findings

- refusal-before-append: ALWAYS: refused evidence of a review appends no journal event, and the reason names the failing field path, and for a piece its side and its position; where the payload is no object, or is in form and the run does not admit it, the reason names the unmet requirement, and the field that shows it where there is one.
- incomplete-finding-refused: NEVER: a finding is recorded without a ground, a summary, a body, an original commit, or an outcome, with a value outside their vocabulary, with a summary or a body of blanks alone, or with a side that holds no piece.
- misformed-piece-refused: NEVER: a finding is recorded with a piece that has none of the forms its side admits or holds a field beside those of its form, or a value piece-values does not admit, or with a record piece where the judgment names no Change.
- carrier-fits-outcome: NEVER: an `older` finding is recorded without a `carrier`, with a carrier that holds neither field or both, or with a value in another form, or a finding that `blocks` is recorded with one.
- second-look-fits-outcome: NEVER: an `older` finding is recorded without a `secondLook` or with one that found a piece, or a finding that `blocks` is recorded with a `secondLook` that found none or whose pieces do not stand at the end of its `fault` in the same order.
- misformed-earlier-finding-refused: NEVER: an earlier finding is recorded without a body, an original commit, a summary, or a `disposition` of its vocabulary, with some but not all of line or position, side, and diff hunk, with all three and no path, without its `issuesEntry` where it is `FILED` or `STALE`, or without its `baseRefEvidence` where it is `FILED`.
- answer-to-the-judgment: NEVER: a finding is recorded that answers to no finding of the judgment, or to one that a recorded finding answers to already; it answers to one with the same ground, `against`, summary, and body, and with the same `fault` before the pieces of its second look.

### Test.Compliance: judgment

- judgment-before-findings: NEVER: a run records a finding before its judgment, or a second judgment.
- forms-never-mixed: NEVER: a run that holds a judgment records an earlier finding, a run that holds an earlier finding records a judgment, or any run records a payload with marks of both forms; the reason that refuses a finding payload so names its mark of an earlier finding.
- unmarked-payload: ALWAYS: a finding payload without a mark of either form is read as a finding in a judged run and as an earlier finding in any other, so the refusal of one that is otherwise complete names the missing `ground` in a judged run and the missing `disposition` in any other.
- misformed-judgment-refused: NEVER: a judgment is recorded that holds a finding without a ground of the vocabulary, a summary, a body, or a piece on each side, with a piece misformed-piece-refused names, or with an outcome, a second look, a carrier, or another field judgment-schema does not name, two findings that agree in ground, `fault`, `against`, summary, and body, or that names neither a Change with the checksum of its text nor the reason why there is none, or both.
- judgment-names-the-change-of-the-run: NEVER: a judgment names another Change than the run was started with, names none in a run started with one, or names one in a run started without one.
- clean-unit-without-finding: ALWAYS: a reviewed unit without a fault is recorded through scope evidence, and no finding is invented for it.

### Test.Mapping: judgment-answers

What became of the findings of the judgment decides whether `finish` seals a judged run. A refused `finish` names the unmet requirement and, where there is one, the finding or the session it concerns, seals nothing, and records no terminal completion.

| Case                     | State of the run at `finish`                                                                            | Result  |
| ------------------------ | ------------------------------------------------------------------------------------------------------- | ------- |
| all-answered             | each finding of the judgment is recorded once, or withdrawn once with a reason and a confirming session | sealed  |
| unanswered-finding       | a finding of the judgment is neither recorded nor withdrawn                                             | refused |
| answered-twice           | a finding of the judgment is both recorded and withdrawn, or withdrawn twice                            | refused |
| foreign-answer           | a finding or a withdrawal does not stand in the judgment                                                | refused |
| no-judges                | the terminal metadata is absent or names no judge                                                       | refused |
| confirmed-by-first-judge | the session of a second look or of a withdrawal is the first of `judges` or stands not in it            | refused |

### Test.Mapping: review-terminal-status

In a judged run the findings alone determine the terminal status.

| Case               | Evidence at `finish`                                                                                    | Result                       |
| ------------------ | ------------------------------------------------------------------------------------------------------- | ---------------------------- |
| one-blocks         | at least one finding with the outcome `blocks`                                                          | `rejected`                   |
| older-alone        | findings with the outcome `older` alone                                                                 | `approved`                   |
| no-finding         | no finding                                                                                              | `approved`                   |
| coverage-state     | a reviewed unit in any coverage state                                                                   | the status its findings give |
| envelope-commented | the envelope state `commented`                                                                          | the status its findings give |
| contrary-status    | a supplied terminal status, or an envelope state `approved` or `changes_requested`, that says otherwise | refused                      |

### Test.Mapping: earlier-terminal-status

In a run in the earlier form the labels, the coverage states, and the envelope determine the terminal status, and `finish` takes the terminal metadata or none.

| Case                  | Evidence at `finish`                                                                                                                              | Result                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| label-rejects         | an earlier finding labeled `BLOCKING` or `DEBT`                                                                                                   | `rejected`                                     |
| unit-rejects          | a reviewed unit whose coverage state is a finding                                                                                                 | `rejected`                                     |
| envelope-decides      | neither of the two, and the envelope state `approved` or `changes_requested`                                                                      | `approved` or `rejected`, as the envelope says |
| supplied-status       | neither of the two, and the envelope state `commented` or no terminal metadata                                                                    | the supplied terminal status                   |
| earlier-contradiction | a supplied terminal status or an envelope state that says otherwise than the evidence, or a supplied status that says otherwise than the envelope | refused                                        |
| judged-metadata       | terminal metadata that holds `judges` or `withdrawn`                                                                                              | refused                                        |

### Test.Mapping: review-projection

Each part of a review has its own structured fields in the projection, which holds no field its evidence does not carry.

| Case            | Evidence                         | Projection                                                                                                                              |
| --------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| form            | any review run, sealed or not    | `judged` or `earlier`                                                                                                                   |
| envelope        | the terminal metadata            | the fields of the envelope, and in a judged run `judges` and each withdrawal, apart from the findings                                   |
| finding         | a finding                        | its fields and its pieces, each piece in the fields of its form, in order, counted and grouped by its outcome, which is its disposition |
| reviewed-unit   | a reviewed unit                  | its own fields, apart from the findings and the judgment                                                                                |
| judgment        | the judgment                     | its Change reference and checksum, or the reason why there is none                                                                      |
| earlier-finding | an earlier finding               | its fields, with no part of an anchor it does not carry, counted and grouped as `blocking`, `debt`, `filed`, or `stale` by its label    |
| sealed-earlier  | a run sealed in the earlier form | the status it was sealed with                                                                                                           |

### Test.Property: provider neutrality

- provider-fields-optional: For every review payload of a local run or of a platform other than GitHub, validation requires no field that GitHub alone provides, and no command vocabulary of GitHub.

### Audit: verdict

- outcome-from-the-producer: ALWAYS: the producer of a review derives each outcome from git, and from a second look at each fault that git calls older, before it records the finding; a finding whose second look found a piece keeps its `secondLook`; SPX checks the form of the finding, derives the terminal status from the outcomes, and reads no git difference for either.
- ground-decides-nothing: NEVER: an outcome or a terminal status follows from the `ground` of a finding.
- accepted-fault-is-an-override: NEVER: SPX approves a run that holds a finding with the outcome `blocks`, or an earlier finding labeled `BLOCKING` or `DEBT`; accepting such a fault is a judgment of somebody entitled to it, recorded as an Override, and the run keeps the status `rejected`.
- one-party-drives-the-run: ALWAYS: the sessions that judge drive the run one after the other for the one party that started it, and the Verifier named at the start stays the actor of the run.

### Audit: provider projection

- provider-projection-apart: ALWAYS: a review payload specification keeps the identity of a platform optional, and keeps the projection to that platform apart from the product's own model of a review.
