import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  finishChangesetAuditRun,
  finishFileScopedAuditRun,
  sampleAuditBoundaryEvidence,
} from "@testing/harnesses/verify/audit-boundary";
import { startVerificationFixtureRun, withVerificationFixtureRun } from "@testing/harnesses/verify/audit-fixtures";
import { withInMemoryVerifyFinishRepository } from "@testing/harnesses/verify/in-memory-repository";
import { withRealVerifyRepository, withVerifyFinishRepository } from "@testing/harnesses/verify/repository";

describe("Scenario: audit run projection at the real boundary", () => {
  it("projects the same terminal status, scope projection and selector inputs in memory and in a real repository", async () => {
    const evidence = sampleAuditBoundaryEvidence();

    const inMemory = {
      fileScoped: await withVerificationFixtureRun(finishFileScopedAuditRun),
      changeset: await withInMemoryVerifyFinishRepository(async (repository) =>
        finishChangesetAuditRun(repository, evidence)
      ),
    };
    const real = {
      fileScoped: await withRealVerifyRepository(async (binding) =>
        finishFileScopedAuditRun(await startVerificationFixtureRun(binding))
      ),
      changeset: await withVerifyFinishRepository(async (repository) => finishChangesetAuditRun(repository, evidence)),
    };

    expect(real).toEqual(inMemory);
    expect(real.fileScoped.finished.exitCode, real.fileScoped.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(real.fileScoped.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.APPROVED);
    expect(real.changeset.scopeUnits.length).toBeGreaterThan(0);
  });
});
