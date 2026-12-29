import { describe, expect, it } from "vitest";

import { VERIFICATION_SURFACE_RULE } from "@testing/fixtures/verify/verification-surface";
import { arbitrarySourceFilePath } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";
import { createInMemoryChangeRunsCliFixture } from "@testing/harnesses/verify/in-memory-cli";
import { createVerificationStoreReadCounter, parseRunComparisonJson } from "@testing/harnesses/verify/verification-cli";

describe("verification run compare argument compliance through the Commander program", () => {
  it("compare-two-runs: rejects an invocation naming no --run before any comparison reads the store or runs git", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const absentRunCount = 0;
    const invocation = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.runComparisonInvocation(absentRunCount));
    const reads = createVerificationStoreReadCounter(fixture.cli.fs);
    const gitCallsBefore = fixture.cli.repository.received.length;
    const result = await fixture.cli.run(
      [
        VERIFICATION_SURFACE_RULE.rootCommandName,
        VERIFICATION_SURFACE_RULE.runCommandName,
        VERIFICATION_SURFACE_RULE.compareCommandName,
        VERIFICATION_SURFACE_RULE.changeFlag,
        fixture.scenario.change,
        ...invocation.runTokens.flatMap((token) => [VERIFICATION_SURFACE_RULE.runFlag, token]),
      ],
      { fs: reads.fs },
    );
    expect(result.exitCode).not.toBe(VERIFICATION_SURFACE_RULE.okExitCode);
    expect(result.stdout).toHaveLength(0);
    expect(result.stderr).toContain(VERIFICATION_SURFACE_RULE.runFlag);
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
        const result = await fixture.cli.run(
          [
            VERIFICATION_SURFACE_RULE.rootCommandName,
            VERIFICATION_SURFACE_RULE.runCommandName,
            VERIFICATION_SURFACE_RULE.compareCommandName,
            VERIFICATION_SURFACE_RULE.changeFlag,
            fixture.scenario.change,
            ...invocation.runTokens.flatMap((token) => [VERIFICATION_SURFACE_RULE.runFlag, token]),
          ],
          { fs: reads.fs },
        );
        expect(result.exitCode, result.stderr).not.toBe(VERIFICATION_SURFACE_RULE.okExitCode);
        expect(result.stdout).toHaveLength(0);
        expect(result.stderr).toContain(VERIFICATION_SURFACE_RULE.runFlag);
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
      const result = await fixture.cli.run(
        [
          VERIFICATION_SURFACE_RULE.rootCommandName,
          VERIFICATION_SURFACE_RULE.runCommandName,
          VERIFICATION_SURFACE_RULE.compareCommandName,
          VERIFICATION_SURFACE_RULE.changeFlag,
          fixture.scenario.change,
          VERIFICATION_SURFACE_RULE.runFlag,
          firstToken,
          VERIFICATION_SURFACE_RULE.runFlag,
          secondToken,
        ],
        { fs: reads.fs },
      );
      expect(result.exitCode, result.stderr).toBe(VERIFICATION_SURFACE_RULE.okExitCode);
      expect(reads.readCount()).toBeGreaterThan(0);
      const report = parseRunComparisonJson(result.stdout);
      expect(report.change).toBe(fixture.scenario.change);
      expect(report.first.runToken).toBe(firstToken);
      expect(report.second.runToken).toBe(secondToken);
    }
  });

  it("compare-requires-change: rejects an invocation without --change before any comparison reads the store or runs git", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const reads = createVerificationStoreReadCounter(fixture.cli.fs);
    const gitCallsBefore = fixture.cli.repository.received.length;
    const result = await fixture.cli.run(
      [
        VERIFICATION_SURFACE_RULE.rootCommandName,
        VERIFICATION_SURFACE_RULE.runCommandName,
        VERIFICATION_SURFACE_RULE.compareCommandName,
        VERIFICATION_SURFACE_RULE.runFlag,
        fixture.firstRun.runToken,
        VERIFICATION_SURFACE_RULE.runFlag,
        fixture.secondRun.runToken,
      ],
      { fs: reads.fs },
    );
    expect(result.exitCode).not.toBe(VERIFICATION_SURFACE_RULE.okExitCode);
    expect(result.stdout).toHaveLength(0);
    expect(result.stderr).toContain(VERIFICATION_SURFACE_RULE.changeFlag);
    expect(reads.readCount()).toBe(0);
    expect(fixture.cli.repository.received.length).toBe(gitCallsBefore);
  });

  it("compare-no-input: rejects an invocation carrying a fresh --input (stdin or file path) before any comparison reads the store or runs git", async () => {
    const fixture = await createInMemoryChangeRunsCliFixture();
    const inputSources: readonly string[] = [
      VERIFICATION_SURFACE_RULE.stdinInputSource,
      sampleGeneratedValue(arbitrarySourceFilePath()),
    ];

    for (const inputSource of inputSources) {
      const reads = createVerificationStoreReadCounter(fixture.cli.fs);
      const gitCallsBefore = fixture.cli.repository.received.length;
      const result = await fixture.cli.run(
        [
          VERIFICATION_SURFACE_RULE.rootCommandName,
          VERIFICATION_SURFACE_RULE.runCommandName,
          VERIFICATION_SURFACE_RULE.compareCommandName,
          VERIFICATION_SURFACE_RULE.changeFlag,
          fixture.scenario.change,
          VERIFICATION_SURFACE_RULE.runFlag,
          fixture.firstRun.runToken,
          VERIFICATION_SURFACE_RULE.runFlag,
          fixture.secondRun.runToken,
          VERIFICATION_SURFACE_RULE.inputFlag,
          inputSource,
        ],
        { fs: reads.fs },
      );
      expect(result.exitCode).not.toBe(VERIFICATION_SURFACE_RULE.okExitCode);
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(VERIFICATION_SURFACE_RULE.inputFlag);
      expect(reads.readCount()).toBe(0);
      expect(fixture.cli.repository.received.length).toBe(gitCallsBefore);
    }
  });
});
