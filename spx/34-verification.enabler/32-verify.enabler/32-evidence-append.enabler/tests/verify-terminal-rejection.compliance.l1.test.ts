import { describe, expect, it } from "vitest";

import { VERIFY_CLI_ERROR, VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { VERIFY_APPEND_EVENT_TYPE } from "@/domains/verify/verify";
import { REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import {
  attemptAppendRun,
  type AttemptedAppendRun,
  eventsOfType,
  removeRecordedInputSidecar,
  reviewRunScenario,
  runEvents,
  VERIFY_EVIDENCE_APPEND_COMMANDS,
  writeReversedScopeInputSidecar,
} from "@testing/harnesses/verify/evidence-append-observations";
import { appendFindingBatch, finishRun, verifyAppendOptions } from "@testing/harnesses/verify/harness";

/** Attempt one scope append and one finding append against `run`, returning each verb's result. */
async function appendEachVerb(run: AttemptedAppendRun) {
  const attempts = [];
  for (const command of VERIFY_EVIDENCE_APPEND_COMMANDS) {
    attempts.push({
      verb: command.name,
      result: await command(
        verifyAppendOptions(run.scenario, {
          run: run.runToken,
          payload: JSON.stringify(sampleVerifyTestValue(REVIEW_TEST_GENERATOR.scopeUnit())),
          idempotencyKey: sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey()),
        }),
        run.deps,
      ),
    });
  }
  return attempts;
}

describe("verify append terminal-rejection compliance", () => {
  it("rejects scope and finding evidence additions on a run carrying a terminal-completion event", async () => {
    const run = await attemptAppendRun(reviewRunScenario());
    expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const findings = await appendFindingBatch(run.scenario, run.deps, run.runToken);
    const finished = await finishRun(run.scenario, run.deps, run.runToken, JOURNAL_RUN_STATE_STATUS.REJECTED);
    expect(finished.sealed).toBe(true);
    const eventsBefore = await runEvents(run);

    for (const attempt of await appendEachVerb(run)) {
      expect(attempt.result.exitCode, attempt.verb).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(attempt.result.output, attempt.verb).toBe(VERIFY_CLI_ERROR.RUN_FINISHED);
    }

    const eventsAfter = await runEvents(run);
    expect(eventsAfter).toEqual(eventsBefore);
    expect(eventsOfType(eventsAfter, VERIFY_APPEND_EVENT_TYPE.FINDING)).toHaveLength(findings.length);
  });

  it("rejects append on a terminal run before requiring its recorded-input sidecar", async () => {
    const run = await attemptAppendRun(reviewRunScenario());
    expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const finished = await finishRun(
      run.scenario,
      run.deps,
      run.runToken,
      sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewTerminalStatus()),
    );
    expect(finished.sealed).toBe(true);
    await removeRecordedInputSidecar(run);

    for (const attempt of await appendEachVerb(run)) {
      expect(attempt.result.exitCode, attempt.verb).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(attempt.result.output, attempt.verb).toBe(VERIFY_CLI_ERROR.RUN_FINISHED);
    }
  });

  it("rejects append on a terminal run before matching its recorded-input selectors", async () => {
    const run = await attemptAppendRun(reviewRunScenario());
    expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const finished = await finishRun(
      run.scenario,
      run.deps,
      run.runToken,
      sampleVerifyTestValue(VERIFY_TEST_GENERATOR.reviewTerminalStatus()),
    );
    expect(finished.sealed).toBe(true);
    await writeReversedScopeInputSidecar(run);

    for (const attempt of await appendEachVerb(run)) {
      expect(attempt.result.exitCode, attempt.verb).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(attempt.result.output, attempt.verb).toBe(VERIFY_CLI_ERROR.RUN_FINISHED);
    }
  });
});
