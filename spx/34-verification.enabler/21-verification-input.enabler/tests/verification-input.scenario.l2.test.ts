import { describe, expect, it } from "vitest";

import { CONTENT_NORMALIZATION, VERIFICATION_INPUT_REJECTION } from "@/lib/verification-input";
import {
  referenceSha256,
  sampleVerificationInputValue,
  VERIFICATION_INPUT_TEST_GENERATOR,
} from "@testing/generators/verification-input";
import { observeInspectionBoundary } from "@testing/harnesses/verification-input/environment";
import { withVerificationInputEnv } from "@testing/harnesses/verification-input/harness";
import { createInMemoryVerificationInputEnv } from "@testing/harnesses/verification-input/in-memory";

describe("Scenario: verification input at the real boundary", () => {
  it("maps a file and its link to one path and digests, rejects the link that leaves the product, matches a suffix over the files Git lists, and changes no file, in memory and on the real file system", async () => {
    const scenario = sampleVerificationInputValue(VERIFICATION_INPUT_TEST_GENERATOR.inspectionBoundaryScenario());
    const inMemory = await observeInspectionBoundary(createInMemoryVerificationInputEnv(), scenario);

    await withVerificationInputEnv(async (env) => {
      const real = await observeInspectionBoundary(env, scenario);

      for (const observed of [inMemory, real]) {
        for (const inspection of [observed.file, observed.link]) {
          expect(inspection.ok).toBe(true);
          if (!inspection.ok) return;
          expect(inspection.value.path).toBe(scenario.path);
          expect(inspection.value.contentDigests[CONTENT_NORMALIZATION.NONE].sha256).toBe(
            referenceSha256(scenario.text),
          );
          expect(inspection.value.contentDigests[CONTENT_NORMALIZATION.UTF8_UNIVERSAL_NEWLINES].sha256).toBe(
            referenceSha256(scenario.canonicalText),
          );
        }
        expect(observed.link).toEqual(observed.file);
        expect(observed.escapingLink).toEqual({
          ok: false,
          diagnostic: {
            operand: scenario.escapingLinkPath,
            reason: VERIFICATION_INPUT_REJECTION.OUTSIDE_ROOT_SYMLINK,
          },
        });
        expect(observed.trackedByName).toMatchObject({
          ok: true,
          value: { path: `${scenario.directory}/${scenario.trackedName}` },
        });
        expect(observed.untrackedByName).toMatchObject({
          ok: true,
          value: { path: `${scenario.directory}/${scenario.untrackedName}` },
        });
        expect(observed.ignoredByName).toEqual({
          ok: false,
          diagnostic: { operand: scenario.ignoredName, reason: VERIFICATION_INPUT_REJECTION.UNRESOLVED },
        });
        expect(observed.treeAfter).toEqual(observed.treeBefore);
      }
      expect(real.file).toEqual(inMemory.file);
    });
  });
});
