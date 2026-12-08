import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import {
  recordChangesetAuditEvidence,
  recordFileScopedAuditEvidence,
  sampleAuditBoundaryEvidence,
} from "@testing/harnesses/verify/audit-boundary";
import { startVerificationFixtureRun, withVerificationFixtureRun } from "@testing/harnesses/verify/audit-fixtures";
import { withInMemoryVerifyFinishRepository } from "@testing/harnesses/verify/in-memory-repository";
import { withRealVerifyRepository, withVerifyFinishRepository } from "@testing/harnesses/verify/repository";

describe("Scenario: audit evidence validation at the real boundary", () => {
  it("accepts the same payloads and refuses the same payloads with the same reasons in memory and in a real repository", async () => {
    const evidence = sampleAuditBoundaryEvidence();

    const inMemory = {
      fileScoped: await withVerificationFixtureRun(async (run) => recordFileScopedAuditEvidence(run, evidence)),
      changeset: await withInMemoryVerifyFinishRepository(async (repository) =>
        (await recordChangesetAuditEvidence(repository, evidence)).outcomes
      ),
    };
    const real = {
      fileScoped: await withRealVerifyRepository(async (binding) =>
        recordFileScopedAuditEvidence(await startVerificationFixtureRun(binding), evidence)
      ),
      changeset: await withVerifyFinishRepository(async (repository) =>
        (await recordChangesetAuditEvidence(repository, evidence)).outcomes
      ),
    };

    expect(real).toEqual(inMemory);
    for (const outcomes of [real.fileScoped, real.changeset]) {
      expect(outcomes.map((outcome) => outcome.exitCode)).toContain(VERIFY_CLI_EXIT_CODE.OK);
      expect(outcomes.map((outcome) => outcome.exitCode)).toContain(VERIFY_CLI_EXIT_CODE.ERROR);
    }
  });
});
