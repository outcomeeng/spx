import { describe, expect, it } from "vitest";

import {
  VERIFY_CLI_ERROR,
  VERIFY_CLI_EXIT_CODE,
  verifyAppendFindingCommand,
  verifyAppendScopeCommand,
  verifyFinishCommand,
  verifyRenderCommand,
  verifyStatusCommand,
} from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import {
  finishRun,
  parseStatusReport,
  verifyAppendOptions,
  verifyFinishOptions,
  verifyStatusOptions,
} from "@testing/harnesses/verify/harness";
import {
  createLookupRepository,
  NO_CHECKOUT_HOLDS_THE_RUN,
  UNREADABLE_STORE_REASON,
  unreadableStoreDeps,
} from "@testing/harnesses/verify/run-lookup";

describe.each(
  Object.entries({ status: verifyStatusCommand, render: verifyRenderCommand }),
)("%s of a run by its token", (_name, command) => {
  it("reports a run its own branch key alone holds, and that key", async () => {
    const { holder, runToken } = await createLookupRepository();

    const result = await command(verifyStatusOptions(holder.scenario, runToken), holder.deps);

    expect(result.exitCode, result.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(JSON.parse(result.output)).toMatchObject({ runToken, branchSlug: holder.branchKey, sealed: false });
  });

  it("reports a sealed run one other branch key holds, and that key", async () => {
    const { holder, other, runToken, holderEvents } = await createLookupRepository();
    await finishRun(holder.scenario, holder.deps, runToken, JOURNAL_RUN_STATE_STATUS.APPROVED);
    const before = await holderEvents();

    const result = await command(verifyStatusOptions(other.scenario, runToken), other.deps);

    expect(result.exitCode, result.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(JSON.parse(result.output)).toMatchObject({
      runToken,
      branchSlug: holder.branchKey,
      sealed: true,
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      nextActions: [],
    });
    expect(await holderEvents()).toEqual(before);
  });

  it("reports an unsealed run one other branch key holds, that key, and the actions the run admits there", async () => {
    const { holder, other, runToken, holderEvents } = await createLookupRepository();
    const before = await holderEvents();
    const own = await verifyStatusCommand(verifyStatusOptions(holder.scenario, runToken), holder.deps);

    const result = await command(verifyStatusOptions(other.scenario, runToken), other.deps);

    expect(result.exitCode, result.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const { nextActions } = parseStatusReport(own.output);
    expect(nextActions.length).toBeGreaterThan(0);
    expect(JSON.parse(result.output)).toMatchObject({
      runToken,
      branchSlug: holder.branchKey,
      sealed: false,
      nextActions,
    });
    expect(await holderEvents()).toEqual(before);
  });

  it("refuses a token no branch key holds, saying that no checkout of the repository holds it", async () => {
    const { other, runToken } = await createLookupRepository();
    const unknown = sampleGeneratedValue(VERIFY_TEST_GENERATOR.runToken().filter((token) => token !== runToken));

    const result = await command(verifyStatusOptions(other.scenario, unknown), other.deps);

    expect(result.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(result.output).toContain(NO_CHECKOUT_HOLDS_THE_RUN);
    expect(result.output).toContain(unknown);
  });

  it("refuses when the run store cannot be read, giving the reason", async () => {
    const { holder, runToken } = await createLookupRepository();

    const result = await command(verifyStatusOptions(holder.scenario, runToken), unreadableStoreDeps(holder));

    expect(result.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(result.output).toContain(UNREADABLE_STORE_REASON);
  });

  it("refuses a token two branch keys hold, naming both, whether or not one is its own", async () => {
    const { holder, other, third, runToken, copyRunTo } = await createLookupRepository();
    await copyRunTo(other);

    for (const checkout of [holder, other, third]) {
      const result = await command(verifyStatusOptions(checkout.scenario, runToken), checkout.deps);

      expect(result.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(result.output).toContain(holder.branchKey);
      expect(result.output).toContain(other.branchKey);
      expect(result.output).not.toContain(third.branchKey);
    }
  });
});

describe.each(
  Object.entries({
    scopeAdd: {
      command: verifyAppendScopeCommand,
      payloads: VERIFY_TEST_GENERATOR.scopePayload().map((unit) => JSON.stringify(unit)),
    },
    findingAdd: {
      command: verifyAppendFindingCommand,
      payloads: VERIFY_TEST_GENERATOR.defectReviewFinding().map((finding) => JSON.stringify(finding)),
    },
  }),
)("%s to a run by its token", (_name, { command, payloads }) => {
  it("is carried out under the branch key SPX_VERIFY_BRANCH names", async () => {
    const { otherNamingHolder, runToken, holderEvents } = await createLookupRepository();
    const before = await holderEvents();

    const result = await command(
      verifyAppendOptions(otherNamingHolder.scenario, {
        run: runToken,
        payload: sampleGeneratedValue(payloads),
        idempotencyKey: sampleGeneratedValue(VERIFY_TEST_GENERATOR.idempotencyKey()),
      }),
      otherNamingHolder.deps,
    );

    expect(result.exitCode, result.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(await holderEvents()).toHaveLength(before.length + 1);
  });

  it("is refused as not found when only another branch key holds the run, and changes no journal", async () => {
    const { other, runToken, holderEvents } = await createLookupRepository();
    const before = await holderEvents();

    const result = await command(
      verifyAppendOptions(other.scenario, {
        run: runToken,
        payload: sampleGeneratedValue(payloads),
        idempotencyKey: sampleGeneratedValue(VERIFY_TEST_GENERATOR.idempotencyKey()),
      }),
      other.deps,
    );

    expect(result.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(result.output).toContain(VERIFY_CLI_ERROR.RUN_NOT_FOUND);
    expect(await holderEvents()).toEqual(before);
  });
});

describe("finish of a run by its token", () => {
  it("is carried out under the branch key SPX_VERIFY_BRANCH names", async () => {
    const { holder, otherNamingHolder, runToken } = await createLookupRepository();

    const result = await verifyFinishCommand(
      verifyFinishOptions(otherNamingHolder.scenario, {
        run: runToken,
        terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      }),
      otherNamingHolder.deps,
    );

    expect(result.exitCode, result.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const status = await verifyStatusCommand(verifyStatusOptions(holder.scenario, runToken), holder.deps);
    expect(parseStatusReport(status.output)).toMatchObject({
      sealed: true,
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
    });
  });

  it("is refused as not found when only another branch key holds the run, and changes no journal", async () => {
    const { other, runToken, holderEvents } = await createLookupRepository();
    const before = await holderEvents();

    const result = await verifyFinishCommand(
      verifyFinishOptions(other.scenario, { run: runToken, terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED }),
      other.deps,
    );

    expect(result.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(result.output).toContain(VERIFY_CLI_ERROR.RUN_NOT_FOUND);
    expect(await holderEvents()).toEqual(before);
  });
});
