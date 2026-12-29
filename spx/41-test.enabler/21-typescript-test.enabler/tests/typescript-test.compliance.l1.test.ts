import { cpus } from "node:os";
import { join } from "node:path";

import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { runTestsCommand } from "@/commands/test";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { compareAsciiStrings } from "@/lib/state-store";
import { pythonTestingLanguage } from "@/test/languages/python";
import { JOURNAL_RUN_TERMINAL_STATUS } from "@/test/languages/types";
import { runTestsStreaming, typescriptTestingLanguage } from "@/test/languages/typescript";
import { testingRegistry } from "@/test/registry";
import { TEST_PATH_VERDICT } from "@/test/run-state";
import { detectTypeScript, TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import vitestConfig, {
  CI_ENV_TRUE,
  CLI_EXCLUDE_PROPAGATION_PLUGIN_NAME,
  propagateProjectExcludes,
  resolveProjectWorkerBounds,
} from "@root/vitest.config";
import { CONFIG_TEST_GENERATOR } from "@testing/generators/config/descriptors";
import { sampleDispatchValue, TEST_DISPATCH_GENERATOR } from "@testing/generators/testing/dispatch";
import {
  arbitraryImportGraphScenario,
  arbitraryMixedCandidateScenario,
} from "@testing/generators/testing/import-graph";
import {
  expectedFindingsForScenario,
  expectedScopeForScenario,
  JOURNAL_REPORTER_TEST_GENERATOR,
  sampleJournalReporterValue,
} from "@testing/generators/testing/journal-reporter";
import { TYPESCRIPT_RUNNER_TEST_GENERATOR } from "@testing/generators/testing/typescript-runner";
import {
  assertProperty,
  PROPERTY_CLASSIFICATION,
  PROPERTY_LEVEL,
  PROPERTY_SIZE,
} from "@testing/harnesses/property/property";
import { withInMemoryTestingProduct } from "@testing/harnesses/testing/in-memory-product";
import {
  createRecordingEvidenceSink,
  createScenarioDrivingVitestRunStarter,
} from "@testing/harnesses/testing/journal-reporter-memory";
import { observeRelatedTests } from "@testing/harnesses/testing/related-tests";
import {
  runNeighbourReportScenario,
  runReportedEntriesScenario,
  SIMULATED_EXIT_CODE,
} from "@testing/harnesses/testing/simulated-report";
import {
  createRecordingCommandRunner,
  runWithReportedNames,
  runWithReportedStatuses,
  twoDistinctTestPaths,
} from "@testing/harnesses/testing/typescript-recording-runner";

import { VITEST_PROJECT_NAME, VITEST_PROJECT_POOL } from "@testing/vitest-policy";

describe("typescript test runner derives path verdicts from the report, never the exit code", () => {
  it("maps a TypeScript path to passed from the Vitest report despite a non-zero process exit", async () => {
    await assertProperty(
      TYPESCRIPT_RUNNER_TEST_GENERATOR.nonZeroExitWithTestPath(),
      async ({ exitCode, testPath: passingPath }) => {
        const invocation = await runReportedEntriesScenario(runWithReportedStatuses, {
          exitCode,
          testPaths: [passingPath],
          reportedEntries: [[passingPath, TEST_PATH_VERDICT.PASSED]],
        });

        expect(invocation).toMatchObject({
          pathVerdicts: [{ testPath: passingPath, verdict: TEST_PATH_VERDICT.PASSED }],
        });
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("maps a TypeScript path to failed from the Vitest report despite a zero process exit", async () => {
    const [failingPath] = twoDistinctTestPaths();

    const invocation = await runReportedEntriesScenario(runWithReportedStatuses, {
      exitCode: SIMULATED_EXIT_CODE.SUCCESS,
      testPaths: [failingPath],
      reportedEntries: [[failingPath, TEST_PATH_VERDICT.FAILED]],
    });

    expect(invocation).toMatchObject({
      pathVerdicts: [{ testPath: failingPath, verdict: TEST_PATH_VERDICT.FAILED }],
    });
  });
});

describe("typescript test runner takes a path verdict only from the report entry for that path", () => {
  it("reports not-run for a supplied path whose only matching report entry is a file whose path ends with it", async () => {
    await assertProperty(
      TYPESCRIPT_RUNNER_TEST_GENERATOR.neighbourReport(),
      async ({ testPath, neighbourPath, neighbourVerdict }) => {
        const invocation = await runNeighbourReportScenario(runWithReportedNames, {
          testPath,
          neighbourPath,
          neighbourVerdict,
        });

        expect(invocation).toMatchObject({
          pathVerdicts: [{ testPath, verdict: TEST_PATH_VERDICT.NOT_RUN }],
        });
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("reports the verdict of the entry for the supplied path when a file whose path ends with it is reported first", async () => {
    await assertProperty(
      TYPESCRIPT_RUNNER_TEST_GENERATOR.neighbourReport(),
      async ({ testPath, neighbourPath, exactVerdict, neighbourVerdict }) => {
        const invocation = await runNeighbourReportScenario(runWithReportedNames, {
          testPath,
          neighbourPath,
          neighbourVerdict,
          exactVerdict,
        });

        expect(invocation).toMatchObject({
          pathVerdicts: [{ testPath, verdict: exactVerdict }],
        });
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});

describe("typescript test runner gating on TypeScript presence", () => {
  it("invokes vitest exactly when TypeScript is present", async () => {
    await assertProperty(
      fc.tuple(
        TYPESCRIPT_RUNNER_TEST_GENERATOR.present(),
        TEST_DISPATCH_GENERATOR.nodeWithOwnFile(typescriptTestingLanguage),
      ),
      async ([present, { file: testPath }]) => {
        await withInMemoryTestingProduct(async (product) => {
          const runner = createRecordingCommandRunner({ present, exitCode: 0 });
          await product.writeTestFile(testPath);

          const result = await runTestsCommand(
            { requireExecution: true, productDir: product.productDir, passing: false },
            product.commandDeps(runner),
          );

          expect(result.dispatch.reports).toHaveLength(present ? 1 : 0);
          expect(runner.calls).toHaveLength(present ? 1 : 0);
        });
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("detect reflects the injected presence predicate", () => {
    assertProperty(
      fc.tuple(TYPESCRIPT_RUNNER_TEST_GENERATOR.present(), CONFIG_TEST_GENERATOR.productDir()),
      ([present, productDir]) => {
        expect(
          typescriptTestingLanguage.detect(productDir, { isLanguagePresent: () => present }),
        ).toBe(present);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("detects TypeScript presence from the tsconfig.json marker in memory", () => {
    assertProperty(
      CONFIG_TEST_GENERATOR.productDir(),
      (productDir) => {
        const markerPath = join(productDir, TYPESCRIPT_MARKER);
        const existingPaths = new Set<string>();
        const deps = { existsSync: (filePath: string) => existingPaths.has(filePath) };

        expect(detectTypeScript(productDir, deps).present).toBe(false);
        existingPaths.add(markerPath);
        expect(detectTypeScript(productDir, deps).present).toBe(true);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});

describe("related tests of several changed files", () => {
  it("selects every test that reaches a changed file and reports the changed files each one reaches", async () => {
    await assertProperty(
      arbitraryImportGraphScenario(),
      async (scenario) => {
        const { resolution } = await observeRelatedTests(scenario);

        expect(
          resolution.relatedTests.map(({ testPath, sourcePaths }) => ({
            testPath,
            sourcePaths: [...sourcePaths].sort(compareAsciiStrings),
          })),
        ).toEqual(scenario.expected);
        expect([...resolution.resolvedSourcePaths].sort(compareAsciiStrings)).toEqual(
          [...new Set(scenario.expected.flatMap(({ sourcePaths }) => sourcePaths))].sort(compareAsciiStrings),
        );
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("reports the same for a test whatever other changed files and candidate tests the request carries", async () => {
    await assertProperty(
      arbitraryImportGraphScenario(),
      async (scenario) => {
        const together = await observeRelatedTests(scenario);

        for (const testPath of scenario.testPaths) {
          for (const changedPath of scenario.changedPaths) {
            const alone = await observeRelatedTests({
              ...scenario,
              testPaths: [testPath],
              changedPaths: [changedPath],
            });
            const reachedTogether = together.resolution.relatedTests.some((related) =>
              related.testPath === testPath && related.sourcePaths.includes(changedPath)
            );
            expect(alone.resolution.relatedTests).toEqual(
              reachedTogether ? [{ testPath, sourcePaths: [changedPath] }] : [],
            );
          }
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("reads each module once, and the same modules for several changed files as for one", async () => {
    await assertProperty(
      arbitraryImportGraphScenario(),
      async (scenario) => {
        const together = await observeRelatedTests(scenario);

        expect(together.reads).toHaveLength(new Set(together.reads).size);
        for (const changedPath of scenario.changedPaths) {
          const alone = await observeRelatedTests({ ...scenario, changedPaths: [changedPath] });
          expect(together.reads).toEqual(alone.reads);
        }
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });
});

describe("result of a related-test request", () => {
  it("keeps the order of the candidates, leaves out a missing one and one that is no test, and names each reached file once", async () => {
    await assertProperty(
      arbitraryMixedCandidateScenario(),
      async (scenario) => {
        const { resolution } = await observeRelatedTests(scenario);

        expect(resolution.relatedTests.map(({ testPath }) => testPath)).toEqual(
          scenario.expected.map(({ testPath }) => testPath),
        );
        expect([...resolution.resolvedSourcePaths].sort(compareAsciiStrings)).toEqual(
          [...new Set(scenario.expected.flatMap(({ sourcePaths }) => sourcePaths))].sort(compareAsciiStrings),
        );
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("is empty and reads nothing for a product without TypeScript or with no changed files", async () => {
    await assertProperty(
      arbitraryImportGraphScenario(),
      async (scenario) => {
        const absent = await observeRelatedTests({ ...scenario, typescriptPresent: false });
        const empty = await observeRelatedTests({ ...scenario, changedPaths: [] });

        expect(absent.resolution).toEqual({ relatedTests: [], resolvedSourcePaths: [] });
        expect(absent.reads).toEqual([]);
        expect(empty.resolution).toEqual({ relatedTests: [], resolvedSourcePaths: [] });
        expect(empty.reads).toEqual([]);
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });

  it("emits each candidate test path once even when repeated in the request", async () => {
    await assertProperty(
      arbitraryImportGraphScenario(),
      async (scenario) => {
        const { resolution } = await observeRelatedTests({
          ...scenario,
          testPaths: [...scenario.testPaths, ...scenario.testPaths],
        });

        expect(resolution.relatedTests.map(({ testPath }) => testPath)).toEqual(
          scenario.expected.map(({ testPath }) => testPath),
        );
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });

  it("fails when reading either a candidate test file or an imported module is denied", async () => {
    await assertProperty(
      arbitraryMixedCandidateScenario(),
      async (scenario) => {
        const existingCandidate = scenario.expected[0]?.testPath ?? scenario.testPaths[0];
        await expect(observeRelatedTests({ ...scenario, deniedPath: scenario.importedModulePath })).rejects.toThrow(
          scenario.importedModulePath,
        );
        await expect(observeRelatedTests({ ...scenario, deniedPath: existingCandidate })).rejects.toThrow(
          existingCandidate,
        );
      },
      PROPERTY_CLASSIFICATION.SMALL_L1,
    );
  });
});

describe("typescript descriptor journal-streaming run", () => {
  it("exposes a journal-streaming run alongside its CLI-flag run, enumerated through the testing registry", () => {
    const streamingDescriptors = testingRegistry.languages.filter(
      (language) => language.runTestsStreaming !== undefined,
    );
    expect(streamingDescriptors).toContain(typescriptTestingLanguage);
    expect(streamingDescriptors).not.toContain(pythonTestingLanguage);
    expect(typescriptTestingLanguage.runTests).toBeDefined();
    expect(typescriptTestingLanguage.runTestsStreaming).toBe(runTestsStreaming);
  });

  it("streams per-module scope and per-failing-case findings into the injected sink through the reporter", async () => {
    const scenario = sampleJournalReporterValue(
      JOURNAL_REPORTER_TEST_GENERATOR.mixedRunScenario(),
    );
    const request = sampleJournalReporterValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest());
    const reason = JOURNAL_RUN_TERMINAL_STATUS.FAILED;
    const sink = createRecordingEvidenceSink();
    const starter = createScenarioDrivingVitestRunStarter(scenario, reason);

    const descriptor = testingRegistry.languages.find(
      (language) => language.runTestsStreaming !== undefined,
    );
    expect(descriptor).toBe(typescriptTestingLanguage);

    const invocation = await runTestsStreaming(request, {
      sink,
      starter,
      isLanguagePresent: () => true,
      findLockfile: () => undefined,
      findVitestEntry: () => undefined,
      resolveRealRoot: (root) => root,
    });

    expect(starter.startedRuns).toHaveLength(1);
    expect(starter.startedRuns[0]?.reporters).toHaveLength(1);
    expect(sink.scopes).toEqual([expectedScopeForScenario(scenario, false)]);
    expect(sink.findings).toEqual(expectedFindingsForScenario(scenario));
    expect(invocation).toEqual({ invoked: true, terminalStatus: reason });
  });

  it("gates the streaming run out without starting Vitest when TypeScript is absent", async () => {
    const request = sampleJournalReporterValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest());
    const scenario = sampleJournalReporterValue(
      JOURNAL_REPORTER_TEST_GENERATOR.mixedRunScenario(),
    );
    const sink = createRecordingEvidenceSink();
    const starter = createScenarioDrivingVitestRunStarter(scenario, JOURNAL_RUN_TERMINAL_STATUS.FAILED);

    const invocation = await runTestsStreaming(request, {
      sink,
      starter,
      isLanguagePresent: () => false,
      findLockfile: () => undefined,
      findVitestEntry: () => undefined,
      resolveRealRoot: (root) => root,
    });

    expect(invocation).toEqual({ invoked: false });
    expect(starter.startedRuns).toEqual([]);
    expect(sink.scopes).toEqual([]);
    expect(sink.findings).toEqual([]);
  });
});

interface InlineProjectConfig {
  readonly extends?: boolean | string;
  readonly test?: {
    readonly name?: string;
    readonly include?: readonly string[];
    readonly sequence?: { readonly groupOrder?: number };
    readonly pool?: string;
    readonly maxWorkers?: number;
  };
}

describe("vitest multi-project pool and worker bounds", () => {
  it("declares inline l1 and l2 projects with distinct group orders, bounded pools, and no static node exclusions", () => {
    const projects = (vitestConfig.test?.projects ?? []) as readonly InlineProjectConfig[];
    const l1 = projects.find((project) => project.test?.name === VITEST_PROJECT_NAME.L1);
    const l2 = projects.find((project) => project.test?.name === VITEST_PROJECT_NAME.L2);

    expect(l1).toBeDefined();
    expect(l2).toBeDefined();
    expect(l1?.extends).toBe(true);
    expect(l2?.extends).toBe(true);
    expect(l1?.test?.include).toContain(`${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/**/*.l1.test.ts`);
    expect(l2?.test?.include).toContain(`${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/**/*.l2.test.ts`);
    expect(l1?.test?.sequence?.groupOrder).toBe(0);
    expect(l2?.test?.sequence?.groupOrder).toBe(1);
    expect([VITEST_PROJECT_POOL.THREADS, VITEST_PROJECT_POOL.FORKS]).toContain(l1?.test?.pool);
    expect(l2?.test?.pool).toBe(VITEST_PROJECT_POOL.FORKS);

    const expectedBounds = resolveProjectWorkerBounds(process.env.CI, cpus().length);
    expect(l1?.test?.maxWorkers).toBe(expectedBounds.l1);
    expect(l2?.test?.maxWorkers).toBe(expectedBounds.l2);

    expect(vitestConfig.test?.include).toBeUndefined();
    const staticExcludes = vitestConfig.test?.exclude ?? [];
    expect(staticExcludes.some((pattern) => pattern.startsWith(`${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/`))).toBe(false);

    const plugins = (vitestConfig.plugins ?? []) as ReadonlyArray<{ readonly name?: string }>;
    expect(plugins.some((plugin) => plugin.name === CLI_EXCLUDE_PROPAGATION_PLUGIN_NAME)).toBe(true);
  });

  it("propagates invocation-time exclude patterns onto each project without duplicating existing excludes", () => {
    const [existingPattern] = vitestConfig.test?.exclude ?? [];
    expect(existingPattern).toBeDefined();
    if (existingPattern === undefined) return;
    const nodePath = sampleDispatchValue(TEST_DISPATCH_GENERATOR.nodePath());
    const cliExcludePattern = typescriptTestingLanguage.excludeFlag(nodePath).replace(/^--exclude=/u, "");
    const projectExcludes = [existingPattern];

    propagateProjectExcludes(projectExcludes, [existingPattern, cliExcludePattern, cliExcludePattern]);

    expect(projectExcludes).toEqual([existingPattern, cliExcludePattern]);
  });

  it("derives project maxWorkers from CI === 'true' alone while preserving local host caps when CI !== 'true'", () => {
    assertProperty(
      fc.tuple(
        fc.integer({ min: 1, max: 64 }),
        fc.option(fc.constantFrom(CI_ENV_TRUE, String(false), "1", "0", ""), { nil: undefined }),
      ),
      ([cpuCount, ciEnv]) => {
        const bounds = resolveProjectWorkerBounds(ciEnv, cpuCount);
        if (ciEnv === CI_ENV_TRUE) {
          expect(bounds).toEqual({
            l1: Math.max(1, cpuCount),
            l2: Math.min(2, Math.max(1, Math.floor(cpuCount / 2))),
          });
        } else {
          expect(bounds).toEqual({
            l1: Math.max(2, Math.floor(cpuCount / 2)),
            l2: Math.min(2, Math.max(1, Math.floor(cpuCount / 4))),
          });
        }
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});
