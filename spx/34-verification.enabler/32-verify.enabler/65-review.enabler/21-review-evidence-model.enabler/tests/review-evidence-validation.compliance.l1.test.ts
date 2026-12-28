import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE, verifyAppendFindingCommand, verifyAppendScopeCommand } from "@/commands/verify/cli";
import { EVIDENCE_REQUIREMENT, evidenceFieldPath } from "@/domains/verify/evidence-rejection";
import { REVIEW_PAYLOAD_FIELD, type ReviewFinding } from "@/domains/verify/review-payload";
import {
  buildRunContextEvent,
  evidenceValidatorFor,
  VERIFY_DRIVE_MODE,
  VERIFY_EVIDENCE_KIND,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { CLOUDEVENTS_SPECVERSION, JOURNAL_SEQ_BASE, type JournalEvent, type JsonValue } from "@/lib/agent-run-journal";
import { asJsonPayload } from "@testing/generators/verify/nested-payload";
import { REVIEW_TEST_GENERATOR, type ReviewFindingCase } from "@testing/generators/verify/review";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";
import {
  appendFindingBatch,
  appendJudgment,
  readVerifyRunEvents,
  reviewAppendScenario,
  verifyAppendOptions,
} from "@testing/harnesses/verify/harness";

type AppendCommand = typeof verifyAppendScopeCommand | typeof verifyAppendFindingCommand;

/** Expect every drawn payload to be refused on one started run, for a reason holding what it expects, with nothing appended. */
async function expectRefusedBeforeAppend(
  command: AppendCommand,
  refusals: fc.Arbitrary<{ readonly payload: JsonValue; readonly reason: string }>,
  options: { readonly judged: boolean },
): Promise<void> {
  const { scenario, fs, deps, runToken } = await reviewAppendScenario();
  if (options.judged) await appendJudgment(scenario, deps, runToken, []);
  const eventsBefore = await readVerifyRunEvents(scenario, runToken, fs);
  await assertProperty(
    refusals,
    async ({ payload, reason }) => {
      const appended = await command(
        verifyAppendOptions(scenario, {
          run: runToken,
          payload: JSON.stringify(payload),
          idempotencyKey: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey()),
        }),
        deps,
      );
      expect(appended.exitCode, appended.output).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(appended.output).toContain(reason);
    },
    { level: PROPERTY_LEVEL.L1 },
  );
  expect(await readVerifyRunEvents(scenario, runToken, fs)).toEqual(eventsBefore);
}

function namingPath(
  { payload, path }: { readonly payload: JsonValue; readonly path: readonly string[] },
): { readonly payload: JsonValue; readonly reason: string } {
  return { payload, reason: JSON.stringify(evidenceFieldPath(...path)) };
}

describe("review scope payload refusals", () => {
  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedScopeUnits))(
    "names the field path when %s",
    async (_condition, refusals) => {
      await expectRefusedBeforeAppend(verifyAppendScopeCommand, refusals.map(namingPath), { judged: false });
    },
  );

  it.each([
    ["scope", verifyAppendScopeCommand],
    ["finding", verifyAppendFindingCommand],
  ])("names the unmet requirement when a %s payload is no object", async (_kind, command) => {
    await expectRefusedBeforeAppend(
      command,
      REVIEW_TEST_GENERATOR.nonObjectPayload().map((payload) => ({
        payload,
        reason: EVIDENCE_REQUIREMENT.PAYLOAD_IS_OBJECT,
      })),
      { judged: true },
    );
  });
});

describe("review finding refusals", () => {
  it.each(
    Object.entries({
      ...REVIEW_TEST_GENERATOR.rejectedFindingFields,
      ...REVIEW_TEST_GENERATOR.rejectedFindingPieces,
      ...REVIEW_TEST_GENERATOR.rejectedFindingCarriers,
      ...REVIEW_TEST_GENERATOR.rejectedFindingLooks,
    }),
  )("names the field path when %s", async (_condition, refusals) => {
    await expectRefusedBeforeAppend(verifyAppendFindingCommand, refusals.map(namingPath), { judged: true });
  });

  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedEarlierFields))(
    "names %s when a finding carries it outside its pieces",
    async (_field, refusals) => {
      await expectRefusedBeforeAppend(verifyAppendFindingCommand, refusals.map(namingPath), { judged: true });
    },
  );

  it.each([REVIEW_PAYLOAD_FIELD.FAULT, REVIEW_PAYLOAD_FIELD.AGAINST])(
    "names the record piece in %s when the judgment names no Change",
    async (side) => {
      const refusals = REVIEW_TEST_GENERATOR.findingCaseWithRecordIn(side).map(({ finding }) => ({
        payload: asJsonPayload(finding),
        reason: JSON.stringify(
          evidenceFieldPath(REVIEW_PAYLOAD_FIELD.FINDING, side, String(finding.finding[side].length - 1)),
        ),
      }));
      await expectRefusedBeforeAppend(verifyAppendFindingCommand, refusals, { judged: true });
    },
  );
});

/** The judged case with its recorded finding changed in one of the five things the judgment is matched by. */
const departures: Readonly<Record<string, (finding: ReviewFinding, other: ReviewFindingCase) => ReviewFinding>> = {
  ground: (finding, other) => ({ ...finding, finding: { ...finding.finding, ground: other.finding.finding.ground } }),
  fault: (finding, other) => ({
    ...finding,
    finding: { ...finding.finding, fault: [...other.judged.fault, ...finding.finding.fault] },
  }),
  against: (finding, other) => ({
    ...finding,
    finding: { ...finding.finding, against: [...finding.finding.against, ...other.judged.against] },
  }),
  summary: (finding, other) => ({
    ...finding,
    finding: { ...finding.finding, summary: `${finding.finding.summary}-${other.judged.summary}` },
  }),
  body: (finding, other) => ({ ...finding, body: `${finding.body}-${other.judged.body}` }),
};

describe("review finding and its judgment", () => {
  it("refuses a finding recorded before the judgment", async () => {
    await expectRefusedBeforeAppend(
      verifyAppendFindingCommand,
      REVIEW_TEST_GENERATOR.findingCase().map(({ finding }) => ({
        payload: asJsonPayload(finding),
        reason: EVIDENCE_REQUIREMENT.REVIEW_FINDING_AFTER_JUDGMENT,
      })),
      { judged: false },
    );
  });

  it.each(Object.keys(departures))("refuses a finding whose %s differs from the judged one", async (field) => {
    await assertProperty(
      fc.tuple(REVIEW_TEST_GENERATOR.findingCase(), REVIEW_TEST_GENERATOR.findingCase()).filter(([one, other]) =>
        one.judged.ground !== other.judged.ground
      ),
      async ([{ judged, finding }, other]) => {
        const { scenario, fs, deps, runToken } = await reviewAppendScenario();
        await appendJudgment(scenario, deps, runToken, [judged]);
        const eventsBefore = await readVerifyRunEvents(scenario, runToken, fs);
        const add = (payload: ReviewFinding) =>
          verifyAppendFindingCommand(
            verifyAppendOptions(scenario, {
              run: runToken,
              payload: JSON.stringify(payload),
              idempotencyKey: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey()),
            }),
            deps,
          );

        const refused = await add(departures[field](finding, other));

        expect(refused.exitCode, refused.output).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
        expect(refused.output).toContain(EVIDENCE_REQUIREMENT.REVIEW_FINDING_IN_JUDGMENT);
        expect(await readVerifyRunEvents(scenario, runToken, fs)).toEqual(eventsBefore);
        const accepted = await add(finding);
        expect(accepted.exitCode, accepted.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("refuses a second finding that answers to a judged finding already recorded", async () => {
    const { scenario, fs, deps, runToken } = await reviewAppendScenario();
    const [recorded] = await appendFindingBatch(scenario, deps, runToken);
    const eventsBefore = await readVerifyRunEvents(scenario, runToken, fs);

    const repeated = await verifyAppendFindingCommand(
      verifyAppendOptions(scenario, {
        run: runToken,
        payload: JSON.stringify(recorded.finding),
        idempotencyKey: `${recorded.idempotencyKey}-again`,
      }),
      deps,
    );

    expect(repeated.exitCode, repeated.output).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(repeated.output).toContain(EVIDENCE_REQUIREMENT.REVIEW_FINDING_ANSWERS_ONCE);
    expect(await readVerifyRunEvents(scenario, runToken, fs)).toEqual(eventsBefore);
  });
});

/** The history of a review run started with `change`, or without one, that recorded nothing yet. */
function startedRunEvents(change?: string): readonly JournalEvent[] {
  const runToken = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.runToken());
  const opening = buildRunContextEvent({
    runToken,
    driveMode: VERIFY_DRIVE_MODE.CALLER,
    at: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.launchedAt()),
    ...(change === undefined ? {} : { change }),
  });
  return [{
    ...opening,
    specversion: CLOUDEVENTS_SPECVERSION,
    streamid: runToken,
    runid: runToken,
    seq: JOURNAL_SEQ_BASE,
  }];
}

function validateScopeOf(change: string | undefined, payload: unknown) {
  return evidenceValidatorFor(VERIFY_VERIFICATION_TYPE.REVIEW, VERIFY_EVIDENCE_KIND.SCOPE)?.({
    payload: asJsonPayload(payload),
    events: startedRunEvents(change),
    selector: {
      scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
      scopeIdentity: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.runLocatorScenario()).scopeIdentity,
    },
  });
}

describe("review judgment refusals", () => {
  it.each(Object.entries(REVIEW_TEST_GENERATOR.rejectedJudgments))(
    "names the field path when %s",
    async (_condition, refusals) => {
      await expectRefusedBeforeAppend(verifyAppendScopeCommand, refusals.map(namingPath), { judged: false });
    },
  );

  it("refuses a second judgment", async () => {
    await expectRefusedBeforeAppend(
      verifyAppendScopeCommand,
      REVIEW_TEST_GENERATOR.findingCase().chain(({ judged }) => REVIEW_TEST_GENERATOR.judgment([judged])).map((
        judgment,
      ) => ({ payload: asJsonPayload(judgment), reason: EVIDENCE_REQUIREMENT.REVIEW_ONE_JUDGMENT })),
      { judged: true },
    );
  });

  it("refuses a judgment that names a Change in a run started without one", async () => {
    await expectRefusedBeforeAppend(
      verifyAppendScopeCommand,
      VERIFY_TEST_GENERATOR.changeIdentity().chain((change) => REVIEW_TEST_GENERATOR.judgment([], change)).map((
        judgment,
      ) =>
        namingPath({
          payload: asJsonPayload(judgment),
          path: [REVIEW_PAYLOAD_FIELD.CHANGE, REVIEW_PAYLOAD_FIELD.REFERENCE],
        })
      ),
      { judged: false },
    );
  });

  it("refuses a judgment that names another Change than its run was started with, or none, and accepts that Change", () => {
    assertProperty(
      fc.tuple(VERIFY_TEST_GENERATOR.changeIdentity(), VERIFY_TEST_GENERATOR.changeIdentity())
        .filter(([change, other]) => change !== other)
        .chain(([change, other]) =>
          fc.record({
            change: fc.constant(change),
            naming: REVIEW_TEST_GENERATOR.judgment([], change),
            namingOther: REVIEW_TEST_GENERATOR.judgment([], other),
            namingNone: REVIEW_TEST_GENERATOR.judgment([]),
          })
        ),
      ({ change, naming, namingOther, namingNone }) => {
        expect(validateScopeOf(change, naming)).toEqual({ ok: true, value: naming });
        const other = validateScopeOf(change, namingOther);
        expect(other?.ok === false ? other.reason : "").toContain(JSON.stringify("change.reference"));
        const none = validateScopeOf(change, namingNone);
        expect(none?.ok === false ? none.reason : "").toContain(JSON.stringify("change.none"));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});
