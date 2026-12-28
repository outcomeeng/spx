import { describe, expect, it } from "vitest";

import {
  VERIFY_CLI_ERROR,
  VERIFY_CLI_EXIT_CODE,
  verifyAppendScopeCommand,
  type VerifyCliDeps,
  verifyFinishCommand,
} from "@/commands/verify/cli";
import type { CliCommandResult } from "@/config/types";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  EARLIER_REVIEW_LABEL,
  REVIEW_FINDING_OUTCOME,
  REVIEW_PAYLOAD_FIELD,
  REVIEW_SCOPE_COVERAGE_STATE,
  REVIEW_TERMINAL_STATE,
  type ReviewTerminalMetadata,
  type ReviewTerminalState,
  type ReviewWithdrawal,
} from "@/domains/verify/review-payload";
import { findTerminalEvent, TERMINAL_REQUIREMENT, VERIFY_APPEND_EVENT_TYPE } from "@/domains/verify/verify";
import type { JournalEvent } from "@/lib/agent-run-journal";
import { asJsonPayload } from "@testing/generators/verify/nested-payload";
import { type FindingWithKey, REVIEW_FINDING_COURSE, REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import {
  appendFindingBatch,
  appendJudgment,
  finishRun,
  finishWithEnvelope,
  parseFinishReport,
  readRunReports,
  readVerifyRunEvents,
  recordRawFindings,
  reviewAppendScenario,
  reviewMetadataFor,
  sealRawRun,
  verifyAppendOptions,
  verifyFinishOptions,
  type VerifyRunContextScenario,
} from "@testing/harnesses/verify/harness";

const { APPROVED, REJECTED } = JOURNAL_RUN_STATE_STATUS;

interface ReviewRun {
  readonly scenario: VerifyRunContextScenario;
  readonly deps: VerifyCliDeps;
  readonly runToken: string;
}

function findingsOf(batch: readonly FindingWithKey[]) {
  return batch.map(({ finding }) => finding);
}

describe("review envelope projection", () => {
  it.each(["with", "without"])(
    "maps the envelope %s provider identity and URL into finish, status, and render",
    async (presence) => {
      const { scenario, deps, runToken } = await reviewAppendScenario();
      await appendJudgment(scenario, deps, runToken, []);
      const { providerIdentity: _identity, url: _url, ...envelope } = reviewMetadataFor(APPROVED);
      const [providerIdentity, url] = [envelope.actor, envelope.commit];
      const metadata: ReviewTerminalMetadata = {
        ...envelope,
        ...(presence === "with" ? { providerIdentity, url } : {}),
      };

      const finished = await finishWithEnvelope(scenario, deps, runToken, APPROVED, metadata);

      expect(finished.exitCode, finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      const { status, render } = await readRunReports(scenario, deps, runToken);
      for (const report of [parseFinishReport(finished.output), status, render]) {
        expect(report.terminalMetadata).toEqual(metadata);
      }
    },
  );
});

/** The findings a run records, beside the one status they map to. */
const statusCases: Readonly<
  Record<string, { readonly batch: () => readonly FindingWithKey[]; readonly expected: string }>
> = {
  "no finding": { batch: () => [], expected: APPROVED },
  "older findings alone": {
    batch: () => sampleVerifyTestValue(REVIEW_TEST_GENERATOR.olderFindingBatch()),
    expected: APPROVED,
  },
  "one finding that blocks": {
    batch: () => sampleVerifyTestValue(REVIEW_TEST_GENERATOR.findingBatchOfCourse(REVIEW_FINDING_COURSE.BLOCKS)),
    expected: REJECTED,
  },
  "one finding that blocks after a second look": {
    batch: () =>
      sampleVerifyTestValue(REVIEW_TEST_GENERATOR.findingBatchOfCourse(REVIEW_FINDING_COURSE.BLOCKS_AFTER_LOOK)),
    expected: REJECTED,
  },
  "findings of both outcomes": {
    batch: () => sampleVerifyTestValue(REVIEW_TEST_GENERATOR.mixedFindingBatch()),
    expected: REJECTED,
  },
};

describe("review findings to terminal status", () => {
  it.each(Object.entries(statusCases))(
    "maps %s to one status, refuses every other word on it, and heeds neither `commented` nor a coverage state",
    async (_findings, { batch, expected }) => {
      const other = expected === APPROVED ? REJECTED : APPROVED;
      const agreeing = expected === APPROVED
        ? REVIEW_TERMINAL_STATE.APPROVED
        : REVIEW_TERMINAL_STATE.CHANGES_REQUESTED;
      const contradicting = expected === APPROVED
        ? REVIEW_TERMINAL_STATE.CHANGES_REQUESTED
        : REVIEW_TERMINAL_STATE.APPROVED;
      for (const accepted of [agreeing, REVIEW_TERMINAL_STATE.COMMENTED]) {
        for (const coverageState of Object.values(REVIEW_SCOPE_COVERAGE_STATE)) {
          const { scenario, fs, deps, runToken } = await reviewAppendScenario();
          const unit = await verifyAppendScopeCommand(
            verifyAppendOptions(scenario, {
              run: runToken,
              payload: JSON.stringify(sampleVerifyTestValue(REVIEW_TEST_GENERATOR.scopeUnitOfState(coverageState))),
              idempotencyKey: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey()),
            }),
            deps,
          );
          expect(unit.exitCode, unit.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
          const findings = findingsOf(await appendFindingBatch(scenario, deps, runToken, batch()));
          const metadata = (state: ReviewTerminalState) =>
            sampleVerifyTestValue(REVIEW_TEST_GENERATOR.terminalMetadata({ state, findings }));
          const before = await readVerifyRunEvents(scenario, runToken, fs);

          for (
            const [status, state] of [
              [other, accepted],
              [other, contradicting],
              [expected, contradicting],
            ] as const
          ) {
            const refused = await finishWithEnvelope(scenario, deps, runToken, status, metadata(state));
            expect(refused.exitCode, `${status} ${state}`).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
            expect(refused.output.startsWith(VERIFY_CLI_ERROR.TERMINAL_STATUS_CONFLICT), refused.output).toBe(true);
          }
          expect(await readVerifyRunEvents(scenario, runToken, fs)).toEqual(before);

          const sealed = await finishWithEnvelope(scenario, deps, runToken, expected, metadata(accepted));
          expect(sealed.exitCode, sealed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
          expect(parseFinishReport(sealed.output)).toMatchObject({ terminalStatus: expected, sealed: true });
        }
      }
    },
  );
});

describe("review runs that hold a finding in the earlier form", () => {
  it.each(Object.values(EARLIER_REVIEW_LABEL))(
    "refuses to finish an unsealed run with a %s finding, naming the finding, and records nothing",
    async (label) => {
      const { scenario, fs, deps, runToken } = await reviewAppendScenario();
      await appendJudgment(scenario, deps, runToken, []);
      await recordRawFindings(
        scenario,
        deps,
        runToken,
        sampleVerifyTestValue(REVIEW_TEST_GENERATOR.earlierFindings([label])),
      );
      const before = await readVerifyRunEvents(scenario, runToken, fs);
      const held = before.find((event) => event.type === VERIFY_APPEND_EVENT_TYPE.FINDING);

      for (const status of [APPROVED, REJECTED]) {
        const refused = await finishWithEnvelope(scenario, deps, runToken, status, reviewMetadataFor(status));
        expect(refused.exitCode, status).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
        expect(refused.output, status).toContain(TERMINAL_REQUIREMENT.REVIEW_NO_EARLIER_FORM);
        expect(refused.output, status).toContain(`finding at journal sequence ${String(held?.seq)}`);
      }
      expectUnsealed(before, await readVerifyRunEvents(scenario, runToken, fs));
    },
  );

  it.each([APPROVED, REJECTED])("keeps the status %s a run was sealed with", async (sealedAs) => {
    const { scenario, deps, runToken } = await reviewAppendScenario();
    const labels = Object.values(EARLIER_REVIEW_LABEL);
    await recordRawFindings(
      scenario,
      deps,
      runToken,
      sampleVerifyTestValue(REVIEW_TEST_GENERATOR.earlierFindings(labels)),
    );
    await sealRawRun(scenario, deps, runToken, sealedAs);

    const { status, render } = await readRunReports(scenario, deps, runToken);

    for (const report of [status, render]) {
      expect(report).toMatchObject({ sealed: true, terminalStatus: sealedAs, findingCount: labels.length });
    }
  });
});

function expectUnsealed(before: readonly JournalEvent[], after: readonly JournalEvent[]): void {
  expect(after).toEqual(before);
  expect(findTerminalEvent(after)).toBeUndefined();
}

interface RefusedFinish {
  readonly status: string;
  readonly metadata?: ReviewTerminalMetadata;
  /** The requirement the refusal names, and the finding or the session it concerns. */
  readonly names: readonly string[];
}

/** Two older findings of one judgment, so a refusal has to name the one it concerns. */
function twoOlderFindings(): readonly FindingWithKey[] {
  return sampleVerifyTestValue(
    REVIEW_TEST_GENERATOR.olderFindingBatch().filter((batch) => batch.length === 2),
  );
}

function withdrawalsOf(entries: readonly FindingWithKey[]) {
  return entries.map(({ judged }, index) => ({
    finding: judged,
    reason: judged.summary,
    session: `withdrawing-${index.toString()}`,
  }));
}

function approvedMetadata(args: {
  readonly recorded?: readonly FindingWithKey[];
  readonly withdrawn?: readonly ReviewWithdrawal[];
}): ReviewTerminalMetadata {
  return sampleVerifyTestValue(
    REVIEW_TEST_GENERATOR.terminalMetadata({
      state: REVIEW_TERMINAL_STATE.APPROVED,
      findings: findingsOf(args.recorded ?? []),
      withdrawn: args.withdrawn ?? [],
    }),
  );
}

/** Record a judgment of `judged` and the findings of `recorded` alone; returns the sequences of the recorded findings. */
async function recordPart(
  { scenario, deps, runToken }: ReviewRun,
  judged: readonly FindingWithKey[],
  recorded: readonly FindingWithKey[],
): Promise<readonly number[]> {
  await appendJudgment(scenario, deps, runToken, judged.map((entry) => entry.judged));
  await recordRawFindings(scenario, deps, runToken, findingsOf(recorded).map(asJsonPayload));
  const { render } = await readRunReports(scenario, deps, runToken);
  return render.events.filter((event) => event.type === VERIFY_APPEND_EVENT_TYPE.FINDING).map((event) => event.seq);
}

const refusedFinishes: Readonly<Record<string, (run: ReviewRun) => Promise<RefusedFinish>>> = {
  "a judged finding is neither recorded nor withdrawn": async (run) => {
    const batch = twoOlderFindings();
    const recorded = batch.slice(0, 1);
    await recordPart(run, batch, recorded);
    return {
      status: APPROVED,
      metadata: approvedMetadata({ recorded }),
      names: [TERMINAL_REQUIREMENT.REVIEW_FINDING_ANSWERED, "findings.1 of the judgment"],
    };
  },
  "a judged finding is recorded and withdrawn": async (run) => {
    const batch = twoOlderFindings();
    await recordPart(run, batch, batch);
    return {
      status: APPROVED,
      metadata: approvedMetadata({ recorded: batch, withdrawn: withdrawalsOf(batch.slice(1)) }),
      names: [TERMINAL_REQUIREMENT.REVIEW_FINDING_ANSWERED_ONCE, "findings.1 of the judgment"],
    };
  },
  "a judged finding is withdrawn twice": async (run) => {
    const batch = twoOlderFindings();
    await recordPart(run, batch, batch.slice(0, 1));
    return {
      status: APPROVED,
      metadata: approvedMetadata({
        recorded: batch.slice(0, 1),
        withdrawn: withdrawalsOf([batch[1], batch[1]]),
      }),
      names: [TERMINAL_REQUIREMENT.REVIEW_FINDING_ANSWERED_ONCE, "findings.1 of the judgment"],
    };
  },
  "a recorded finding does not stand in the judgment": async (run) => {
    const batch = twoOlderFindings();
    const [, foreign] = await recordPart(run, batch.slice(0, 1), batch);
    return {
      status: APPROVED,
      metadata: approvedMetadata({ recorded: batch }),
      names: [
        TERMINAL_REQUIREMENT.REVIEW_RECORDED_STANDS_IN_JUDGMENT,
        `finding at journal sequence ${foreign.toString()}`,
      ],
    };
  },
  "a withdrawal does not stand in the judgment": async (run) => {
    const batch = twoOlderFindings();
    await recordPart(run, batch.slice(0, 1), []);
    return {
      status: APPROVED,
      metadata: approvedMetadata({ withdrawn: withdrawalsOf(batch) }),
      names: [TERMINAL_REQUIREMENT.REVIEW_WITHDRAWN_STANDS_IN_JUDGMENT, "withdrawn.1"],
    };
  },
  "the run holds no judgment": async () => ({
    status: APPROVED,
    metadata: approvedMetadata({}),
    names: [TERMINAL_REQUIREMENT.REVIEW_HOLDS_JUDGMENT],
  }),
  "no terminal metadata is supplied": async (run) => {
    await recordPart(run, [], []);
    return { status: APPROVED, names: [TERMINAL_REQUIREMENT.REVIEW_METADATA_SUPPLIED] };
  },
  "the metadata names no judge": async (run) => {
    await recordPart(run, [], []);
    return {
      status: APPROVED,
      metadata: { ...approvedMetadata({}), judges: [] },
      names: [JSON.stringify(REVIEW_PAYLOAD_FIELD.JUDGES)],
    };
  },
  "the first judge looked a second time": async (run) => {
    const batch = twoOlderFindings();
    const [, second] = await recordPart(run, batch, batch);
    const metadata = approvedMetadata({ recorded: batch });
    const session = batch[1].finding.finding.secondLook?.session ?? "";
    return {
      status: APPROVED,
      metadata: { ...metadata, judges: [session, ...metadata.judges.filter((judge) => judge !== session)] },
      names: [
        TERMINAL_REQUIREMENT.REVIEW_SESSION_IS_A_LATER_JUDGE,
        `finding.secondLook.session of the finding at journal sequence ${second.toString()}`,
      ],
    };
  },
  "a session that is no judge looked a second time": async (run) => {
    const batch = twoOlderFindings();
    const [, second] = await recordPart(run, batch, batch);
    const metadata = approvedMetadata({ recorded: batch });
    const session = batch[1].finding.finding.secondLook?.session;
    return {
      status: APPROVED,
      metadata: { ...metadata, judges: metadata.judges.filter((judge) => judge !== session) },
      names: [
        TERMINAL_REQUIREMENT.REVIEW_SESSION_IS_A_LATER_JUDGE,
        `finding.secondLook.session of the finding at journal sequence ${second.toString()}`,
      ],
    };
  },
  "the first judge confirmed a withdrawal": async (run) => {
    const batch = twoOlderFindings();
    await recordPart(run, batch, []);
    const metadata = approvedMetadata({ withdrawn: withdrawalsOf(batch) });
    const { session } = metadata.withdrawn[1];
    return {
      status: APPROVED,
      metadata: { ...metadata, judges: [session, ...metadata.judges.filter((judge) => judge !== session)] },
      names: [TERMINAL_REQUIREMENT.REVIEW_SESSION_IS_A_LATER_JUDGE, "withdrawn.1.session"],
    };
  },
  "a session that is no judge confirmed a withdrawal": async (run) => {
    const batch = twoOlderFindings();
    await recordPart(run, batch, []);
    const metadata = approvedMetadata({ withdrawn: withdrawalsOf(batch) });
    const { session } = metadata.withdrawn[1];
    return {
      status: APPROVED,
      metadata: { ...metadata, judges: metadata.judges.filter((judge) => judge !== session) },
      names: [TERMINAL_REQUIREMENT.REVIEW_SESSION_IS_A_LATER_JUDGE, "withdrawn.1.session"],
    };
  },
};

async function finishOnce(run: ReviewRun, refusal: RefusedFinish): Promise<CliCommandResult> {
  const { status, metadata } = refusal;
  if (metadata !== undefined) return finishWithEnvelope(run.scenario, run.deps, run.runToken, status, metadata);
  return verifyFinishCommand(
    verifyFinishOptions(run.scenario, { run: run.runToken, terminalStatus: status }),
    run.deps,
  );
}

describe("the findings of the judgment to a sealed or a refused finish", () => {
  it("seals a run whose judged findings are each recorded once or withdrawn once, with the status of the recorded ones", async () => {
    for (const recordBlocking of [true, false]) {
      const { scenario, deps, runToken } = await reviewAppendScenario();
      const batch = sampleVerifyTestValue(REVIEW_TEST_GENERATOR.mixedFindingBatch());
      const outcome = recordBlocking ? REVIEW_FINDING_OUTCOME.BLOCKS : REVIEW_FINDING_OUTCOME.OLDER;
      const recorded = batch.filter(({ finding }) => finding.finding.outcome === outcome);
      const withdrawn = withdrawalsOf(batch.filter(({ finding }) => finding.finding.outcome !== outcome));
      await recordPart({ scenario, deps, runToken }, batch, recorded);
      const metadata = sampleVerifyTestValue(
        REVIEW_TEST_GENERATOR.terminalMetadata({
          state: REVIEW_TERMINAL_STATE.COMMENTED,
          findings: findingsOf(recorded),
          withdrawn,
        }),
      );

      const sealed = await finishWithEnvelope(
        scenario,
        deps,
        runToken,
        recordBlocking ? REJECTED : APPROVED,
        metadata,
      );

      expect(sealed.exitCode, sealed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(parseFinishReport(sealed.output)).toMatchObject({ sealed: true, findingCount: recorded.length });
    }
  });

  it.each(Object.entries(refusedFinishes))(
    "refuses to finish when %s, naming the requirement and what it concerns, and records nothing",
    async (_condition, arrange) => {
      const { scenario, fs, deps, runToken } = await reviewAppendScenario();
      const run = { scenario, deps, runToken };
      const refusal = await arrange(run);
      const before = await readVerifyRunEvents(scenario, runToken, fs);

      const refused = await finishOnce(run, refusal);

      expect(refused.exitCode, refused.output).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      for (const name of refusal.names) expect(refused.output).toContain(name);
      expectUnsealed(before, await readVerifyRunEvents(scenario, runToken, fs));
      expect((await readRunReports(scenario, deps, runToken)).status.sealed).toBe(false);
    },
  );

  it("finishes a run after a refused finish once every judged finding has its answer", async () => {
    const { scenario, deps, runToken } = await reviewAppendScenario();
    const refused = await finishWithEnvelope(scenario, deps, runToken, APPROVED, reviewMetadataFor(APPROVED));
    expect(refused.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);

    const sealed = await finishRun(scenario, deps, runToken, APPROVED);

    expect(sealed).toMatchObject({ sealed: true, terminalStatus: APPROVED });
  });
});
