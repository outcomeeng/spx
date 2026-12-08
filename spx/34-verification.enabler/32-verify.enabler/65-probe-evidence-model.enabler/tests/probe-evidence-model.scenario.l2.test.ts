import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE, type VerifyStatusReport } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { withInMemoryPayloadDirectoryRepository } from "@testing/harnesses/verify/in-memory-payload-directory";
import { stageRunPayload, withPayloadDirectoryRepository } from "@testing/harnesses/verify/payload-directory";
import { sampleAttestedProbeEvidence, sealAttestedProbeRun } from "@testing/harnesses/verify/probe";

describe("Scenario: probe run at the real boundary", () => {
  it("seals passed with the same scope units, judged paths and terminal projection in memory and in a real repository", async () => {
    const evidence = sampleAttestedProbeEvidence();

    const inMemory = await withInMemoryPayloadDirectoryRepository(async (payloads) =>
      sealAttestedProbeRun(payloads, payloads.stageRunPayload, evidence)
    );
    const real = await withPayloadDirectoryRepository(async (payloads) =>
      sealAttestedProbeRun(payloads, stageRunPayload, evidence)
    );

    expect(real).toEqual(inMemory);
    expect(real.appendExitCodes.every((exitCode) => exitCode === VERIFY_CLI_EXIT_CODE.OK)).toBe(true);
    expect((real.status as VerifyStatusReport).terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.PASSED);
    expect(real.judgedPaths).not.toHaveLength(0);
  });
});
