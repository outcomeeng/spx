import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  executeRunCommand,
  executeVerificationRun,
  exportShardBundle,
  importShardsCommand,
  SHARD_BUNDLE_FILES,
} from "@/commands/verification-exec";
import { VERIFY_CLI_EXIT_CODE, verifyRenderCommand } from "@/commands/verify/cli";
import { journalRunFilePath } from "@/domains/journal/run-scope";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  buildRunLocator,
  VERIFY_APPEND_EVENT_TYPE,
  VERIFY_DRIVE_MODE,
  VERIFY_EVENT_SOURCE,
  VERIFY_LIFECYCLE_ACTION,
  VERIFY_RUN_CONTEXT_EVENT_FIELD,
  VERIFY_RUN_CONTEXT_EVENT_TYPE,
  VERIFY_SCOPE_TYPE,
  VERIFY_TERMINAL_EVENT_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import {
  APPENDABLE_JOURNAL_SEAL_MARKER_CONTENT,
  appendableJournalCreationMarkerPath,
  appendableJournalSealMarkerPath,
} from "@/lib/appendable-journal-store";
import { resolveVerificationBranchSlug, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { JOURNAL_RUN_TERMINAL_STATUS } from "@/test/languages/types";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { JOURNAL_REPORTER_TEST_GENERATOR } from "@testing/generators/testing/journal-reporter";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import {
  type ControlledRunOutcome,
  eventsOfType,
  observeExecutorRun,
} from "@testing/harnesses/verification-exec/harness";
import {
  createVerifyRunContextScenario,
  parseRenderReport,
  verifyDeps,
  verifyRenderOptions,
  withFileScope,
  withVerificationType,
} from "@testing/harnesses/verify/harness";

describe("spx-driven verification executor scenarios", () => {
  it("drives the type's runner over the scope and reports the run locator", async () => {
    const outcome: ControlledRunOutcome = {
      scopeUnits: [sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.scopeUnit())],
      findings: [],
      invocation: { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.PASSED },
    };
    const observation = await observeExecutorRun(outcome);

    expect(observation.result.executed).toBe(true);
    if (!observation.result.executed) return;
    expect(observation.result.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.PASSED);
    expect(observation.result.run.runToken.length).toBeGreaterThan(0);
    expect(observation.result.run.verificationType).toBe(VERIFY_VERIFICATION_TYPE.TEST);
    expect(observation.result.run.scopeIdentity).toBe(observation.request.scope);
    expect(observation.drivenRequest?.productDir).toBe(observation.request.productDir);
    expect(observation.drivenRequest?.testPaths).toEqual(observation.request.testPaths);
    expect(eventsOfType(observation.report?.events ?? [], VERIFY_APPEND_EVENT_TYPE.SCOPE)).toHaveLength(
      outcome.scopeUnits.length,
    );
  });

  it("records a passing unit as scope, a failing unit as a finding, and finishes with the derived terminal status", async () => {
    const outcome: ControlledRunOutcome = {
      scopeUnits: [sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.scopeUnit())],
      findings: [sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.finding())],
      invocation: { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.FAILED },
    };
    const observation = await observeExecutorRun(outcome);

    expect(observation.result.executed).toBe(true);
    if (!observation.result.executed) return;
    expect(observation.result.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.FAILED);
    const events = observation.report?.events ?? [];
    expect(eventsOfType(events, VERIFY_APPEND_EVENT_TYPE.SCOPE)).toHaveLength(outcome.scopeUnits.length);
    expect(eventsOfType(events, VERIFY_APPEND_EVENT_TYPE.FINDING)).toHaveLength(outcome.findings.length);
    expect(observation.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.FAILED);
    expect(observation.report?.sealed).toBe(true);
  });

  it("records a failing case whose errors carry no message", async () => {
    const outcome: ControlledRunOutcome = {
      scopeUnits: [],
      findings: [sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.findingWithoutErrorMessages())],
      invocation: { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.FAILED },
    };
    const observation = await observeExecutorRun(outcome);

    expect(observation.result.executed).toBe(true);
    expect(eventsOfType(observation.report?.events ?? [], VERIFY_APPEND_EVENT_TYPE.FINDING)).toHaveLength(
      outcome.findings.length,
    );
    expect(observation.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.FAILED);
  });

  it("finishes a gated-out run as interrupted, recording no scope or finding", async () => {
    const observation = await observeExecutorRun({ scopeUnits: [], findings: [], invocation: { invoked: false } });

    expect(observation.result.executed).toBe(true);
    if (!observation.result.executed) return;
    expect(observation.result.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.INTERRUPTED);
    expect(observation.result.unresolvedRunner).toBeUndefined();
    const events = observation.report?.events ?? [];
    expect(eventsOfType(events, VERIFY_APPEND_EVENT_TYPE.SCOPE)).toHaveLength(0);
    expect(eventsOfType(events, VERIFY_APPEND_EVENT_TYPE.FINDING)).toHaveLength(0);
    expect(observation.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.INTERRUPTED);
    expect(observation.report?.sealed).toBe(true);
  });

  it("maps an invoked runner's interrupted report to the interrupted recorder status", async () => {
    const outcome: ControlledRunOutcome = {
      scopeUnits: [sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.scopeUnit())],
      findings: [],
      invocation: { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.INTERRUPTED },
    };
    const observation = await observeExecutorRun(outcome);

    expect(observation.result.executed).toBe(true);
    if (!observation.result.executed) return;
    expect(observation.result.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.INTERRUPTED);
    expect(eventsOfType(observation.report?.events ?? [], VERIFY_APPEND_EVENT_TYPE.SCOPE)).toHaveLength(
      outcome.scopeUnits.length,
    );
    expect(observation.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.INTERRUPTED);
    expect(observation.report?.sealed).toBe(true);
  });

  it("skips the runner and seals passed when an empty shard partition runs with skipRunnerWhenEmpty", async () => {
    let runnerCalls = 0;
    const finished: string[] = [];
    const productDir = "/empty-shard-product";
    const result = await executeVerificationRun(
      {
        verificationType: VERIFY_VERIFICATION_TYPE.TEST,
        scopeType: VERIFY_SCOPE_TYPE.FILE,
        scope: "spx",
        productDir,
        testPaths: [],
        skipRunnerWhenEmpty: true,
      },
      {
        resolveRunner: () => ({
          async runTestsStreaming() {
            runnerCalls += 1;
            return { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.PASSED };
          },
        }),
        recorder: {
          async open() {
            return buildRunLocator({
              runToken: "2026-12-16-000000-empty01",
              verificationType: VERIFY_VERIFICATION_TYPE.TEST,
              scopeType: VERIFY_SCOPE_TYPE.FILE,
              scopeIdentity: "spx",
              backendIdentity: "empty-shard-backend",
              storageNamespace: "empty-shard-branch",
              runTarget: `${productDir}/.spx/branches/empty-shard-branch/runs/test/run-2026-12-16-000000-empty01.jsonl`,
            });
          },
          async appendScope() {
            throw new Error("unexpected scope append");
          },
          async appendFinding() {
            throw new Error("unexpected finding append");
          },
          async finish(_run, status) {
            finished.push(status);
          },
        },
      },
    );

    expect(runnerCalls).toBe(0);
    expect(finished).toEqual([JOURNAL_RUN_STATE_STATUS.PASSED]);
    expect(result).toMatchObject({
      executed: true,
      terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
    });
  });

  it("runs a shard whose partition is empty without its runner, records no scope, and seals passed", async () => {
    const [discoveredTest = ""] = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest()).testPaths;
    const scenario = withVerificationType(createVerifyRunContextScenario(), VERIFY_VERIFICATION_TYPE.TEST);
    const fs = createInMemoryStateStoreFileSystem();
    const recorder = verifyDeps(scenario, fs);
    const exportDir = "/empty-shard-export";
    let runnerCalls = 0;

    const result = await executeRunCommand(
      { verificationType: VERIFY_VERIFICATION_TYPE.TEST, operands: [], recursive: false, shard: "2/2", exportDir },
      {
        cwd: scenario.productDir,
        resolveProductDir: async () => ({ productDir: scenario.productDir, isGitRepo: true }),
        discoverTestFiles: async () => [discoveredTest],
        resolveRunner: () => ({
          async runTestsStreaming() {
            runnerCalls += 1;
            return { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.PASSED };
          },
        }),
        recorder,
      },
    );

    expect(runnerCalls).toBe(0);
    expect(result.exitCode, result.diagnostic).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(result.report).toMatchObject({ terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED, testPaths: [] });
    const { scopeIdentity = "", runToken = "" } = result.report?.locator ?? {};
    const rendered = parseRenderReport(
      (await verifyRenderCommand(verifyRenderOptions(withFileScope(scenario, scopeIdentity), runToken), recorder))
        .output,
    );
    expect(rendered).toMatchObject({ sealed: true, terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED });
    expect(eventsOfType(rendered.events, VERIFY_APPEND_EVENT_TYPE.SCOPE)).toHaveLength(0);
    const manifest: unknown = JSON.parse(
      await fs.readFile(join(exportDir, SHARD_BUNDLE_FILES.MANIFEST), STATE_STORE_TEXT_ENCODING),
    );
    expect(manifest).toMatchObject({ shard: { index: 2, total: 2 }, expectedTestPaths: [] });
  });

  it("transfers N exported shard bundles to a clean checkout at a different root and restores store markers", async () => {
    const fs = createInMemoryStateStoreFileSystem();
    const srcRoot = "/src-checkout-root";
    const dstRoot = "/dst-checkout-root";
    const branch = "shard-scen-branch";
    const mod1 = "spx/scen/tests/one.l1.test.ts";
    const mod2 = "spx/scen/tests/two.l1.test.ts";
    const shards = [
      { index: 1, token: "2026-12-16-000011-scen01", moduleId: mod1 },
      { index: 2, token: "2026-12-16-000012-scen02", moduleId: mod2 },
    ];
    for (const shard of shards) {
      const runPathRes = journalRunFilePath({
        productDir: srcRoot,
        branchSlug: branch,
        type: VERIFY_VERIFICATION_TYPE.TEST,
        runToken: shard.token,
      });
      if (!runPathRes.ok) throw new Error(runPathRes.error);
      const runPath = runPathRes.value;
      await fs.mkdir(dirname(runPath), {
        recursive: true,
      });
      const baseEvent = {
        specversion: "1.0",
        time: "2026-12-16T00:00:01.000Z",
        source: VERIFY_EVENT_SOURCE,
        streamid: shard.token,
        runid: shard.token,
        attempt: 1,
      };
      const events = [
        {
          ...baseEvent,
          id: `scen-${shard.index}-1`,
          seq: 1,
          type: VERIFY_RUN_CONTEXT_EVENT_TYPE,
          data: { [VERIFY_RUN_CONTEXT_EVENT_FIELD.DRIVE_MODE]: VERIFY_DRIVE_MODE.SPX },
        },
        {
          ...baseEvent,
          id: `scen-${shard.index}-2`,
          seq: 2,
          type: VERIFY_APPEND_EVENT_TYPE.SCOPE,
          data: {
            action: VERIFY_LIFECYCLE_ACTION.SCOPE_ADD,
            idempotencyKey: shard.moduleId,
            payload: { moduleId: `${srcRoot}/${shard.moduleId}`, readPaths: [shard.moduleId] },
          },
        },
        {
          ...baseEvent,
          id: `scen-${shard.index}-3`,
          seq: 3,
          type: VERIFY_TERMINAL_EVENT_TYPE,
          data: {
            action: VERIFY_LIFECYCLE_ACTION.FINISH,
            terminalStatus: JOURNAL_RUN_STATE_STATUS.PASSED,
          },
        },
      ];
      await fs.writeFile(runPath, `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);
      await fs.link(runPath, appendableJournalCreationMarkerPath(runPath));
      await fs.writeFile(appendableJournalSealMarkerPath(runPath), APPENDABLE_JOURNAL_SEAL_MARKER_CONTENT);
      await exportShardBundle({
        run: buildRunLocator({
          runToken: shard.token,
          verificationType: VERIFY_VERIFICATION_TYPE.TEST,
          scopeType: VERIFY_SCOPE_TYPE.FILE,
          scopeIdentity: "spx",
          backendIdentity: "scen-backend",
          storageNamespace: branch,
          runTarget: runPath,
        }),
        exportDir: `/scen-export/shard-${shard.index}`,
        shard: { index: shard.index, total: 2 },
        expectedTestPaths: [shard.moduleId],
        fs,
      });
    }

    const imported = await importShardsCommand(
      { dir: "/scen-export", expectShards: 2, operands: [], recursive: false },
      {
        cwd: dstRoot,
        resolveProductDir: async () => ({ productDir: dstRoot, isGitRepo: false }),
        discoverTestFiles: async () => [mod1, mod2],
        fs,
        processEnv: { SPX_VERIFY_BRANCH: branch },
      },
    );
    expect(imported.exitCode).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const dstBranchSlug = await resolveVerificationBranchSlug({
      cwd: dstRoot,
      isGitRepo: false,
      branchOverride: branch,
    });
    const restoredPath = journalRunFilePath({
      productDir: dstRoot,
      branchSlug: dstBranchSlug,
      type: VERIFY_VERIFICATION_TYPE.TEST,
      runToken: shards[0].token,
    });
    expect(restoredPath.ok).toBe(true);
    if (!restoredPath.ok) return;
    await expect(
      fs.readFile(appendableJournalSealMarkerPath(restoredPath.value), STATE_STORE_TEXT_ENCODING),
    ).resolves.toBe(APPENDABLE_JOURNAL_SEAL_MARKER_CONTENT);
    await expect(fs.lstat(appendableJournalCreationMarkerPath(restoredPath.value))).resolves.toBeDefined();
  });
});
