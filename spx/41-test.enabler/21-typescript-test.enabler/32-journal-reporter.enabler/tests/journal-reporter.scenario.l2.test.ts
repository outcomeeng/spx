import { isAbsolute } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEPENDENCIES_SEGMENT, PARENT_SEGMENT, PRODUCT_PATH_SEPARATOR } from "@/test/languages/journal-reporter";
import { JOURNAL_RUN_TERMINAL_STATUS } from "@/test/languages/types";
import {
  createSharedJournalReporterWorkspace,
  observeRealMixedReadingRun,
  observeRealMultiProjectReadingRun,
  type SharedJournalReporterWorkspace,
} from "@testing/harnesses/testing/journal-reporter";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("journal reporter real programmatic vitest run", () => {
  let workspace: SharedJournalReporterWorkspace | undefined;

  function requireWorkspace(): SharedJournalReporterWorkspace {
    if (workspace === undefined) throw new Error("Shared journal-reporter workspace not initialized");
    return workspace;
  }

  beforeAll(async () => {
    workspace = await createSharedJournalReporterWorkspace();
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    if (workspace !== undefined) await workspace.cleanup();
  });

  it("records one module scope with loaded, lockfile, and runtime data-file read paths and a finding for the failing case over a mixed module", async () => {
    const observation = await observeRealMixedReadingRun(requireWorkspace());
    expect(observation.sink.scopes).toHaveLength(1);
    expect(observation.sink.findings).toHaveLength(1);
    const readPaths = observation.sink.scopes[0]?.readPaths ?? [];
    expect(readPaths).toContain(observation.testFileName);
    expect(readPaths).toContain(observation.lockfileName);
    expect(readPaths).toContain(observation.dataFileName);
    for (const readPath of readPaths) {
      expect(isAbsolute(readPath)).toBe(false);
      expect(readPath.split(PRODUCT_PATH_SEPARATOR)).not.toContain(DEPENDENCIES_SEGMENT);
      expect(readPath.split(PRODUCT_PATH_SEPARATOR)).not.toContain(PARENT_SEGMENT);
    }
    expect(observation.sink.findings[0]?.moduleId).toBe(observation.sink.scopes[0]?.moduleId);
    expect(observation.sink.findings[0]?.errors.length).toBeGreaterThan(0);
    expect(observation.outcome).toEqual({ started: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.FAILED });
    expect(observation.exitCodeAfterRun).toBe(observation.exitCodeBeforeRun);
  });

  it("injects read-recorder setupFiles and workerEnv into every inline project so runtime reads are recorded across l1 and l2 projects", async () => {
    const observation = await observeRealMultiProjectReadingRun(requireWorkspace());
    expect(observation.outcome).toEqual({ started: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.PASSED });
    expect(observation.sink.scopes).toHaveLength(2);
    const l1Scope = observation.sink.scopes.find((scope) => scope.moduleId.endsWith(observation.l1TestPath));
    const l2Scope = observation.sink.scopes.find((scope) => scope.moduleId.endsWith(observation.l2TestPath));
    expect(l1Scope?.readPaths).toContain(observation.dataFileName);
    expect(l1Scope?.readPaths).toContain(observation.l1TestPath);
    expect(l2Scope?.readPaths).toContain(observation.dataFileName);
    expect(l2Scope?.readPaths).toContain(observation.l2TestPath);
  });
});
