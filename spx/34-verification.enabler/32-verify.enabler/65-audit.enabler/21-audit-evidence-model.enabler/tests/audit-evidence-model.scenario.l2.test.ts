import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { recordAuditEvidenceInRepository, sampleAuditBoundaryEvidence } from "@testing/harnesses/verify/audit-boundary";
import { withInMemoryVerifyFinishRepository } from "@testing/harnesses/verify/in-memory-repository";
import { withVerifyFinishRepository } from "@testing/harnesses/verify/repository";

describe("Scenario: audit evidence validation at the real boundary", () => {
  it("accepts the same payloads and refuses the same payloads with the same reasons in memory and in a real repository", async () => {
    const evidence = sampleAuditBoundaryEvidence();

    const inMemory = await withInMemoryVerifyFinishRepository(async (repository) =>
      recordAuditEvidenceInRepository(repository, evidence)
    );
    const real = await withVerifyFinishRepository(async (repository) =>
      recordAuditEvidenceInRepository(repository, evidence)
    );

    expect(real).toEqual(inMemory);
    for (const outcomes of [real.fileScoped, real.changeset]) {
      expect(outcomes.map((outcome) => outcome.exitCode)).toContain(VERIFY_CLI_EXIT_CODE.OK);
      expect(outcomes.map((outcome) => outcome.exitCode)).toContain(VERIFY_CLI_EXIT_CODE.ERROR);
    }
  });
});
