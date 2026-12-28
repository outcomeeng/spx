import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_RECONCILIATION_RESULT_FIELD } from "@/domains/verify/reconciliation";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { VERIFY_CHANGESET_EVIDENCE_TYPES } from "@testing/generators/verify/verify";
import { withInMemoryVerifyFinishRepository } from "@testing/harnesses/verify/in-memory-repository";

describe("verify repeated finish of a bound run", () => {
  it.each(VERIFY_CHANGESET_EVIDENCE_TYPES)(
    "returns the recorded terminal projection of a bound %s run without reconciling again, though its inventory drifted since the first finish",
    async (verificationType) => {
      await withInMemoryVerifyFinishRepository(async (repository) => {
        const terminalCase = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.leastTerminalCases())[
          verificationType
        ];
        const run = await repository.startEmptyChangesetRun(verificationType, true);
        expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        await repository.recordEvidence(run, terminalCase);
        const first = await repository.finish(run, terminalCase);
        expect(first.exitCode, first.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        const eventsAfterFirst = await repository.readEvents(run);
        await repository.advanceHead();
        const drifted = await repository.reconcile(run);
        expect(JSON.parse(drifted.output)[VERIFY_RECONCILIATION_RESULT_FIELD.RECONCILED]).toBe(false);

        const repeated = await repository.finish(run, terminalCase);

        expect(repeated.exitCode, repeated.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect(repeated.output).toBe(first.output);
        expect(await repository.readEvents(run)).toEqual(eventsAfterFirst);
      });
    },
  );
});
