import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { runValidationSubprocess } from "@testing/harnesses/validation/cli";
import { extractStepLineMarkers, extractStepOutcomes } from "@testing/harnesses/validation/pipeline-in-memory";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { HARNESS_TIMEOUT, PROJECT_FIXTURES, setupValidationFixture } from "@testing/harnesses/with-validation-env";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

interface SharedValidationBoundaryFixtures {
  readonly cleanProjectDir: string;
  readonly circularProjectDir: string;
  readonly circularSourceFiles: readonly string[];
}

let fixtures!: SharedValidationBoundaryFixtures;
let workspaceRoot: string | undefined;

beforeAll(async () => {
  const root = await createTempDir("spx-validation-boundary-");
  workspaceRoot = root;
  try {
    const [cleanProjectDir, circularProjectDir] = await Promise.all([
      setupValidationFixture(PROJECT_FIXTURES.CLEAN_PROJECT, join(root, PROJECT_FIXTURES.CLEAN_PROJECT)),
      setupValidationFixture(PROJECT_FIXTURES.WITH_CIRCULAR_DEPS, join(root, PROJECT_FIXTURES.WITH_CIRCULAR_DEPS)),
    ]);
    const circularSourceFiles = await readdir(
      join(circularProjectDir, VALIDATION_PIPELINE_DATA.sourceDirectoryName),
    );
    fixtures = { cleanProjectDir, circularProjectDir, circularSourceFiles };
  } catch (error) {
    workspaceRoot = undefined;
    await removeTempDir(root);
    throw error;
  }
}, VITEST_TEST_TIMEOUT);

afterAll(async () => {
  if (workspaceRoot !== undefined) {
    await removeTempDir(workspaceRoot);
  }
});

describe("validation pipeline real-boundary scenarios", () => {
  it("completes successfully and exits 0 on a clean product", async () => {
    const result = await runValidationSubprocess(
      [validationCliDefinition.subcommands.all.commandName],
      { cwd: fixtures.cleanProjectDir, timeout: HARNESS_TIMEOUT },
    );

    expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
    expect(result.stdout).toContain(`Validation ${VALIDATION_PIPELINE_DATA.summaryStatus.PASSED}`);
    const markers = extractStepLineMarkers(result.stdout);
    expect(markers).toHaveLength(VALIDATION_PIPELINE_DATA.totalSteps);
    expect(markers.map((marker) => marker.stepNumber)).toEqual(VALIDATION_PIPELINE_DATA.expectedStepNumbers);
    expect(markers.map((marker) => marker.totalSteps)).toEqual(
      VALIDATION_PIPELINE_DATA.expectedStepNumbers.map(() => VALIDATION_PIPELINE_DATA.totalSteps),
    );
    const outcomes = extractStepOutcomes(result.stdout);
    expect(outcomes.size).toBe(VALIDATION_PIPELINE_DATA.totalSteps);
    expect([...outcomes.values()]).not.toContain(VALIDATION_PIPELINE_DATA.outcome.fail);
  }, HARNESS_TIMEOUT);

  it("reports the failing step name and details on a product with a failing step", async () => {
    const result = await runValidationSubprocess(
      [validationCliDefinition.subcommands.all.commandName],
      { cwd: fixtures.circularProjectDir, timeout: HARNESS_TIMEOUT },
    );

    expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.FAILURE);
    expect(result.stdout).toContain(VALIDATION_PIPELINE_DATA.circularOutput.FOUND);
    expect(`${result.stdout}${result.stderr}`).toContain(`Validation ${VALIDATION_PIPELINE_DATA.summaryStatus.FAILED}`);
    for (const sourceFile of fixtures.circularSourceFiles) {
      expect(result.stdout).toContain(join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, sourceFile));
    }
  }, HARNESS_TIMEOUT);
});
