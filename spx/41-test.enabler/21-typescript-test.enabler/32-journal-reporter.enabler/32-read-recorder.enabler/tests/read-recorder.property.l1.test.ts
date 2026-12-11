import { describe, expect, it } from "vitest";

import {
  expectedRecordedPaths,
  READ_PATH_KIND,
  READ_RECORDER_GENERATOR,
  READ_STEP,
} from "@testing/generators/testing/read-recorder";
import {
  assertProperty,
  PROPERTY_CLASSIFICATION,
  propertyTestEnvelopeTimeoutMs,
} from "@testing/harnesses/property/property";
import { observeInMemoryReadPlan, READ_OUTCOME_KIND } from "@testing/harnesses/testing/read-recorder-memory";

describe("read recorder collected paths", () => {
  it(
    "holds the sorted unique absolute paths read, each resolved against the working directory at its read with symbolic links resolved, drops a path that resolves to no file while its read fails unchanged, and holds no entry when nothing was read",
    async () => {
      await assertProperty(READ_RECORDER_GENERATOR.readPlan(), async (plan) => {
        const { root, recordedPaths, originalOutcomes, wrappedOutcomes } = await observeInMemoryReadPlan(plan);

        expect(recordedPaths).toEqual(expectedRecordedPaths(root, plan));
        expect(wrappedOutcomes).toEqual(originalOutcomes);
        const readSteps = plan.steps.filter((step) => step.kind === READ_STEP.READ);
        for (const [index, step] of readSteps.entries()) {
          if (step.kind === READ_STEP.READ && step.pathKind === READ_PATH_KIND.UNRESOLVED) {
            expect(wrappedOutcomes[index].kind).toBe(READ_OUTCOME_KIND.FAILED);
          }
        }
      }, PROPERTY_CLASSIFICATION.SMALL_L1);
    },
    propertyTestEnvelopeTimeoutMs(PROPERTY_CLASSIFICATION.SMALL_L1),
  );
});
