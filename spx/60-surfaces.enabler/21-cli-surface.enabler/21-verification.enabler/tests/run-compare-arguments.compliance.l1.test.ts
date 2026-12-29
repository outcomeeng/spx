import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_INPUT_SOURCE } from "@/domains/verify/verify";
import { VERIFY_CLI } from "@/interfaces/cli/verify";
import { arbitrarySourceFilePath } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";
import { cliFlagOf, createInMemoryChangeRunsCliFixture } from "@testing/harnesses/verify/in-memory-cli";
import { createVerificationStoreReadCounter, parseRunComparisonJson } from "@testing/harnesses/verify/verification-cli";

describe("verification run compare argument compliance through the Commander program", () => {
  it("compare-two-runs: rejects an invocation naming no --run before any comparison reads the store or runs git", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const violations = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.comparedRunCountViolations());
    const invocation = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.runComparisonInvocation(violations.absent));
    const reads = createVerificationStoreReadCounter(fixture.cli.fs);
    const gitCallsBefore = fixture.cli.repository.received.length;
    const result = await fixture.cli.runVerify(
      [VERIFY_CLI.compareCommandName],
      [
        cliFlagOf(VERIFY_CLI.changeOption),
        fixture.scenario.change,
        ...invocation.runTokens.flatMap((token) => [cliFlagOf(VERIFY_CLI.runOption), token]),
      ],
      { fs: reads.fs },
    );
    expect(result.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(result.stdout).toHaveLength(0);
    expect(result.stderr).toContain(VERIFY_CLI.runOption);
    expect(reads.readCount()).toBe(0);
    expect(fixture.cli.repository.received.length).toBe(gitCallsBefore);
  });

  it("compare-two-runs: rejects every invocation naming --run once or three-or-more times before any comparison reads the store or runs git", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    await assertProperty(
      CHANGE_RUNS_TEST_GENERATOR.presentRunCountViolationInvocation(),
      async (invocation) => {
        const reads = createVerificationStoreReadCounter(fixture.cli.fs);
        const gitCallsBefore = fixture.cli.repository.received.length;
        const result = await fixture.cli.runVerify(
          [VERIFY_CLI.compareCommandName],
          [
            cliFlagOf(VERIFY_CLI.changeOption),
            fixture.scenario.change,
            ...invocation.runTokens.flatMap((token) => [cliFlagOf(VERIFY_CLI.runOption), token]),
          ],
          { fs: reads.fs },
        );
        expect(result.exitCode, result.stderr).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect(result.stdout).toHaveLength(0);
        expect(result.stderr).toContain(VERIFY_CLI.compareRunCountError);
        expect(reads.readCount()).toBe(0);
        expect(fixture.cli.repository.received.length).toBe(gitCallsBefore);
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });

  it("compare-two-runs: runs the real compare handler with both --run values in order when --run is given exactly twice", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const orders: readonly [string, string][] = [
      [fixture.firstRun.runToken, fixture.secondRun.runToken],
      [fixture.secondRun.runToken, fixture.firstRun.runToken],
    ];

    for (const [firstToken, secondToken] of orders) {
      const reads = createVerificationStoreReadCounter(fixture.cli.fs);
      const result = await fixture.cli.runVerify(
        [VERIFY_CLI.compareCommandName],
        [
          cliFlagOf(VERIFY_CLI.changeOption),
          fixture.scenario.change,
          cliFlagOf(VERIFY_CLI.runOption),
          firstToken,
          cliFlagOf(VERIFY_CLI.runOption),
          secondToken,
        ],
        { fs: reads.fs },
      );
      expect(result.exitCode, result.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(reads.readCount()).toBeGreaterThan(0);
      const report = parseRunComparisonJson(result.stdout);
      expect(report.change).toBe(fixture.scenario.change);
      expect(report.first.runToken).toBe(firstToken);
      expect(report.second.runToken).toBe(secondToken);
    }
  });

  it("compare-no-input: rejects an invocation carrying a fresh --input (stdin or file path) before any comparison reads the store or runs git", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const inputSources: readonly string[] = [
      VERIFY_INPUT_SOURCE.STDIN,
      sampleGeneratedValue(arbitrarySourceFilePath()),
    ];

    for (const inputSource of inputSources) {
      const reads = createVerificationStoreReadCounter(fixture.cli.fs);
      const gitCallsBefore = fixture.cli.repository.received.length;
      const result = await fixture.cli.runVerify(
        [VERIFY_CLI.compareCommandName],
        [
          cliFlagOf(VERIFY_CLI.changeOption),
          fixture.scenario.change,
          cliFlagOf(VERIFY_CLI.runOption),
          fixture.firstRun.runToken,
          cliFlagOf(VERIFY_CLI.runOption),
          fixture.secondRun.runToken,
          cliFlagOf(VERIFY_CLI.inputOption),
          inputSource,
        ],
        { fs: reads.fs },
      );
      expect(result.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(cliFlagOf(VERIFY_CLI.inputOption));
      expect(reads.readCount()).toBe(0);
      expect(fixture.cli.repository.received.length).toBe(gitCallsBefore);
    }
  });
});
