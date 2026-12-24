import { describe, expect, it } from "vitest";

import {
  VERIFY_CLI_ERROR,
  VERIFY_CLI_EXIT_CODE,
  verifyAppendScopeCommand,
  verifyFinishCommand,
} from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  REVIEW_FINDING_DISPOSITION,
  REVIEW_TERMINAL_STATE,
  REVIEW_TERMINAL_STATUSES,
  type ReviewScopeUnit,
  type ReviewTerminalState,
  TERMINAL_REQUIREMENT,
  VERIFY_FINDING_DISPOSITION,
} from "@/domains/verify/verify";
import { type FindingWithKey, sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import {
  appendFindingBatch,
  assertFinishStatusAndRenderProjectTerminalMetadata,
  finishRun,
  finishWithEnvelope,
  parseFinishReport,
  readRunReports,
  readVerifyRunEvents,
  reviewAppendScenario,
  verifyAppendOptions,
  verifyFinishOptions,
} from "@testing/harnesses/verify/harness";

/** One batch of findings holding no `BLOCKING` disposition, and one holding nothing else. */
function sampledFindings() {
  const { BLOCKING, DEBT, FILED, STALE } = REVIEW_FINDING_DISPOSITION;
  return {
    withoutBlocking: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewFindingBatchOf([DEBT, FILED, STALE])),
    blocking: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewFindingBatchOf([BLOCKING])),
  };
}

type ReviewRun = Awaited<ReturnType<typeof reviewAppendScenario>>;

/** Finish a review run with an envelope in `state`, or with no envelope. */
function finishInState(run: ReviewRun, state: ReviewTerminalState | undefined, terminalStatus: string) {
  const { scenario, deps, runToken } = run;
  if (state === undefined) {
    return verifyFinishCommand(verifyFinishOptions(scenario, { run: runToken, terminalStatus }), deps);
  }
  return finishWithEnvelope(
    scenario,
    deps,
    runToken,
    terminalStatus,
    sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewTerminalMetadataForState(state)),
  );
}

/** Every finish of a review run: each supplied status with no envelope and with one in each review state. */
function everyFinish() {
  return [undefined, ...Object.values(REVIEW_TERMINAL_STATE)].flatMap((state) =>
    [...REVIEW_TERMINAL_STATUSES].map((terminalStatus) => ({ state, terminalStatus }))
  );
}

/** Start a review run and record `units`, each under a key of its own, returning the run and the append results. */
async function reviewRunCovering(units: readonly ReviewScopeUnit[]) {
  const run = await reviewAppendScenario();
  const key = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey());
  const appended = [];
  for (const [index, unit] of units.entries()) {
    appended.push(
      await verifyAppendScopeCommand(
        verifyAppendOptions(run.scenario, {
          run: run.runToken,
          payload: JSON.stringify(unit),
          idempotencyKey: `${key}-${index}`,
        }),
        run.deps,
      ),
    );
  }
  return { run, appended };
}

/** Finish a fresh review run holding `findings`, with an envelope in `state` or none, and return the result and the journal around it. */
async function finishReviewRun(
  findings: readonly FindingWithKey[],
  state: ReviewTerminalState | undefined,
  terminalStatus: string,
) {
  const run = await reviewAppendScenario();
  const { scenario, fs, deps, runToken } = run;
  await appendFindingBatch(scenario, deps, runToken, findings);
  const eventsBefore = await readVerifyRunEvents(scenario, runToken, fs);
  const finished = await finishInState(run, state, terminalStatus);
  return { finished, eventsBefore, eventsAfter: await readVerifyRunEvents(scenario, runToken, fs) };
}

describe("review envelope projection", () => {
  it("maps terminal metadata into finish, status, and render projections", async () => {
    await assertFinishStatusAndRenderProjectTerminalMetadata();
  });

  it("maps recorded findings to the terminal status through BLOCKING alone, refuses the other status, and lists every finding under its own disposition", async () => {
    const { BLOCKING, DEBT, FILED, STALE } = REVIEW_FINDING_DISPOSITION;
    const { APPROVED, REJECTED } = JOURNAL_RUN_STATE_STATUS;
    for (
      const { batches, sealed, refused } of [
        { batches: [[DEBT]], sealed: APPROVED, refused: REJECTED },
        { batches: [[FILED]], sealed: APPROVED, refused: REJECTED },
        { batches: [[STALE]], sealed: APPROVED, refused: REJECTED },
        { batches: [[DEBT], [FILED], [STALE]], sealed: APPROVED, refused: REJECTED },
        { batches: [[BLOCKING]], sealed: REJECTED, refused: APPROVED },
        { batches: [[DEBT], [FILED], [STALE], [BLOCKING]], sealed: REJECTED, refused: APPROVED },
      ]
    ) {
      const { scenario, fs, deps, runToken } = await reviewAppendScenario();
      const recorded = batches.flatMap((dispositions) =>
        sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewFindingBatchOf(dispositions)).map((entry) => ({
          ...entry,
          // Each batch samples its own keys, so the disposition keeps them apart within one run.
          idempotencyKey: `${entry.idempotencyKey}-${entry.finding.finding.disposition}`,
        }))
      );
      await appendFindingBatch(scenario, deps, runToken, recorded);
      const eventsBefore = await readVerifyRunEvents(scenario, runToken, fs);
      const label = batches.flat().join("+");

      const conflicting = await verifyFinishCommand(
        verifyFinishOptions(scenario, { run: runToken, terminalStatus: refused }),
        deps,
      );
      expect(conflicting.exitCode, `${label}: ${conflicting.output}`).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(conflicting.output.startsWith(VERIFY_CLI_ERROR.TERMINAL_STATUS_CONFLICT), conflicting.output).toBe(true);
      expect(await readVerifyRunEvents(scenario, runToken, fs)).toEqual(eventsBefore);

      const finished = await finishRun(scenario, deps, runToken, sealed);
      expect(finished.terminalStatus, label).toBe(sealed);
      expect(finished.sealed).toBe(true);
      const { render } = await readRunReports(scenario, deps, runToken);
      expect(render.terminalStatus).toBe(sealed);
      expect(render.findingCounts.total).toBe(recorded.length);
      for (
        const [section, disposition] of [
          [VERIFY_FINDING_DISPOSITION.BLOCKING, BLOCKING],
          [VERIFY_FINDING_DISPOSITION.DEBT, DEBT],
          [VERIFY_FINDING_DISPOSITION.FILED, FILED],
          [VERIFY_FINDING_DISPOSITION.STALE, STALE],
        ] as const
      ) {
        expect(render.findings[section].map((finding) => finding.payload), `${label}: ${section}`).toEqual(
          recorded
            .filter((entry) => entry.finding.finding.disposition === disposition)
            .map((entry) => JSON.parse(JSON.stringify(entry.finding))),
        );
      }
    }
  });

  it("maps a finding-covered unit to a refusal naming its path before any status is compared, until a finding of any disposition names that path", async () => {
    const { APPROVED, REJECTED } = JOURNAL_RUN_STATE_STATUS;
    for (
      const { disposition, sealed } of [
        { disposition: REVIEW_FINDING_DISPOSITION.BLOCKING, sealed: REJECTED },
        { disposition: REVIEW_FINDING_DISPOSITION.DEBT, sealed: APPROVED },
        { disposition: REVIEW_FINDING_DISPOSITION.FILED, sealed: APPROVED },
        { disposition: REVIEW_FINDING_DISPOSITION.STALE, sealed: APPROVED },
      ]
    ) {
      const coverage = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.findingCoverageScenario(disposition));
      // One finding is enough to name the path, whether it is anchored on the other side or unanchored.
      for (const naming of coverage.naming) {
        const { run, appended } = await reviewRunCovering([coverage.unit]);
        const { scenario, fs, deps, runToken } = run;
        expect(appended.map((result) => result.exitCode)).toEqual([VERIFY_CLI_EXIT_CODE.OK]);

        // The unit alone, then beside findings that name another path, another spelling, or no path.
        for (const findings of [[], coverage.notNaming]) {
          await appendFindingBatch(scenario, deps, runToken, findings);
          const eventsBefore = await readVerifyRunEvents(scenario, runToken, fs);
          // Some of these states and statuses conflict with the findings, and the path is still what is refused.
          for (const { state, terminalStatus } of everyFinish()) {
            const refused = await finishInState(run, state, terminalStatus);
            const label =
              `${disposition}, ${findings.length} other findings, state ${state}, ${terminalStatus}: ${refused.output}`;
            expect(refused.exitCode, label).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
            expect(refused.output, label).toContain(coverage.unit.path);
            expect(refused.output, label).not.toContain(TERMINAL_REQUIREMENT.STATUS_MATCHES_EVIDENCE);
            expect(refused.output, label).not.toContain(TERMINAL_REQUIREMENT.METADATA_MATCHES_EVIDENCE);
            expect(await readVerifyRunEvents(scenario, runToken, fs)).toEqual(eventsBefore);
          }
        }

        await appendFindingBatch(scenario, deps, runToken, [naming]);
        expect((await finishRun(scenario, deps, runToken, sealed)).terminalStatus).toBe(sealed);
      }
    }
  });

  it("refuses a run holding two finding-covered units while a finding names only one of them, naming the other's path, whichever was recorded first", async () => {
    const coverage = sampleVerifyTestValue(
      VERIFY_TEST_GENERATOR.findingCoverageScenario(REVIEW_FINDING_DISPOSITION.BLOCKING),
    );
    const [namingUnit] = coverage.naming;
    for (
      const { recorded, unnamed, missing } of [
        { recorded: namingUnit, unnamed: coverage.otherUnit, missing: coverage.namingOther },
        { recorded: coverage.namingOther, unnamed: coverage.unit, missing: namingUnit },
      ]
    ) {
      const { run, appended } = await reviewRunCovering([coverage.unit, coverage.otherUnit]);
      const { scenario, fs, deps, runToken } = run;
      expect(appended.map((result) => result.exitCode)).toEqual([VERIFY_CLI_EXIT_CODE.OK, VERIFY_CLI_EXIT_CODE.OK]);
      await appendFindingBatch(scenario, deps, runToken, [recorded]);
      const eventsBefore = await readVerifyRunEvents(scenario, runToken, fs);

      for (const { state, terminalStatus } of everyFinish()) {
        const refused = await finishInState(run, state, terminalStatus);
        const label = `${unnamed.path} unnamed, state ${state}, ${terminalStatus}: ${refused.output}`;
        expect(refused.exitCode, label).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
        expect(refused.output, label).toContain(unnamed.path);
        expect(await readVerifyRunEvents(scenario, runToken, fs)).toEqual(eventsBefore);
      }

      await appendFindingBatch(scenario, deps, runToken, [missing]);
      const sealed = await finishRun(scenario, deps, runToken, JOURNAL_RUN_STATE_STATUS.REJECTED);
      expect(sealed.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.REJECTED);
    }
  });

  it("maps each review state, and omitted metadata, to the terminal status it agrees with", async () => {
    const { APPROVED, REJECTED } = JOURNAL_RUN_STATE_STATUS;
    const { withoutBlocking, blocking } = sampledFindings();
    for (
      const { findings, state, terminalStatus } of [
        { findings: [], state: undefined, terminalStatus: APPROVED },
        { findings: [], state: REVIEW_TERMINAL_STATE.APPROVED, terminalStatus: APPROVED },
        { findings: [], state: REVIEW_TERMINAL_STATE.COMMENTED, terminalStatus: APPROVED },
        { findings: withoutBlocking, state: undefined, terminalStatus: APPROVED },
        { findings: withoutBlocking, state: REVIEW_TERMINAL_STATE.APPROVED, terminalStatus: APPROVED },
        { findings: withoutBlocking, state: REVIEW_TERMINAL_STATE.COMMENTED, terminalStatus: APPROVED },
        { findings: blocking, state: undefined, terminalStatus: REJECTED },
        { findings: blocking, state: REVIEW_TERMINAL_STATE.CHANGES_REQUESTED, terminalStatus: REJECTED },
        { findings: blocking, state: REVIEW_TERMINAL_STATE.COMMENTED, terminalStatus: REJECTED },
      ]
    ) {
      const { finished } = await finishReviewRun(findings, state, terminalStatus);
      const label = `${findings.length} findings, state ${state}, status ${terminalStatus}: ${finished.output}`;
      expect(finished.exitCode, label).toBe(VERIFY_CLI_EXIT_CODE.OK);
      const report = parseFinishReport(finished.output);
      expect(report.terminalStatus, label).toBe(terminalStatus);
      expect(report.findingCount, label).toBe(findings.length);
    }
  });

  it("refuses a review state or a supplied terminal status that conflicts with the status the findings map to", async () => {
    const { APPROVED, REJECTED } = JOURNAL_RUN_STATE_STATUS;
    const { withoutBlocking, blocking } = sampledFindings();
    const everyState = [undefined, ...Object.values(REVIEW_TERMINAL_STATE)];
    for (
      const { findings, states, terminalStatus } of [
        // The supplied status conflicts with the findings, whatever the review state.
        { findings: [], states: everyState, terminalStatus: REJECTED },
        { findings: withoutBlocking, states: everyState, terminalStatus: REJECTED },
        { findings: blocking, states: everyState, terminalStatus: APPROVED },
        // The supplied status agrees with the findings and the review state does not.
        { findings: [], states: [REVIEW_TERMINAL_STATE.CHANGES_REQUESTED], terminalStatus: APPROVED },
        { findings: withoutBlocking, states: [REVIEW_TERMINAL_STATE.CHANGES_REQUESTED], terminalStatus: APPROVED },
        { findings: blocking, states: [REVIEW_TERMINAL_STATE.APPROVED], terminalStatus: REJECTED },
      ]
    ) {
      for (const state of states) {
        const { finished, eventsBefore, eventsAfter } = await finishReviewRun(findings, state, terminalStatus);
        const label = `${findings.length} findings, state ${state}, status ${terminalStatus}: ${finished.output}`;
        expect(finished.exitCode, label).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
        expect(finished.output.startsWith(VERIFY_CLI_ERROR.TERMINAL_STATUS_CONFLICT), label).toBe(true);
        expect(eventsAfter).toEqual(eventsBefore);
      }
    }
  });
});
