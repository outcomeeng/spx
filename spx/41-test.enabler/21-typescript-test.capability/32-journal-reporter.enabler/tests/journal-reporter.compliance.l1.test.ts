import { describe, expect, it } from "vitest";

import { injectProjectRunOptions } from "@/test/languages/journal-reporter";
import { READ_RECORDER_SETUP_FILE, READ_RECORDER_VITEST_ENTRY_ENV } from "@/test/languages/read-recorder";
import {
  expectedFindingsForScenario,
  expectedScopeForScenario,
  GENERATED_CASE_STATE,
  JOURNAL_REPORTER_TEST_GENERATOR,
} from "@testing/generators/testing/journal-reporter";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";
import {
  observeReporterPerHook,
  observeReporterWithAsyncSink,
  observeStreamingRunStart,
  observeStreamingRunWithRejectingSink,
} from "@testing/harnesses/testing/journal-reporter-memory";

describe("journal reporter streaming", () => {
  it("appends each scope and finding as its hook fires, before run end rather than batched at the terminal event", async () => {
    await assertProperty(
      JOURNAL_REPORTER_TEST_GENERATOR.mixedRunScenario(),
      async (scenario) => {
        const observation = await observeReporterPerHook(scenario);
        expect(observation.scopesBeforeModuleEnd).toEqual([]);
        expect(observation.scopesAfterModuleEnd).toEqual([expectedScopeForScenario(scenario)]);
        for (const snapshot of observation.caseSnapshots) {
          if (snapshot.runCase.state === GENERATED_CASE_STATE.FAILED) {
            expect(snapshot.findings.at(-1)).toEqual({
              moduleId: scenario.moduleId,
              testName: snapshot.runCase.testName,
              errors: snapshot.runCase.errors,
            });
          }
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("awaits each sink append, so an asynchronous sink's write completes before the run advances", async () => {
    await assertProperty(
      JOURNAL_REPORTER_TEST_GENERATOR.mixedRunScenario(),
      async (scenario) => {
        const observation = await observeReporterWithAsyncSink(scenario);
        expect(observation.scopesAfterModuleEnd).toEqual([expectedScopeForScenario(scenario)]);
        expect(observation.findingsAfterCases).toEqual(expectedFindingsForScenario(scenario));
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});

describe("journal reporter lost-append surfacing", () => {
  it("rejects the streaming run with the first sink failure after the run returns, yielding no terminal status", async () => {
    await assertProperty(
      JOURNAL_REPORTER_TEST_GENERATOR.mixedRunScenario().chain((scenario) =>
        JOURNAL_REPORTER_TEST_GENERATOR.terminalStatus().map((reason) => ({ scenario, reason }))
      ),
      async ({ scenario, reason }) => {
        const observation = await observeStreamingRunWithRejectingSink(scenario, reason);
        expect(observation.hookRejectionsCaught).toBeGreaterThan(1);
        expect(observation.issuedFailures).toHaveLength(observation.hookRejectionsCaught);
        expect(observation.rejection).toBe(observation.issuedFailures[0]);
        expect(observation.resolved).toBeUndefined();
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});

describe("journal reporter programmatic registration", () => {
  it("registers the reporter and the read recorder setup file on a programmatically started run, not via a command-line reporter flag", async () => {
    await assertProperty(
      JOURNAL_REPORTER_TEST_GENERATOR.runRequest(),
      async (request) => {
        const startedRuns = await observeStreamingRunStart(request);
        expect(startedRuns).toHaveLength(1);
        expect(startedRuns[0]?.reporters).toHaveLength(1);
        expect(startedRuns[0]?.testPaths).toEqual(request.testPaths);
        expect(startedRuns[0]?.setupFiles).toEqual([READ_RECORDER_SETUP_FILE]);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("propagates setupFiles and workerEnv onto every resolved project without duplicating existing setupFiles", () => {
    const existingSetup = "/in-memory/existing-setup.ts";
    const vitestEntry = "/in-memory/vitest/index.js";
    const projects = [
      { config: { setupFiles: [existingSetup], env: { EXISTING: "1" } } },
      { config: { setupFiles: [READ_RECORDER_SETUP_FILE], env: undefined as Record<string, string> | undefined } },
    ];

    injectProjectRunOptions(projects, [READ_RECORDER_SETUP_FILE], {
      [READ_RECORDER_VITEST_ENTRY_ENV]: vitestEntry,
    });

    expect(projects[0]?.config.setupFiles).toEqual([existingSetup, READ_RECORDER_SETUP_FILE]);
    expect(projects[0]?.config.env).toEqual({
      EXISTING: "1",
      [READ_RECORDER_VITEST_ENTRY_ENV]: vitestEntry,
    });
    expect(projects[1]?.config.setupFiles).toEqual([READ_RECORDER_SETUP_FILE]);
    expect(projects[1]?.config.env).toEqual({
      [READ_RECORDER_VITEST_ENTRY_ENV]: vitestEntry,
    });
  });
});
