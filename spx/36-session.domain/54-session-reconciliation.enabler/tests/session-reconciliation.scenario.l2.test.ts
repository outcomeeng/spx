import { describe, expect, it } from "vitest";

import { RECONCILE_VERDICT } from "@/domains/session/reconcile";
import { sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { arbitraryReconcileBoundaryScenario } from "@testing/generators/session/reconcile";
import { observeInMemoryReconciliation, withRealReconciliation } from "@testing/harnesses/session/reconcile-boundary";

describe("Scenario: session reconciliation at the real boundary", () => {
  it("gives every reference one verdict and changes no file, in memory and in a real repository", async () => {
    const scenario = sampleLiteralTestValue(arbitraryReconcileBoundaryScenario());

    const inMemory = await observeInMemoryReconciliation(scenario);

    await withRealReconciliation(scenario, (real) => {
      for (const observed of [inMemory, real]) {
        expect(observed.findings.map((findings) => findings.map(({ reference, verdict }) => [reference, verdict])))
          .toEqual([
            [
              [scenario.heldBranch, RECONCILE_VERDICT.CONFIRMED],
              [scenario.existingPath, RECONCILE_VERDICT.CONFIRMED],
              [scenario.absentPath, RECONCILE_VERDICT.DISCREPANCY],
            ],
            [
              [scenario.goneBranch, RECONCILE_VERDICT.DISCREPANCY],
              [scenario.absentPath, RECONCILE_VERDICT.DISCREPANCY],
              [scenario.existingPath, RECONCILE_VERDICT.CONFIRMED],
            ],
          ]);
        expect(observed.filesBefore.size).toBeGreaterThan(0);
        expect(observed.filesAfter).toEqual(observed.filesBefore);
      }
      expect(real.findings).toEqual(inMemory.findings);
    });
  });
});
