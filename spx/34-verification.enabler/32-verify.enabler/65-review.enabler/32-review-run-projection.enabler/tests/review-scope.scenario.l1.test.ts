import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE, verifyAppendScopeCommand } from "@/commands/verify/cli";
import { REVIEW_SCOPE_COVERAGE_STATE } from "@/domains/verify/review-payload";
import { VERIFY_APPEND_EVENT_FIELD, VERIFY_APPEND_EVENT_TYPE } from "@/domains/verify/verify";
import { REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { readRunReports, reviewAppendScenario, verifyAppendOptions } from "@testing/harnesses/verify/harness";

describe("review scope projection", () => {
  it("includes a clean reviewed unit without adding a finding", async () => {
    const { scenario, deps, runToken } = await reviewAppendScenario();
    const unit = sampleVerifyTestValue(REVIEW_TEST_GENERATOR.scopeUnitOfState(REVIEW_SCOPE_COVERAGE_STATE.CLEAN));
    const idempotencyKey = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.idempotencyKey());

    const appended = await verifyAppendScopeCommand(
      verifyAppendOptions(scenario, { run: runToken, payload: JSON.stringify(unit), idempotencyKey }),
      deps,
    );

    expect(appended.exitCode, appended.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const { render } = await readRunReports(scenario, deps, runToken);
    expect(render.findingCount).toBe(0);
    expect(render.events.filter((event) => event.type === VERIFY_APPEND_EVENT_TYPE.FINDING)).toEqual([]);
    expect(
      render.events.filter((event) => event.type === VERIFY_APPEND_EVENT_TYPE.SCOPE).map((event) => event.data),
    ).toEqual([{
      [VERIFY_APPEND_EVENT_FIELD.IDEMPOTENCY_KEY]: idempotencyKey,
      [VERIFY_APPEND_EVENT_FIELD.PAYLOAD]: unit,
    }]);
  });
});
