import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE, type VerifyStatusReport } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { withInMemoryCommittedFilePayloadLifecycle } from "@testing/harnesses/verify/in-memory-repository";
import { sampleAttestedProbeEvidence, sealAttestedProbeRun } from "@testing/harnesses/verify/probe";
import { withCommittedFilePayloadLifecycle } from "@testing/harnesses/verify/repository";

describe("Scenario: probe run at the real boundary", () => {
  it("seals passed with the same scope units, judged paths and terminal projection in memory and in a real repository", async () => {
    const evidence = sampleAttestedProbeEvidence();

    const inMemory = await withInMemoryCommittedFilePayloadLifecycle(async (lifecycle) =>
      sealAttestedProbeRun(lifecycle, evidence)
    );
    const real = await withCommittedFilePayloadLifecycle(async (lifecycle) =>
      sealAttestedProbeRun(lifecycle, evidence)
    );

    for (const reading of [inMemory, real]) {
      for (const appended of reading.appended) expect(appended.exitCode, appended.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(reading.finished.exitCode, reading.finished.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    }
    expect(real).toEqual(inMemory);
    expect((JSON.parse(real.status.output) as VerifyStatusReport).terminalStatus).toBe(
      JOURNAL_RUN_STATE_STATUS.PASSED,
    );
    expect(real.judgedPaths).not.toHaveLength(0);
  });
});
