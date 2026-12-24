import { describe, expect, it } from "vitest";

import { classifyTestPathStratum, executeRunCommand, recorderTerminalStatusFor } from "@/commands/verification-exec";
import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  DEFAULT_SHARD_STRATUM,
  parseShardSpec,
  partitionAllTestPathsByStratum,
  partitionTestPathsByStratum,
} from "@/domains/verification-exec/sharding";
import { VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { JOURNAL_RUN_TERMINAL_STATUS } from "@/test/languages/types";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { JOURNAL_REPORTER_TEST_GENERATOR } from "@testing/generators/testing/journal-reporter";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import { observeTestRunnerFold, streamingDescriptorYielding } from "@testing/harnesses/verification-exec/harness";
import { createVerifyRunContextScenario, verifyDeps, withVerificationType } from "@testing/harnesses/verify/harness";

describe("spx-driven verification executor terminal-status mapping", () => {
  it("maps every runner terminal status onto exactly one recorder terminal status through a total function", () => {
    const runnerStatuses = Object.entries(JOURNAL_RUN_TERMINAL_STATUS);

    expect(runnerStatuses.length).toBeGreaterThan(0);
    for (const [name, runnerStatus] of runnerStatuses) {
      expect(recorderTerminalStatusFor(runnerStatus)).toBe(
        JOURNAL_RUN_STATE_STATUS[name as keyof typeof JOURNAL_RUN_STATE_STATUS],
      );
    }
    expect(new Set(runnerStatuses.map(([, runnerStatus]) => recorderTerminalStatusFor(runnerStatus))).size).toBe(
      runnerStatuses.length,
    );
  });

  it("folds every combination of streamed language statuses, in every order, to failed over interrupted over passed", async () => {
    const sequences = JOURNAL_REPORTER_TEST_GENERATOR.terminalStatusSequences();

    expect(sequences.length).toBeGreaterThan(0);
    for (const statuses of sequences) {
      const expected = statuses.includes(JOURNAL_RUN_TERMINAL_STATUS.FAILED)
        ? JOURNAL_RUN_TERMINAL_STATUS.FAILED
        : statuses.includes(JOURNAL_RUN_TERMINAL_STATUS.INTERRUPTED)
        ? JOURNAL_RUN_TERMINAL_STATUS.INTERRUPTED
        : JOURNAL_RUN_TERMINAL_STATUS.PASSED;
      await expect(observeTestRunnerFold(statuses.map((status) => streamingDescriptorYielding(status)))).resolves
        .toEqual({ invoked: true, terminalStatus: expected });
    }
  });

  it("partitions selected test paths deterministically across strata with carried round-robin cursor", () => {
    const l1a = "spx/map-shard/tests/a.l1.test.ts";
    const l1b = "spx/map-shard/tests/b.l1.test.ts";
    const l1c = "spx/map-shard/tests/c.l1.test.ts";
    const l2z = "spx/map-shard/tests/z.l2.test.ts";
    const defM = "spx/map-shard/tests/m.test.ts";
    const paths = [l2z, l1c, l1a, l1b, defM];
    const classify = (
      p: string,
    ): string => (p.includes(".l1.") ? "l1" : p.includes(".l2.") ? "l2" : DEFAULT_SHARD_STRATUM);
    const all = partitionAllTestPathsByStratum(paths, classify, 2);
    expect(all).toHaveLength(2);
    expect(all[0]).toEqual([defM, l1b, l2z]);
    expect(all[1]).toEqual([l1a, l1c]);
    expect(partitionTestPathsByStratum(paths, classify, { index: 1, total: 2 })).toEqual(all[0]);
    expect(partitionTestPathsByStratum(paths, classify, { index: 2, total: 2 })).toEqual(all[1]);
  });

  it("classifies each test file by the stratum its owning registry language declares, and by default without one", () => {
    const lastStratum = "spx/map-shard/tests/a.late.test.ts";
    const firstStratum = "spx/map-shard/tests/b.early.test.ts";
    const undeclared = "spx/map-shard/tests/c.test.py";
    const unowned = "spx/map-shard/tests/d.test.rs";
    const language = streamingDescriptorYielding(JOURNAL_RUN_TERMINAL_STATUS.PASSED);
    const registry = {
      languages: [
        {
          ...language,
          matchesTestFile: (path: string) => [lastStratum, firstStratum].includes(path),
          shardStratum: (path: string) => (path.includes(".early.") ? "a-early" : "z-late"),
        },
        { ...language, matchesTestFile: (path: string) => path.endsWith(".test.py") },
      ],
    };

    const partitions = partitionAllTestPathsByStratum(
      [lastStratum, firstStratum, undeclared, unowned],
      (path) => classifyTestPathStratum(path, registry),
      2,
    );

    expect(classifyTestPathStratum(undeclared, registry)).toBe(DEFAULT_SHARD_STRATUM);
    expect(classifyTestPathStratum(unowned, registry)).toBe(DEFAULT_SHARD_STRATUM);
    expect(partitions).toEqual([[firstStratum, unowned], [undeclared, lastStratum]]);
  });

  it.each(["0/4", "5/4", "1/0", "abc", "1/2/3", "-1/2"])("rejects invalid shard spec %s", (raw) => {
    expect(parseShardSpec(raw).ok).toBe(false);
  });

  it("refuses an invalid shard before it drives a runner or opens a run", async () => {
    const scenario = withVerificationType(createVerifyRunContextScenario(), VERIFY_VERIFICATION_TYPE.TEST);
    const { testPaths } = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest());
    const fs = createInMemoryStateStoreFileSystem();
    let runnerCalls = 0;

    const result = await executeRunCommand(
      { verificationType: VERIFY_VERIFICATION_TYPE.TEST, operands: [], recursive: false, shard: "5/4" },
      {
        cwd: scenario.productDir,
        resolveProductDir: async () => ({ productDir: scenario.productDir, isGitRepo: true }),
        discoverTestFiles: async () => testPaths,
        resolveRunner: () => ({
          async runTestsStreaming() {
            runnerCalls += 1;
            return { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.PASSED };
          },
        }),
        recorder: verifyDeps(scenario, fs),
      },
    );

    expect(result.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(result.report).toBeUndefined();
    expect(runnerCalls).toBe(0);
    await expect(fs.readdir("/", { withFileTypes: true })).resolves.toEqual([]);
  });
});
