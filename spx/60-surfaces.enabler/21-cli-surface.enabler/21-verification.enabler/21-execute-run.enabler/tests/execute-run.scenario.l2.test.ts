import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { JOURNAL_RUN_TERMINAL_STATUS } from "@/test/languages/types";
import { CLI_TIMEOUTS_MS } from "@testing/harnesses/constants";
import { invokeFromFirstTestDir, observeExecuteRunHandler } from "@testing/harnesses/verify/execute-run";
import {
  createExecuteRunBoundaryFixture,
  type ExecuteRunBoundaryFixture,
} from "@testing/harnesses/verify/execute-run-boundary";

describe("execute run real boundary", () => {
  let fixture: ExecuteRunBoundaryFixture;

  beforeAll(async () => {
    fixture = await createExecuteRunBoundaryFixture();
  }, CLI_TIMEOUTS_MS.E2E_BATCH);

  afterAll(async () => {
    await fixture?.dispose();
  });

  it(
    "agrees-with-built-cli: in-memory handler and built CLI both report passed and exit zero from a subdirectory",
    async () => {
      const inMemory = await observeExecuteRunHandler({
        selectInvocationDir: invokeFromFirstTestDir,
        invocation: { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.PASSED },
      });
      const built = await fixture.observeBuiltPassingRun();

      expect(inMemory.invocationDir).not.toBe(inMemory.product.productDir);
      expect(inMemory.exitCode).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(inMemory.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.PASSED);

      expect(built.invocationDir).not.toBe(built.productDir);
      expect(built.exitCode, built.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(built.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.PASSED);
    },
    CLI_TIMEOUTS_MS.E2E_BATCH,
  );

  it(
    "roots the production command path at the worktree root from a nested directory and shares the store from a linked worktree",
    async () => {
      const production = await fixture.observeThroughProduction(invokeFromFirstTestDir);
      expect(production.invocationDir).not.toBe(production.product.productDir);
      expect(production.report?.unresolvedRunner?.productDir).toBe(production.product.productDir);
      expect(production.report?.locator.scopeIdentity).toBe(SPEC_TREE_CONFIG.ROOT_DIRECTORY);
      expect(production.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.INTERRUPTED);
      expect(production.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(production.recordedRuns).toContainEqual({ runToken: production.report?.runToken, sealed: true });

      const linked = await fixture.observeThroughLinkedWorktree();
      expect(linked.linkedDir).not.toBe(linked.mainDir);
      expect(linked.invocationDir.startsWith(linked.linkedDir)).toBe(true);
      expect(linked.report?.unresolvedRunner?.productDir).toBe(linked.linkedDir);
      expect(linked.mainRecordedRuns).toContainEqual({ runToken: linked.report?.runToken, sealed: true });
      expect(linked.linkedRecordedRuns).toEqual([]);
    },
    CLI_TIMEOUTS_MS.E2E_BATCH,
  );
});
