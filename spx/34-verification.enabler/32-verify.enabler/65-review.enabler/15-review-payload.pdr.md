# Review Payload

Review verification runs store a platform-neutral review envelope, the units a Reviewer read, and the findings. GitHub formal reviews are an external shape SPX can ingest or project, while the product model stays provider-neutral. A finding shows a fault by pieces: the pieces that show it, and the pieces it is measured against. It carries one of two outcomes. `blocks` names a fault the changeset brings in, and one such finding rejects the run, however small the fault is. `older` names a fault the changeset does not bring in; it stops nothing, and its carrier says where the fault is kept: in the open Change that covers it, or on the list put to the Operator. The producer of the review derives the outcome from git before it records the finding, and SPX checks the form of the finding and derives the terminal status from the outcomes. What the Reviewer found stands in the run before any outcome: the judgment, which names the Change it was made against and holds each finding as the Reviewer handed it over.

## Rationale

Formal review systems separate the review submission from its comments. Preserving that shape lets SPX persist review evidence once and project it to GitHub, local output, or other delivery surfaces without making one provider's API the product model.

A Reviewer who weighs a fault picks a word for it, and like faults get different words. A finding therefore holds no label a Reviewer picks. It names lines, git says whether the changeset touched them, and the outcome follows. SPX reads no git difference for it: the producer holds the changeset, and SPX holds the record and refuses one that is out of form.

A run only grows, so a finding whose outcome can still change is not recorded as a finding. The judgment keeps it from the first moment, and a finding of the judgment that is dropped on the way to the seal leaves a trace or stops the seal. The judgment names the Change with a checksum of its text, because a review judges against that text, and a later reader can tell whether it still stands.

A run sealed in the earlier form, whose findings carry a disposition, stays readable, because a merge and a comparison of the reviews of one branch read sealed runs. A new finding in that form is refused, so that no run mixes the two.

## Product properties

1. A review finding records its original commit identity, its body, provider identity and URL when present, and SPX finding metadata: a `ground`, the pieces that show the fault in `fault`, the pieces it is measured against in `against`, an `outcome`, a `summary`, and, for an `older` finding alone, a `carrier`. `ground` is one of `broken-rule`, `wrong-result`, `untrue`, `contradiction`, `unproven`, `undeclared`, `dead-name`, and `other`. `fault` and `against` each hold at least one piece. `outcome` is `blocks` or `older`.
2. A piece has exactly one of seven forms, and holds no other field. Its `path` is relative to the repository and stays inside it, its `line` is a whole number from 1, and its `text` and `missing` hold more than blanks. `repository` has the form `owner/repo`, and `commit` is a full commit identity.

   | Form           | Fields                                         | Names                                                                  |
   | -------------- | ---------------------------------------------- | ---------------------------------------------------------------------- |
   | line           | `path`, `line`, `text`                         | a line as it stands at the scope's head                                |
   | removed line   | `path`, `line`, `text`, `side`: `removed`      | a line as it stood at the scope's base                                 |
   | place          | `path`                                         | the place of a file                                                    |
   | absent file    | `path`, `absent`: `true`                       | a file that stands neither at the base nor at the head                 |
   | missing thing  | `missing`, `path`                              | what is missing, and the place where it should stand; in `fault` alone |
   | line elsewhere | `repository`, `commit`, `path`, `line`, `text` | a line of a file in another repository at a commit                     |
   | record         | `record`: `true`, `text`                       | wording of the record of the Change under review                       |

3. A `carrier` holds exactly one of two fields: `change`, the open Change that covers the fault, in the canonical `owner/repo#number` form, or `list`, the list put to the Operator, as an `https://` URL.
4. An `older` finding holds a `secondLook`: the `session` that searched the changeset for the change behind the fault, and in `change` the pieces it found, empty where it found none. A finding whose second look found a piece has the outcome `blocks`, keeps its `secondLook`, and holds the pieces of `change` at the end of its `fault`, in the same order. A finding that `blocks` without a second look holds none.
5. A review records one judgment, as scope evidence of its own shape, before its first finding. It holds the findings as the Reviewer handed them over, without `outcome`, `secondLook`, and `carrier`, and the `change` the review judged against: either `reference`, in the canonical `owner/repo#number` form, with `bodySha256`, the SHA-256 of the text of its record, or `none` with the reason why there is none. A `reference` equals the Change identity the run was started with, and `none` stands only in a run started without one.
6. Each finding of a review answers to one finding of its judgment, with the same ground, `against`, summary, and body, and with the same `fault` before the pieces of a second look. A withdrawn finding answers to one in the same way, so no run holds a finding of another run. A finding of the judgment that is not recorded is withdrawn: `finish` takes it in `withdrawn`, with a reason and the `session` that confirmed the withdrawal. `finish` also takes `judges`, the sessions that judged, the one that made the judgment first and the one that seals last. The session of each second look and of each withdrawal stands in `judges` and is not the first, so no Reviewer takes back a finding of its own alone.
7. The findings alone determine the terminal status of a review: `rejected` when at least one finding has the outcome `blocks`, and `approved` otherwise. `finish` records the review envelope as terminal metadata, with provider identity when present, actor, state, body, submitted time, commit identity, and URL when present, and refuses a supplied terminal status, or an envelope state `approved` or `changes_requested`, that says otherwise. The envelope state `commented` says nothing about the status.
8. Reviewed units, findings, and the judgment remain separate evidence. A reviewed unit records provider identity when present, path, optional line or position range, side, commit identity, coverage state, and optional URL. Its coverage state determines no terminal status.
9. A finding in the earlier form carries a disposition `BLOCKING`, `DEBT`, `FILED`, or `STALE`, an `ISSUES.md` entry reference, base-ref evidence, or the anchor fields path, line, position, side, and diff hunk on the finding itself. SPX refuses it when it is recorded, and refuses to finish a run that holds one. It goes on reading a run sealed with such findings: the terminal status stays as sealed, the findings keep the groups `blocking`, `debt`, and `filed` of their dispositions, and a `STALE` one counts in the total alone.

## Verification

### Testing

- ALWAYS: review terminal metadata validation accepts platform-neutral review envelope payloads with or without provider identity and without requiring GitHub-specific command vocabulary ([conformance])
- ALWAYS: review finding validation accepts a finding of each ground, with pieces of each form on each side that admits it, and with each outcome, without requiring GitHub-specific command vocabulary ([conformance])
- ALWAYS: a review finding without a ground, a summary, a body, an original commit, or an outcome, with a value outside their vocabulary, with a side that holds no piece, or with a piece in none of the forms its side admits is rejected before any journal event appends, naming the failing field path ([compliance])
- ALWAYS: an `older` finding without a carrier, a carrier with neither field, with both, or with a value in another form, and a carrier on a finding that `blocks` are rejected before any journal event appends, naming the failing field path ([compliance])
- ALWAYS: an `older` finding without a second look or with one that found a piece, and a finding that `blocks` whose second look found none or whose pieces do not close its `fault` in the same order, are rejected before any journal event appends, naming the failing field path ([compliance])
- NEVER: a review finding is recorded before the judgment, a second judgment is recorded, or a judgment is recorded that holds an outcome, a second look, or a carrier, or that names neither a Change with the checksum of its text nor the reason why there is none, that names another Change than the run was started with, or that names none in a run started with one ([compliance])
- ALWAYS: `finish` refuses a review without a judgment, one in which a finding of the judgment is neither recorded nor withdrawn with a reason and a confirming session or is both, one that holds a finding or a withdrawal that does not stand in the judgment, one finished without terminal metadata or with metadata that names no judge, and a second look or a withdrawal whose session is the first judge or no judge ([mapping])
- NEVER: a finding in the earlier form is recorded, or a run that holds one is finished ([compliance])
- ALWAYS: review scope validation accepts platform-neutral reviewed-unit payloads carrying GitHub-shaped anchors without requiring GitHub-specific command vocabulary ([conformance])
- ALWAYS: review projection maps review envelopes and review findings into separate structured fields ([mapping])
- ALWAYS: a review run seals `rejected` when at least one finding has the outcome `blocks`, and `approved` otherwise, whatever its reviewed units and its envelope state `commented` say ([mapping])
- ALWAYS: clean reviewed units can be recorded through scope evidence without inventing a finding ([compliance])
- NEVER: the review payload schema makes GitHub provider fields mandatory for non-GitHub backends or local runs ([property])

### Audit

- ALWAYS: review payload specifications keep platform provider identity optional and distinguish provider projection from the SPX product model ([audit])
