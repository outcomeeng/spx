import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import {
  parseChangeRunsReport,
  readChangeRunsAcrossBranches,
  withInMemoryChangeRunsRepository,
} from "@testing/harnesses/verify/change-runs";
import { withChangeRunsRepository } from "@testing/harnesses/verify/repository";

describe("Scenario: change runs at the real boundary", () => {
  it("lists the same runs grouped by verification type and reports the same comparison in memory and in a real repository", async () => {
    const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
    const comparison = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.runComparison());
    const verificationType = VERIFY_VERIFICATION_TYPE.REVIEW;

    const inMemory = await withInMemoryChangeRunsRepository(
      scenario,
      async (repository) => readChangeRunsAcrossBranches(repository, scenario, comparison, verificationType),
    );
    const real = await withChangeRunsRepository(
      scenario,
      async (repository) => readChangeRunsAcrossBranches(repository, scenario, comparison, verificationType),
    );

    expect(real.listing.exitCode, real.listing.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(real.comparison.exitCode, real.comparison.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(parseChangeRunsReport(real.listing.output)).toEqual(parseChangeRunsReport(inMemory.listing.output));
    expect(JSON.parse(real.comparison.output)).toEqual(JSON.parse(inMemory.comparison.output));
  });
});
