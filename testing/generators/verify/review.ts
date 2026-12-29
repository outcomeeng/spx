/**
 * Generators of `review` payloads: pieces, findings with the finding of the judgment each answers
 * to, judgments, reviewed units, and terminal metadata, with the payloads each schema refuses and
 * the field path a refusal names.
 *
 * @module testing/generators/verify/review
 */

import * as fc from "fast-check";

import {
  type JudgedReviewFinding as ReviewFinding,
  type JudgedReviewFindingMetadata as ReviewFindingMetadata,
  type JudgedReviewTerminalMetadata as ReviewTerminalMetadata,
  REVIEW_FINDING_GROUND,
  REVIEW_FINDING_OUTCOME,
  REVIEW_PIECE_FORM,
  REVIEW_REMOVED_SIDE,
  type ReviewFindingCarrier,
  type ReviewFindingSide,
  type ReviewJudgedFinding,
  type ReviewJudgment,
  type ReviewPiece,
  type ReviewPieceForm,
  type ReviewWithdrawal,
} from "@/domains/verify/review-payload";
import { MERGE_PERIOD_BACKEND, type RunSetRunEvidence, type RunSetSelector } from "@/domains/verify/run-set";
import {
  REVIEW_ANCHOR_SIDE,
  REVIEW_FINDING_DISPOSITION as EARLIER_REVIEW_LABEL,
  REVIEW_SCOPE_COVERAGE_STATE,
  REVIEW_TERMINAL_STATE,
  type ReviewFindingDisposition as EarlierReviewLabel,
  type ReviewScopeUnit,
  type ReviewTerminalState,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import type { JsonValue } from "@/lib/agent-run-journal";
import { arbitrarySourceFilePath } from "@testing/generators/literal/literal";
import { STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import {
  arbitraryChangeIdentity,
  arbitraryMalformedRepositoryName,
  arbitraryNonCanonicalChangeIdentity,
  arbitraryRepositoryName,
} from "@testing/generators/verify/change-identity";
import { asJsonPayload, withNestedValue, withoutNestedField } from "@testing/generators/verify/nested-payload";

const HEX_CHARACTERS = "0123456789abcdef";
const SHA256_LENGTH = 64;
const COMMIT_LENGTH = 40;
const BLANK_CHARACTERS = [" ", "\t", "\n", "\r"] as const;
const BLANK_TEXT_MAX = 4;
const FAULT_PIECES_MAX = 3;
const AGAINST_PIECES_MAX = 2;
const SECOND_LOOK_PIECES_MAX = 2;
const FINDING_BATCH_MAX = 4;
const RUN_SET_RUN_INTERVAL_MS = 60_000;
const REVIEW_LAUNCH_MIN = new Date("2026-01-01T00:00:00.000Z");
const REVIEW_LAUNCH_MAX = new Date("2026-12-31T23:59:59.999Z");
const FINDING_METADATA_FIELD = "finding";

function text(): fc.Arbitrary<string> {
  return STATE_STORE_TEST_GENERATOR.scopeToken();
}

function blankText(): fc.Arbitrary<string> {
  return fc.array(fc.constantFrom(...BLANK_CHARACTERS), { maxLength: BLANK_TEXT_MAX }).map((blanks) => blanks.join(""));
}

function hexText(length: number): fc.Arbitrary<string> {
  return fc.array(fc.constantFrom(...HEX_CHARACTERS), { minLength: length, maxLength: length })
    .map((digits) => digits.join(""));
}

function lineNumber(): fc.Arbitrary<number> {
  return fc.integer({ min: 1, max: 100_000 });
}

function httpsUrl(): fc.Arbitrary<string> {
  return fc.tuple(hexText(8), text()).map(([host, path]) => `https://${host}.example/${path}`);
}

function moment(): fc.Arbitrary<Date> {
  return fc.date({ min: REVIEW_LAUNCH_MIN, max: REVIEW_LAUNCH_MAX, noInvalidDate: true });
}

/** A string outside a vocabulary. */
function outside(vocabulary: Readonly<Record<string, string>>): fc.Arbitrary<string> {
  return text().filter((value) => !Object.values(vocabulary).includes(value));
}

const PIECE_OF_FORM: Readonly<Record<ReviewPieceForm, () => fc.Arbitrary<ReviewPiece>>> = {
  [REVIEW_PIECE_FORM.LINE]: () => fc.record({ path: arbitrarySourceFilePath(), line: lineNumber(), text: text() }),
  [REVIEW_PIECE_FORM.REMOVED_LINE]: () =>
    fc.record({
      path: arbitrarySourceFilePath(),
      line: lineNumber(),
      text: text(),
      side: fc.constant(REVIEW_REMOVED_SIDE),
    }),
  [REVIEW_PIECE_FORM.PLACE]: () => fc.record({ path: arbitrarySourceFilePath() }),
  [REVIEW_PIECE_FORM.ABSENT_FILE]: () => fc.record({ path: arbitrarySourceFilePath(), absent: fc.constant(true) }),
  [REVIEW_PIECE_FORM.MISSING_THING]: () => fc.record({ missing: text(), path: arbitrarySourceFilePath() }),
  [REVIEW_PIECE_FORM.LINE_ELSEWHERE]: () =>
    fc.record({
      repository: arbitraryRepositoryName(),
      commit: hexText(COMMIT_LENGTH),
      path: arbitrarySourceFilePath(),
      line: lineNumber(),
      text: text(),
    }),
  [REVIEW_PIECE_FORM.RECORD]: () => fc.record({ record: fc.constant(true), text: text() }),
};

const PIECE_FORMS = Object.values(REVIEW_PIECE_FORM);

/** Whether the judgment of the run names a Change, which alone admits wording of its record as a piece. */
interface RunChange {
  readonly namesChange: boolean;
}

function faultForms({ namesChange }: RunChange): readonly ReviewPieceForm[] {
  return PIECE_FORMS.filter((form) => namesChange || form !== REVIEW_PIECE_FORM.RECORD);
}

function againstForms(change: RunChange): readonly ReviewPieceForm[] {
  return faultForms(change).filter((form) => form !== REVIEW_PIECE_FORM.MISSING_THING);
}

function pieces(forms: readonly ReviewPieceForm[], maxLength: number): fc.Arbitrary<readonly ReviewPiece[]> {
  return fc.array(fc.constantFrom(...forms).chain((form) => PIECE_OF_FORM[form]()), { minLength: 1, maxLength });
}

function judgedFinding(change: RunChange): fc.Arbitrary<ReviewJudgedFinding> {
  return fc.record({
    ground: fc.constantFrom(...Object.values(REVIEW_FINDING_GROUND)),
    fault: pieces(faultForms(change), FAULT_PIECES_MAX),
    against: pieces(againstForms(change), AGAINST_PIECES_MAX),
    summary: text(),
    body: text(),
  });
}

/** The ways a finding of the judgment comes to be recorded. */
export const REVIEW_FINDING_COURSE = {
  /** Git shows that the changeset brought the fault in. */
  BLOCKS: "blocks",
  /** A second session found the change behind a fault git called older. */
  BLOCKS_AFTER_LOOK: "blocks-after-look",
  /** No change in the changeset stands behind the fault. */
  OLDER: "older",
} as const;

export type ReviewFindingCourse = (typeof REVIEW_FINDING_COURSE)[keyof typeof REVIEW_FINDING_COURSE];

const REVIEW_FINDING_COURSES = Object.values(REVIEW_FINDING_COURSE);
const BLOCKING_COURSES = [REVIEW_FINDING_COURSE.BLOCKS, REVIEW_FINDING_COURSE.BLOCKS_AFTER_LOOK] as const;

/** A finding of the judgment beside the finding recorded for it. */
export interface ReviewFindingCase {
  readonly judged: ReviewJudgedFinding;
  readonly finding: ReviewFinding;
}

/** A review finding with the finding of the judgment it answers to and the idempotency key that appends it. */
export interface FindingWithKey extends ReviewFindingCase {
  readonly idempotencyKey: string;
}

function carrier(): fc.Arbitrary<ReviewFindingCarrier> {
  return fc.oneof(
    fc.record({ change: arbitraryChangeIdentity() }),
    fc.record({ list: httpsUrl() }),
  );
}

function providerFields(): fc.Arbitrary<{ readonly providerIdentity?: string; readonly url?: string }> {
  return fc.record({ providerIdentity: text(), url: httpsUrl() }, { requiredKeys: [] });
}

function findingCase(course: ReviewFindingCourse, change: RunChange): fc.Arbitrary<ReviewFindingCase> {
  return fc
    .record({
      judged: judgedFinding(change),
      found: pieces(faultForms(change), SECOND_LOOK_PIECES_MAX),
      session: text(),
      carrier: carrier(),
      originalCommit: hexText(COMMIT_LENGTH),
      provider: providerFields(),
    })
    .map(({ judged, found, session, carrier: kept, originalCommit, provider }) => {
      const { body, ...core } = judged;
      const metadata: Readonly<Record<ReviewFindingCourse, ReviewFindingMetadata>> = {
        [REVIEW_FINDING_COURSE.BLOCKS]: { ...core, outcome: REVIEW_FINDING_OUTCOME.BLOCKS },
        [REVIEW_FINDING_COURSE.BLOCKS_AFTER_LOOK]: {
          ...core,
          fault: [...core.fault, ...found],
          outcome: REVIEW_FINDING_OUTCOME.BLOCKS,
          secondLook: { session, change: found },
        },
        [REVIEW_FINDING_COURSE.OLDER]: {
          ...core,
          outcome: REVIEW_FINDING_OUTCOME.OLDER,
          carrier: kept,
          secondLook: { session, change: [] },
        },
      };
      return { judged, finding: { originalCommit, body, finding: metadata[course], ...provider } };
    });
}

const WITH_CHANGE: RunChange = { namesChange: true };
const WITHOUT_CHANGE: RunChange = { namesChange: false };

function anyFinding(change: RunChange = WITH_CHANGE): fc.Arbitrary<ReviewFinding> {
  return fc.constantFrom(...REVIEW_FINDING_COURSES).chain((course) => findingCase(course, change))
    .map(({ finding }) => finding);
}

/** Cases of the given courses, no two answering to equal findings, each with a key of its own. */
function keyedCases(
  courses: readonly ReviewFindingCourse[],
  lengths: { readonly minLength: number; readonly maxLength: number },
): fc.Arbitrary<readonly FindingWithKey[]> {
  return fc.uniqueArray(
    fc.constantFrom(...courses).chain((course) => findingCase(course, WITHOUT_CHANGE)),
    { ...lengths, selector: ({ judged }) => JSON.stringify(judged) },
  ).chain((cases) =>
    fc.uniqueArray(text(), { minLength: cases.length, maxLength: cases.length }).map((keys) =>
      cases.map((entry, index) => ({ ...entry, idempotencyKey: keys[index] }))
    )
  );
}

/** A judgment of the given findings, naming `change` with a checksum, or the reason why there is none. */
function judgment(judged: readonly ReviewJudgedFinding[], change?: string): fc.Arbitrary<ReviewJudgment> {
  return change === undefined
    ? text().map((none) => ({ findings: judged, change: { none } }))
    : hexText(SHA256_LENGTH).map((bodySha256) => ({ findings: judged, change: { reference: change, bodySha256 } }));
}

function anyJudgment(): fc.Arbitrary<ReviewJudgment> {
  return fc.option(arbitraryChangeIdentity(), { nil: undefined }).chain((change) =>
    fc.uniqueArray(judgedFinding({ namesChange: change !== undefined }), {
      maxLength: FINDING_BATCH_MAX,
      selector: (finding) => JSON.stringify(finding),
    }).chain((judged) => judgment(judged, change))
  );
}

function withdrawal(judged: ReviewJudgedFinding): fc.Arbitrary<ReviewWithdrawal> {
  return fc.record({ reason: text(), session: text() }).map((confirmed) => ({ finding: judged, ...confirmed }));
}

/**
 * Terminal metadata of a run that recorded `findings` and withdraws `withdrawn`: a first judge who
 * looked at no fault a second time and confirmed no withdrawal, then every session that did.
 */
function terminalMetadata(args: {
  readonly state: ReviewTerminalState;
  readonly findings?: readonly ReviewFinding[];
  readonly withdrawn?: readonly ReviewWithdrawal[];
}): fc.Arbitrary<ReviewTerminalMetadata> {
  const { state, findings = [], withdrawn = [] } = args;
  const later = [
    ...new Set([
      ...findings.flatMap(({ finding }) => finding.secondLook === undefined ? [] : [finding.secondLook.session]),
      ...withdrawn.map(({ session }) => session),
    ]),
  ];
  return fc
    .record({
      actor: text(),
      body: fc.oneof(text(), fc.constant("")),
      submittedAt: moment().map((date) => date.toISOString()),
      commit: hexText(COMMIT_LENGTH),
      provider: providerFields(),
      first: text().filter((session) => !later.includes(session)),
    })
    .map(({ first, provider, ...envelope }) => ({
      ...envelope,
      ...provider,
      state,
      judges: [first, ...later],
      withdrawn,
    }));
}

function anyTerminalMetadata(): fc.Arbitrary<ReviewTerminalMetadata> {
  return fc
    .tuple(
      fc.constantFrom(...Object.values(REVIEW_TERMINAL_STATE)),
      fc.array(judgedFinding(WITH_CHANGE).chain(withdrawal), { maxLength: SECOND_LOOK_PIECES_MAX }),
    )
    .chain(([state, withdrawn]) => terminalMetadata({ state, withdrawn }));
}

function scopeUnit(): fc.Arbitrary<ReviewScopeUnit> {
  return fc
    .record({
      unit: fc.record({
        path: arbitrarySourceFilePath(),
        side: fc.constantFrom(...Object.values(REVIEW_ANCHOR_SIDE)),
        commit: hexText(COMMIT_LENGTH),
        coverageState: fc.constantFrom(...Object.values(REVIEW_SCOPE_COVERAGE_STATE)),
      }),
      position: fc.record({ line: lineNumber(), position: lineNumber() }, { requiredKeys: [] }),
      provider: providerFields(),
    })
    .map(({ unit, position, provider }) => ({ ...unit, ...position, ...provider }));
}

/** A finding in the earlier form, carrying `label` as its disposition and the evidence the label asked for. */
function earlierFinding(label: EarlierReviewLabel): fc.Arbitrary<JsonValue> {
  const namesEntry = label === EARLIER_REVIEW_LABEL.FILED || label === EARLIER_REVIEW_LABEL.STALE;
  return fc
    .record({
      path: arbitrarySourceFilePath(),
      entryPath: arbitrarySourceFilePath(),
      heading: text(),
      line: lineNumber(),
      side: fc.constantFrom(...Object.values(REVIEW_ANCHOR_SIDE)),
      diffHunk: text(),
      originalCommit: hexText(COMMIT_LENGTH),
      body: text(),
      summary: text(),
      baseRefEvidence: text(),
    })
    .map(({ entryPath, heading, summary, baseRefEvidence, ...comment }) => ({
      ...comment,
      finding: {
        disposition: label,
        summary,
        ...(namesEntry ? { issuesEntry: { path: entryPath, heading } } : {}),
        ...(label === EARLIER_REVIEW_LABEL.FILED ? { baseRefEvidence } : {}),
      },
    }));
}

/** A payload a validator refuses, and the field path its reason names. */
export interface RejectedReviewPayload {
  readonly payload: JsonValue;
  readonly path: readonly string[];
}

export type RejectedReviewPayloads = Readonly<Record<string, fc.Arbitrary<RejectedReviewPayload>>>;

/** `payload` without the field at `path`. */
function lacking(payload: unknown, path: readonly string[]): RejectedReviewPayload {
  return { payload: withoutNestedField(asJsonPayload(payload), path), path };
}

/** `payload` with `value` at `path`; `named` is the path the reason names, `path` itself unless given. */
function holding(
  payload: unknown,
  path: readonly string[],
  value: unknown,
  named: readonly string[] = path,
): RejectedReviewPayload {
  return { payload: withNestedValue(asJsonPayload(payload), path, asJsonPayload(value)), path: named };
}

/** Values that name no line: zero, a negative number, a fraction, and values that are no number. */
function noLineNumber(): fc.Arbitrary<JsonValue> {
  return fc.oneof(
    fc.integer({ max: 0 }),
    lineNumber().map((line) => line + 0.5),
    lineNumber().map(String),
    fc.constantFrom(null, true),
  );
}

function outsideRepositoryPath(): fc.Arbitrary<string> {
  return fc.tuple(fc.constantFrom("/", "../", "../../"), arbitrarySourceFilePath()).map(([prefix, path]) =>
    `${prefix}${path}`
  );
}

function malformedDigest(length: number): fc.Arbitrary<string> {
  return fc.oneof(
    hexText(length - 1),
    hexText(length + 1),
    hexText(length - 1).map((digits) => `${digits}G`),
    text().filter((value) => !/^[0-9a-f]+$/.test(value)),
  );
}

function blockingFinding(change: RunChange = WITHOUT_CHANGE): fc.Arbitrary<ReviewFinding> {
  return findingCase(REVIEW_FINDING_COURSE.BLOCKS, change).map(({ finding }) => finding);
}

function olderFinding(): fc.Arbitrary<ReviewFinding> {
  return findingCase(REVIEW_FINDING_COURSE.OLDER, WITHOUT_CHANGE).map(({ finding }) => finding);
}

function blockingFindingAfterLook(): fc.Arbitrary<ReviewFinding> {
  return findingCase(REVIEW_FINDING_COURSE.BLOCKS_AFTER_LOOK, WITHOUT_CHANGE).map(({ finding }) => finding);
}

function inFinding(...path: readonly string[]): readonly string[] {
  return [FINDING_METADATA_FIELD, ...path];
}

const FINDING_SIDES = ["fault", "against"] as const;

/** Where a piece stands in a finding: a side, and one of the positions of that side. */
function piecePlace(finding: ReviewFinding): fc.Arbitrary<readonly string[]> {
  return fc.constantFrom(...FINDING_SIDES).chain((side) =>
    fc.nat({ max: finding.finding[side].length - 1 }).map((index) => inFinding(side, String(index)))
  );
}

/**
 * Findings in which one piece, at any position of either side, has one of `forms` and holds the
 * value `drawn` in `field`.
 */
function pieceHolding(
  forms: readonly ReviewPieceForm[],
  field: string,
  drawn: fc.Arbitrary<JsonValue>,
): fc.Arbitrary<RejectedReviewPayload> {
  return blockingFinding(WITH_CHANGE).chain((finding) =>
    fc.constantFrom(...forms).chain((form) => {
      const place = form === REVIEW_PIECE_FORM.MISSING_THING
        ? fc.nat({ max: finding.finding.fault.length - 1 }).map((index) => inFinding("fault", String(index)))
        : piecePlace(finding);
      return fc.record({ place, piece: PIECE_OF_FORM[form](), value: drawn }).map(({ place: at, piece, value }) =>
        holding(finding, at, { ...piece, [field]: value }, [...at, field])
      );
    })
  );
}

const FORMS_WITH_LINE = [
  REVIEW_PIECE_FORM.LINE,
  REVIEW_PIECE_FORM.REMOVED_LINE,
  REVIEW_PIECE_FORM.LINE_ELSEWHERE,
] as const;
const FORMS_WITH_PATH = PIECE_FORMS.filter((form) => form !== REVIEW_PIECE_FORM.RECORD);

/** Fields each form cannot do without and that do not set the form apart, so a piece without one stays in its form. */
const FIELDS_A_FORM_LACKS: readonly (readonly [ReviewPieceForm, string])[] = [
  [REVIEW_PIECE_FORM.LINE, "path"],
  [REVIEW_PIECE_FORM.LINE, "text"],
  [REVIEW_PIECE_FORM.REMOVED_LINE, "path"],
  [REVIEW_PIECE_FORM.REMOVED_LINE, "line"],
  [REVIEW_PIECE_FORM.REMOVED_LINE, "text"],
  [REVIEW_PIECE_FORM.ABSENT_FILE, "path"],
  [REVIEW_PIECE_FORM.MISSING_THING, "path"],
  [REVIEW_PIECE_FORM.LINE_ELSEWHERE, "repository"],
  [REVIEW_PIECE_FORM.LINE_ELSEWHERE, "commit"],
  [REVIEW_PIECE_FORM.LINE_ELSEWHERE, "path"],
  [REVIEW_PIECE_FORM.LINE_ELSEWHERE, "line"],
  [REVIEW_PIECE_FORM.LINE_ELSEWHERE, "text"],
  [REVIEW_PIECE_FORM.RECORD, "text"],
];

const REQUIRED_FINDING_FIELDS: readonly (readonly string[])[] = [
  ["originalCommit"],
  ["body"],
  inFinding("ground"),
  inFinding("outcome"),
  inFinding("summary"),
];

/** Findings refused for a field every finding holds. */
const REJECTED_FINDING_FIELDS: RejectedReviewPayloads = {
  "a required field is missing": fc.tuple(anyFinding(), fc.constantFrom(...REQUIRED_FINDING_FIELDS)).map((
    [finding, path],
  ) => lacking(finding, path)),
  "its ground stands outside the vocabulary": fc.tuple(anyFinding(), outside(REVIEW_FINDING_GROUND)).map((
    [finding, ground],
  ) => holding(finding, inFinding("ground"), ground)),
  "its outcome stands outside the vocabulary": fc.tuple(anyFinding(), outside(REVIEW_FINDING_OUTCOME)).map((
    [finding, outcome],
  ) => holding(finding, inFinding("outcome"), outcome)),
  "its summary holds blanks alone": fc.tuple(anyFinding(), blankText()).map(([finding, blanks]) =>
    holding(finding, inFinding("summary"), blanks)
  ),
  "its body holds blanks alone": fc.tuple(anyFinding(), blankText()).map(([finding, blanks]) =>
    holding(finding, ["body"], blanks)
  ),
  "a side holds no piece": fc.tuple(anyFinding(), fc.constantFrom(...FINDING_SIDES)).map(([finding, side]) =>
    holding(finding, inFinding(side), [])
  ),
  "a side is missing": fc.tuple(anyFinding(), fc.constantFrom(...FINDING_SIDES)).map(([finding, side]) =>
    lacking(finding, inFinding(side))
  ),
};

/** Findings refused for one piece, each naming the side and the position of the piece. */
const REJECTED_FINDING_PIECES: RejectedReviewPayloads = {
  "a piece takes none of the forms": blockingFinding().chain((finding) =>
    fc.tuple(piecePlace(finding), fc.oneof(fc.constantFrom({}, [], null), lineNumber(), text())).map((
      [place, piece],
    ) => holding(finding, place, piece))
  ),
  "a piece lacks a field of its form": blockingFinding().chain((finding) =>
    fc.constantFrom(...FIELDS_A_FORM_LACKS).chain(([form, field]) =>
      PIECE_OF_FORM[form]().map((piece) => {
        const at = inFinding("fault", "0");
        return holding(finding, at, withoutNestedField(asJsonPayload(piece), [field]), [...at, field]);
      })
    )
  ),
  "a piece holds a field no form names": text().chain((name) => pieceHolding(PIECE_FORMS, `beside-${name}`, text())),
  "a piece holds the fields of two forms": fc.constantFrom(...FORMS_WITH_LINE).chain((form) =>
    blockingFinding().chain((finding) =>
      fc.tuple(piecePlace(finding), PIECE_OF_FORM[form]()).map(([place, piece]) => {
        const [beside] = Object.keys(piece).filter((field) => field !== "path");
        return holding(finding, place, { ...piece, absent: true }, [...place, beside]);
      })
    )
  ),
  "a missing thing stands in against": blockingFinding().chain((finding) =>
    fc.tuple(
      fc.nat({ max: finding.finding.against.length - 1 }),
      PIECE_OF_FORM[REVIEW_PIECE_FORM.MISSING_THING](),
    ).map(([index, piece]) => holding(finding, inFinding("against", String(index)), piece))
  ),
  "the line is no whole number from 1": pieceHolding(FORMS_WITH_LINE, "line", noLineNumber()),
  "the text holds blanks alone": pieceHolding([...FORMS_WITH_LINE, REVIEW_PIECE_FORM.RECORD], "text", blankText()),
  "the missing thing holds blanks alone": pieceHolding([REVIEW_PIECE_FORM.MISSING_THING], "missing", blankText()),
  "the path leaves the repository": pieceHolding(FORMS_WITH_PATH, "path", outsideRepositoryPath()),
  "the repository has another form": pieceHolding(
    [REVIEW_PIECE_FORM.LINE_ELSEWHERE],
    "repository",
    arbitraryMalformedRepositoryName(),
  ),
  "the commit is no full identity": pieceHolding(
    [REVIEW_PIECE_FORM.LINE_ELSEWHERE],
    "commit",
    malformedDigest(COMMIT_LENGTH),
  ),
  "the side of a removed line has another value": pieceHolding(
    [REVIEW_PIECE_FORM.REMOVED_LINE],
    "side",
    text().filter((side) => side !== REVIEW_REMOVED_SIDE),
  ),
  "the mark of an absent file is not true": pieceHolding([REVIEW_PIECE_FORM.ABSENT_FILE], "absent", fc.constant(false)),
  "the mark of a record piece is not true": pieceHolding([REVIEW_PIECE_FORM.RECORD], "record", fc.constant(false)),
};

const CARRIER_PATH = inFinding("carrier");

/** Findings refused for their carrier. */
const REJECTED_FINDING_CARRIERS: RejectedReviewPayloads = {
  "an older finding has no carrier": olderFinding().map((finding) => lacking(finding, CARRIER_PATH)),
  "the carrier holds neither field": olderFinding().map((finding) => holding(finding, CARRIER_PATH, {})),
  "the carrier holds both fields": fc.tuple(olderFinding(), arbitraryChangeIdentity(), httpsUrl()).map((
    [finding, change, list],
  ) => holding(finding, CARRIER_PATH, { change, list })),
  "the Change of the carrier has another form": fc.tuple(olderFinding(), arbitraryNonCanonicalChangeIdentity()).map((
    [finding, change],
  ) => holding(finding, CARRIER_PATH, { change }, [...CARRIER_PATH, "change"])),
  "the list of the carrier is no https URL": fc.tuple(
    olderFinding(),
    fc.oneof(text(), httpsUrl().map((url) => url.replace("https:", "http:"))),
  ).map(([finding, list]) => holding(finding, CARRIER_PATH, { list }, [...CARRIER_PATH, "list"])),
  "a finding that blocks has a carrier": fc.tuple(
    fc.oneof(blockingFinding(), blockingFindingAfterLook()),
    carrier(),
  ).map(([finding, kept]) => holding(finding, CARRIER_PATH, kept)),
};

const LOOK_PATH = inFinding("secondLook");
const LOOK_CHANGE_PATH = [...LOOK_PATH, "change"];

/** Findings refused for their second look. */
const REJECTED_FINDING_LOOKS: RejectedReviewPayloads = {
  "an older finding has no second look": olderFinding().map((finding) => lacking(finding, LOOK_PATH)),
  "the second look of an older finding holds a piece": fc.tuple(
    olderFinding(),
    pieces(faultForms(WITHOUT_CHANGE), SECOND_LOOK_PIECES_MAX),
  ).map(([finding, found]) => holding(finding, LOOK_CHANGE_PATH, found)),
  "the second look of a finding that blocks holds no piece": blockingFindingAfterLook().map((finding) =>
    holding(finding, LOOK_CHANGE_PATH, [])
  ),
  "the second look of a finding that blocks holds other pieces than the last of its fault": fc.tuple(
    blockingFindingAfterLook(),
    pieces(faultForms(WITHOUT_CHANGE), SECOND_LOOK_PIECES_MAX),
  )
    .filter(([finding, found]) =>
      JSON.stringify(asJsonPayload(found)) !== JSON.stringify(finding.finding.fault.slice(-found.length))
    )
    .map(([finding, found]) => holding(finding, LOOK_CHANGE_PATH, found)),
  "the second look holds the last pieces of the fault in another order": fc.tuple(
    blockingFinding(),
    fc.uniqueArray(arbitrarySourceFilePath(), { minLength: 2, maxLength: 2 }),
    text(),
  ).map(([finding, paths, session]) => {
    const found = paths.map((path) => ({ path }));
    const looked = withNestedValue(
      asJsonPayload(finding),
      inFinding("fault"),
      asJsonPayload([...finding.finding.fault, ...found]),
    );
    return holding(looked, LOOK_PATH, { session, change: [...found].reverse() }, LOOK_CHANGE_PATH);
  }),
  "the second look names no session": fc.tuple(
    fc.oneof(olderFinding(), blockingFindingAfterLook()),
    blankText(),
  ).map(([finding, session]) => holding(finding, [...LOOK_PATH, "session"], session)),
};

/** The fields that mark the earlier form when they stand outside the pieces of a finding. */
const EARLIER_FORM_FIELDS = [
  "disposition",
  "issuesEntry",
  "baseRefEvidence",
  "path",
  "line",
  "position",
  "side",
  "diffHunk",
] as const;

/** Findings in the current form that also carry `field` outside their pieces. */
function findingWithEarlierField(field: string): fc.Arbitrary<RejectedReviewPayload> {
  return fc.tuple(anyFinding(WITHOUT_CHANGE), fc.constantFrom([field], inFinding(field)), text()).map((
    [finding, path, value],
  ) => holding(finding, path, value));
}

const JUDGED_ENTRY = ["findings", "0"] as const;

function nonEmptyJudgment(change?: string): fc.Arbitrary<ReviewJudgment> {
  return judgedFinding(WITHOUT_CHANGE).chain((judged) => judgment([judged], change));
}

/** Judgments refused for what they hold, whatever their run holds. */
const REJECTED_JUDGMENTS: RejectedReviewPayloads = {
  "a finding holds an outcome": fc.tuple(
    nonEmptyJudgment(),
    fc.constantFrom(...Object.values(REVIEW_FINDING_OUTCOME)),
  ).map(([payload, outcome]) => holding(payload, [...JUDGED_ENTRY, "outcome"], outcome)),
  "a finding holds a second look": fc.tuple(nonEmptyJudgment(), text()).map(([payload, session]) =>
    holding(payload, [...JUDGED_ENTRY, "secondLook"], { session, change: [] })
  ),
  "a finding holds a carrier": fc.tuple(nonEmptyJudgment(), carrier()).map(([payload, kept]) =>
    holding(payload, [...JUDGED_ENTRY, "carrier"], kept)
  ),
  "a finding holds a field its shape does not name": fc.tuple(nonEmptyJudgment(), text(), text()).map((
    [payload, name, value],
  ) => holding(payload, [...JUDGED_ENTRY, `beside-${name}`], value)),
  "a finding lacks a field of its shape": fc.tuple(
    nonEmptyJudgment(),
    fc.constantFrom("ground", "fault", "against", "summary", "body"),
  ).map(([payload, field]) => lacking(payload, [...JUDGED_ENTRY, field])),
  "two findings are equal": judgedFinding(WITHOUT_CHANGE).chain((judged) => judgment([judged, judged])).map((
    payload,
  ) => ({ payload: asJsonPayload(payload), path: ["findings", "1"] })),
  "a record piece stands beside no Change": fc.tuple(
    nonEmptyJudgment(),
    fc.constantFrom(...FINDING_SIDES),
    PIECE_OF_FORM[REVIEW_PIECE_FORM.RECORD](),
  ).map(([payload, side, piece]) => holding(payload, [...JUDGED_ENTRY, side, "0"], piece)),
  "the findings are missing": nonEmptyJudgment().map((payload) => lacking(payload, ["findings"])),
  "the change is missing": nonEmptyJudgment().map((payload) => lacking(payload, ["change"])),
  "the change holds neither a Change nor a reason": nonEmptyJudgment().map((payload) =>
    holding(payload, ["change"], {})
  ),
  "the change holds both a Change and a reason": fc.tuple(
    arbitraryChangeIdentity().chain((change) => nonEmptyJudgment(change)),
    text(),
  ).map(([payload, none]) => holding(payload, ["change", "none"], none, ["change"])),
  "the Change has no checksum": arbitraryChangeIdentity().chain((change) => nonEmptyJudgment(change)).map((payload) =>
    lacking(payload, ["change", "bodySha256"])
  ),
  "the checksum stands without a Change": arbitraryChangeIdentity().chain((change) => nonEmptyJudgment(change)).map((
    payload,
  ) => lacking(payload, ["change", "reference"])),
  "the Change has another form": arbitraryNonCanonicalChangeIdentity().chain((change) => nonEmptyJudgment(change)).map((
    payload,
  ) => ({ payload: asJsonPayload(payload), path: ["change", "reference"] })),
  "the checksum has another form": fc.tuple(
    arbitraryChangeIdentity().chain((change) => nonEmptyJudgment(change)),
    malformedDigest(SHA256_LENGTH),
  ).map(([payload, checksum]) => holding(payload, ["change", "bodySha256"], checksum)),
  "the reason holds blanks alone": fc.tuple(nonEmptyJudgment(), blankText()).map(([payload, blanks]) =>
    holding(payload, ["change", "none"], blanks)
  ),
};

/** Values a provider identity or a URL is refused with. */
function malformedOptionalText(): fc.Arbitrary<JsonValue> {
  return fc.oneof(fc.integer(), fc.constantFrom("", null, true));
}

const OPTIONAL_TEXT_FIELDS = ["providerIdentity", "url"] as const;

const REJECTED_SCOPE_UNITS: RejectedReviewPayloads = {
  "a required field is missing": fc.tuple(
    scopeUnit(),
    fc.constantFrom("path", "commit", "side", "coverageState"),
  ).map(([unit, field]) => lacking(unit, [field])),
  "its side stands outside the vocabulary": fc.tuple(scopeUnit(), outside(REVIEW_ANCHOR_SIDE)).map(([unit, side]) =>
    holding(unit, ["side"], side)
  ),
  "its coverage state stands outside the vocabulary": fc.tuple(scopeUnit(), outside(REVIEW_SCOPE_COVERAGE_STATE)).map((
    [unit, state],
  ) => holding(unit, ["coverageState"], state)),
  "its line or position is no whole number from 1": fc.tuple(
    scopeUnit(),
    fc.constantFrom("line", "position"),
    noLineNumber(),
  ).map(([unit, field, value]) => holding(unit, [field], value)),
  "its provider identity or URL is no text": fc.tuple(
    scopeUnit(),
    fc.constantFrom(...OPTIONAL_TEXT_FIELDS),
    malformedOptionalText(),
  ).map(([unit, field, value]) => holding(unit, [field], value)),
};

function metadataWithWithdrawal(): fc.Arbitrary<ReviewTerminalMetadata> {
  return judgedFinding(WITH_CHANGE).chain(withdrawal).chain((withdrawn) =>
    terminalMetadata({ state: REVIEW_TERMINAL_STATE.COMMENTED, withdrawn: [withdrawn] })
  );
}

const WITHDRAWN_ENTRY = ["withdrawn", "0"] as const;

/** The fields of the envelope a review cannot be finished without. */
export const REQUIRED_REVIEW_ENVELOPE_FIELDS = ["actor", "state", "body", "submittedAt", "commit"] as const;

const REJECTED_TERMINAL_METADATA: RejectedReviewPayloads = {
  ...Object.fromEntries(
    [...REQUIRED_REVIEW_ENVELOPE_FIELDS, "judges", "withdrawn"].map((
      field,
    ) => [`its ${field} is missing`, anyTerminalMetadata().map((metadata) => lacking(metadata, [field]))]),
  ),
  "its state stands outside the vocabulary": fc.tuple(anyTerminalMetadata(), outside(REVIEW_TERMINAL_STATE)).map((
    [metadata, state],
  ) => holding(metadata, ["state"], state)),
  "its provider identity or URL is no text": fc.tuple(
    anyTerminalMetadata(),
    fc.constantFrom(...OPTIONAL_TEXT_FIELDS),
    malformedOptionalText(),
  ).map(([metadata, field, value]) => holding(metadata, [field], value)),
  "it names no judge": anyTerminalMetadata().map((metadata) => holding(metadata, ["judges"], [])),
  "a judge holds blanks alone": fc.tuple(anyTerminalMetadata(), blankText()).map(([metadata, blanks]) =>
    holding(metadata, ["judges", "0"], blanks)
  ),
  "a withdrawal lacks its finding, its reason, or its session": fc.tuple(
    metadataWithWithdrawal(),
    fc.constantFrom("finding", "reason", "session"),
  ).map(([metadata, field]) => lacking(metadata, [...WITHDRAWN_ENTRY, field])),
  "the reason or the session of a withdrawal holds blanks alone": fc.tuple(
    metadataWithWithdrawal(),
    fc.constantFrom("reason", "session"),
    blankText(),
  ).map(([metadata, field, blanks]) => holding(metadata, [...WITHDRAWN_ENTRY, field], blanks)),
  "a withdrawal, or its finding, holds a field its shape does not name": fc.tuple(
    metadataWithWithdrawal(),
    fc.constantFrom([], ["finding"]),
    text(),
    text(),
  ).map(([metadata, at, name, value]) => holding(metadata, [...WITHDRAWN_ENTRY, ...at, `beside-${name}`], value)),
  "the finding of a withdrawal lacks a field of its shape": fc.tuple(
    metadataWithWithdrawal(),
    fc.constantFrom("ground", "fault", "against", "summary", "body"),
  ).map(([metadata, field]) => lacking(metadata, [...WITHDRAWN_ENTRY, "finding", field])),
};

/** One finding beside a copy that shares, or does not share, its identity. */
export interface ReviewFindingPair {
  readonly base: ReviewFinding;
  readonly other: ReviewFinding;
}

function pathOf(piece: ReviewPiece): string | undefined {
  return "path" in piece ? piece.path : undefined;
}

/** `finding` with `first` as the first piece of its fault. */
function withFirstPiece(finding: ReviewFinding, first: ReviewPiece): ReviewFinding {
  return { ...finding, finding: { ...finding.finding, fault: [first, ...finding.finding.fault.slice(1)] } };
}

/** A finding whose first piece has the form `form`. */
function findingOpeningWith(form: ReviewPieceForm): fc.Arbitrary<ReviewFinding> {
  return fc.tuple(anyFinding(), PIECE_OF_FORM[form]()).map(([finding, first]) => withFirstPiece(finding, first));
}

/** A finding that shares its summary and the form and path of its first piece with `identity`, and nothing else. */
function findingSharingIdentity(
  identity: ReviewFinding,
  form: ReviewPieceForm,
  change: RunChange = WITH_CHANGE,
): fc.Arbitrary<ReviewFinding> {
  const [first] = identity.finding.fault;
  const path = pathOf(first);
  return fc.tuple(anyFinding(change), PIECE_OF_FORM[form]()).map(([shell, piece]) => {
    const moved = withFirstPiece(shell, path === undefined ? piece : { ...piece, path });
    return { ...moved, finding: { ...moved.finding, summary: identity.finding.summary } };
  });
}

function sameIdentityPair(form: ReviewPieceForm): fc.Arbitrary<ReviewFindingPair> {
  return findingOpeningWith(form).chain((base) => findingSharingIdentity(base, form).map((other) => ({ base, other })));
}

function pathDivergentPair(form: ReviewPieceForm): fc.Arbitrary<ReviewFindingPair> {
  return fc.tuple(findingOpeningWith(form), arbitrarySourceFilePath())
    .filter(([base, path]) => pathOf(base.finding.fault[0]) !== path)
    .map(([base, path]) => ({ base, other: withFirstPiece(base, { ...base.finding.fault[0], path }) }));
}

function summaryDivergentPair(): fc.Arbitrary<ReviewFindingPair> {
  return fc.tuple(anyFinding(), text())
    .filter(([base, summary]) => base.finding.summary !== summary)
    .map(([base, summary]) => ({ base, other: { ...base, finding: { ...base.finding, summary } } }));
}

/** Two findings alike in all but the form of their first piece, sharing its path where both forms have one. */
function formDivergentPair(): fc.Arbitrary<ReviewFindingPair> {
  return fc.subarray([...PIECE_FORMS], { minLength: 2, maxLength: 2 }).chain(([form, otherForm]) =>
    fc.tuple(findingOpeningWith(form), PIECE_OF_FORM[otherForm]()).map(([base, piece]) => {
      const path = pathOf(base.finding.fault[0]);
      const first = path === undefined || pathOf(piece) === undefined ? piece : { ...piece, path };
      return { base, other: withFirstPiece(base, first) };
    })
  );
}

/** One reviewed unit beside a copy that shares, or does not share, its scope key. */
export interface ReviewScopeUnitPair {
  readonly base: ReviewScopeUnit;
  readonly other: ReviewScopeUnit;
}

function unitSharingKeyPair(): fc.Arbitrary<ReviewScopeUnitPair> {
  return fc.tuple(scopeUnit(), scopeUnit()).map(([base, shell]) => ({
    base,
    other: { ...shell, side: base.side, path: base.path },
  }));
}

function unitSideDivergentPair(): fc.Arbitrary<ReviewScopeUnitPair> {
  return scopeUnit().map((base) => ({
    base,
    other: {
      ...base,
      side: base.side === REVIEW_ANCHOR_SIDE.LEFT ? REVIEW_ANCHOR_SIDE.RIGHT : REVIEW_ANCHOR_SIDE.LEFT,
    },
  }));
}

function unitPathDivergentPair(): fc.Arbitrary<ReviewScopeUnitPair> {
  return fc.tuple(scopeUnit(), arbitrarySourceFilePath())
    .filter(([base, path]) => base.path !== path)
    .map(([base, path]) => ({ base, other: { ...base, path } }));
}

/** A review run set with prior and current runs plus the construction-derived expected groups. */
export interface ReviewRunSetScenario {
  readonly runs: readonly RunSetRunEvidence<JsonValue, JsonValue>[];
  readonly selector: RunSetSelector;
  readonly expectedActive: readonly JsonValue[];
  readonly expectedResolved: readonly JsonValue[];
  readonly expectedReopened: readonly JsonValue[];
  readonly expectedCoverageGaps: readonly JsonValue[];
}

/**
 * One coherent review run set: two prior runs and a current run whose findings cover every
 * placement class — fresh, carried from the latest prior run, resolved before the current run,
 * and reopened after skipping the latest prior run — plus a reviewed unit prior runs cover that
 * the current run does not. Every run holds a judgment of its own. Expected groups derive from
 * that construction, independent of the projection under test.
 */
function runSetScenario(): fc.Arbitrary<ReviewRunSetScenario> {
  const opened = fc.constantFrom(...PIECE_FORMS).chain((form) =>
    findingOpeningWith(form).map((finding) => ({ form, finding }))
  );
  return fc
    .record({
      active: anyFinding(),
      resolved: anyFinding(),
      carried: opened,
      reopened: opened,
      units: fc.tuple(scopeUnit(), scopeUnit()),
      judgments: fc.tuple(anyJudgment(), anyJudgment(), anyJudgment()),
      tokens: fc.uniqueArray(text(), { minLength: 6, maxLength: 6 }),
      branch: text(),
      runSetScopeKey: text(),
      scopeType: fc.constantFrom(...Object.values(VERIFY_SCOPE_TYPE)),
      launchedAt: moment(),
    })
    .map(({ active, resolved, carried, reopened, ...rest }) => {
      const named = (finding: ReviewFinding, index: number): ReviewFinding => ({
        ...finding,
        finding: { ...finding.finding, summary: `${finding.finding.summary}-f${index.toString()}` },
      });
      return {
        ...rest,
        active: named(active, 0),
        resolved: named(resolved, 1),
        carried: { ...carried, finding: named(carried.finding, 2) },
        reopened: { ...reopened, finding: named(reopened.finding, 3) },
      };
    })
    .chain((drawn) =>
      fc.tuple(
        findingSharingIdentity(drawn.carried.finding, drawn.carried.form),
        findingSharingIdentity(drawn.reopened.finding, drawn.reopened.form),
      ).map(([carriedAgain, reopenedAgain]) => {
        const [shared, dropped] = drawn.units;
        const unitShared = { ...shared, path: `${shared.path}-shared` };
        const unitGap = { ...dropped, path: `${dropped.path}-gap` };
        const selector: RunSetSelector = {
          mergePeriod: { backend: MERGE_PERIOD_BACKEND.LOCAL, branch: drawn.branch },
          verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
          scopeType: drawn.scopeType,
          runSetScopeKey: drawn.runSetScopeKey,
        };
        const run = (
          index: number,
          units: readonly ReviewScopeUnit[],
          findings: readonly ReviewFinding[],
        ): RunSetRunEvidence<JsonValue, JsonValue> => ({
          ...selector,
          runToken: drawn.tokens[index],
          scopeIdentity: drawn.tokens[index + drawn.judgments.length],
          recordedAt: new Date(drawn.launchedAt.getTime() + index * RUN_SET_RUN_INTERVAL_MS).toISOString(),
          scopeUnits: [...units, drawn.judgments[index]].map(asJsonPayload),
          findings: findings.map(asJsonPayload),
        });
        return {
          runs: [
            run(0, [unitShared, unitGap], [drawn.resolved, drawn.reopened.finding]),
            run(1, [unitShared, unitGap], [drawn.carried.finding, drawn.resolved]),
            run(2, [unitShared], [drawn.active, carriedAgain, reopenedAgain]),
          ],
          selector,
          expectedActive: [drawn.active, carriedAgain].map(asJsonPayload),
          expectedResolved: [drawn.resolved].map(asJsonPayload),
          expectedReopened: [reopenedAgain].map(asJsonPayload),
          expectedCoverageGaps: [asJsonPayload(unitGap)],
        };
      })
    );
}

export const REVIEW_TEST_GENERATOR = {
  /** Non-blank text, as a summary, a body, a session, or a reason holds it. */
  text,
  pieceOfForm: (form: ReviewPieceForm): fc.Arbitrary<ReviewPiece> => PIECE_OF_FORM[form](),
  /** A finding of any course, with pieces of every form. */
  finding: (): fc.Arbitrary<ReviewFinding> => anyFinding(),
  findingOfCourse: (course: ReviewFindingCourse): fc.Arbitrary<ReviewFinding> =>
    findingCase(course, WITH_CHANGE).map(({ finding }) => finding),
  /** A finding whose sides hold, beside their drawn pieces, one of every form they admit. */
  findingOfEveryForm: (course: ReviewFindingCourse): fc.Arbitrary<ReviewFinding> =>
    fc.tuple(
      findingCase(course, WITH_CHANGE),
      fc.tuple(...faultForms(WITH_CHANGE).map((form) => PIECE_OF_FORM[form]())),
      fc.tuple(...againstForms(WITH_CHANGE).map((form) => PIECE_OF_FORM[form]())),
    ).map(([{ finding }, fault, against]) => ({
      ...finding,
      finding: { ...finding.finding, fault: [...fault, ...finding.finding.fault], against },
    })),
  findingOfGround: (ground: ReviewFindingMetadata["ground"]): fc.Arbitrary<ReviewFinding> =>
    anyFinding().map((finding) => ({ ...finding, finding: { ...finding.finding, ground } })),
  /** One case for a run started without a Change identity. */
  findingCase: (course?: ReviewFindingCourse): fc.Arbitrary<ReviewFindingCase> =>
    fc.constantFrom(...(course === undefined ? REVIEW_FINDING_COURSES : [course])).chain((drawn) =>
      findingCase(drawn, WITHOUT_CHANGE)
    ),
  /** A finding of a review without a Change whose `side` nevertheless closes with wording of a record. */
  findingCaseWithRecordIn: (side: ReviewFindingSide): fc.Arbitrary<ReviewFindingCase> =>
    fc.tuple(
      findingCase(REVIEW_FINDING_COURSE.BLOCKS, WITHOUT_CHANGE),
      PIECE_OF_FORM[REVIEW_PIECE_FORM.RECORD](),
    ).map(([{ judged, finding }, piece]) => {
      const held = { [side]: [...judged[side], piece] };
      return {
        judged: { ...judged, ...held },
        finding: { ...finding, finding: { ...finding.finding, ...held } },
      };
    }),
  /** A finding that blocks, with a piece of every form on each side that admits it, for a review of a Change. */
  findingCaseOfEveryForm: (): fc.Arbitrary<ReviewFindingCase> =>
    REVIEW_TEST_GENERATOR.findingOfEveryForm(REVIEW_FINDING_COURSE.BLOCKS).map((finding) => {
      const { ground, fault, against, summary } = finding.finding;
      return { judged: { ground, fault, against, summary, body: finding.body }, finding };
    }),
  /** One finding of `course`, for a run started without a Change identity. */
  findingBatchOfCourse: (course: ReviewFindingCourse): fc.Arbitrary<readonly FindingWithKey[]> =>
    keyedCases([course], { minLength: 1, maxLength: 1 }),
  /** One case of each course, for a run started without a Change identity. */
  findingBatchOfEachCourse: (): fc.Arbitrary<readonly FindingWithKey[]> =>
    fc.tuple(...REVIEW_FINDING_COURSES.map((course) => keyedCases([course], { minLength: 1, maxLength: 1 })))
      .map((batches) => batches.flat())
      .filter((batch) => new Set(batch.map(({ idempotencyKey }) => idempotencyKey)).size === batch.length),
  /** Findings that block, by either course, for a run started without a Change identity. */
  blockingFindingBatch: (): fc.Arbitrary<readonly FindingWithKey[]> =>
    keyedCases(BLOCKING_COURSES, { minLength: 1, maxLength: FINDING_BATCH_MAX }),
  /** Older findings alone, for a run started without a Change identity. */
  olderFindingBatch: (): fc.Arbitrary<readonly FindingWithKey[]> =>
    keyedCases([REVIEW_FINDING_COURSE.OLDER], { minLength: 1, maxLength: FINDING_BATCH_MAX }),
  /** At least one finding of each outcome, in any order, for a run started without a Change identity. */
  mixedFindingBatch: (): fc.Arbitrary<readonly FindingWithKey[]> =>
    keyedCases(REVIEW_FINDING_COURSES, { minLength: 2, maxLength: FINDING_BATCH_MAX + FINDING_BATCH_MAX }).filter((
      batch,
    ) => new Set(batch.map(({ finding }) => finding.finding.outcome)).size > 1),
  judgment,
  anyJudgment,
  withdrawal,
  terminalMetadata,
  anyTerminalMetadata,
  scopeUnit,
  scopeUnitOfState: (coverageState: ReviewScopeUnit["coverageState"]): fc.Arbitrary<ReviewScopeUnit> =>
    scopeUnit().map((unit) => ({ ...unit, coverageState })),
  /** One finding in the earlier form for each of `labels`, in their order. */
  earlierFindings: (labels: readonly EarlierReviewLabel[]): fc.Arbitrary<readonly JsonValue[]> =>
    fc.tuple(...labels.map(earlierFinding)),
  /** A JSON value that is no object. */
  nonObjectPayload: (): fc.Arbitrary<JsonValue> => fc.oneof(fc.constant(null), fc.integer(), text(), fc.array(text())),
  rejectedFindingFields: REJECTED_FINDING_FIELDS,
  rejectedFindingPieces: REJECTED_FINDING_PIECES,
  rejectedFindingCarriers: REJECTED_FINDING_CARRIERS,
  rejectedFindingLooks: REJECTED_FINDING_LOOKS,
  rejectedEarlierFields: Object.fromEntries(
    EARLIER_FORM_FIELDS.map((field) => [field, findingWithEarlierField(field)]),
  ),
  rejectedJudgments: REJECTED_JUDGMENTS,
  rejectedScopeUnits: REJECTED_SCOPE_UNITS,
  rejectedTerminalMetadata: REJECTED_TERMINAL_METADATA,
  /** Any finding payload the schema refuses. */
  rejectedFinding: (): fc.Arbitrary<JsonValue> =>
    fc.oneof(
      ...[REJECTED_FINDING_FIELDS, REJECTED_FINDING_PIECES, REJECTED_FINDING_CARRIERS, REJECTED_FINDING_LOOKS]
        .flatMap((cases) => Object.values(cases)),
    ).map(({ payload }) => payload),
  /** Any reviewed-unit payload the schema refuses. */
  rejectedScopeUnit: (): fc.Arbitrary<JsonValue> =>
    fc.oneof(...Object.values(REJECTED_SCOPE_UNITS)).map(({ payload }) => payload),
  /** Any judgment payload the schema refuses. */
  rejectedJudgment: (): fc.Arbitrary<JsonValue> =>
    fc.oneof(...Object.values(REJECTED_JUDGMENTS)).map(({ payload }) => payload),
  sameIdentityPair,
  pathDivergentPair,
  summaryDivergentPair,
  formDivergentPair,
  unitSharingKeyPair,
  unitSideDivergentPair,
  unitPathDivergentPair,
  runSetScenario,
} as const;
