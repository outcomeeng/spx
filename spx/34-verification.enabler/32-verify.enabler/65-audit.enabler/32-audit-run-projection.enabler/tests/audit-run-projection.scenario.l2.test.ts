import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { finishAuditRunsInRepository, sampleAuditBoundaryEvidence } from "@testing/harnesses/verify/audit-boundary";
import { withInMemoryVerifyFinishRepository } from "@testing/harnesses/verify/in-memory-repository";
import { withVerifyFinishRepository } from "@testing/harnesses/verify/repository";

describe("Scenario: audit run projection at the real boundary", () => {
  it("projects the same terminal status, scope projection and selector inputs in memory and in a real repository", async () => {
    const evidence = sampleAuditBoundaryEvidence();

    const inMemory = await withInMemoryVerifyFinishRepository(async (repository) =>
      finishAuditRunsInRepository(repository, evidence)
    );
    const real = await withVerifyFinishRepository(async (repository) =>
      finishAuditRunsInRepository(repository, evidence)
    );

    expect(real).toEqual(inMemory);
    expect(real.fileScoped.finished.exitCode, real.fileScoped.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(real.fileScoped.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.APPROVED);
    expect(real.changeset.scopeUnits.length).toBeGreaterThan(0);
  });
});
