import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  exportShardBundle,
  IMPORT_SHARDS_ERROR,
  importShardsCommand,
  RECORDER_OPERATION_ERROR,
  sha256Hex,
  SHARD_BUNDLE_FILES,
  SHARD_BUNDLE_SCHEMA_VERSION,
} from "@/commands/verification-exec";
import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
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
import { GIT_HEAD_SHA_ARGS } from "@/lib/git/root";
import {
  compareAsciiStrings,
  resolveVerificationBranchSlug,
  runFileName,
  STATE_STORE_TEXT_ENCODING,
  type StateStoreFileSystem,
} from "@/lib/state-store";
import { JOURNAL_RUN_TERMINAL_STATUS } from "@/test/languages/types";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { JOURNAL_REPORTER_TEST_GENERATOR } from "@testing/generators/testing/journal-reporter";
import { assertProperty, PROPERTY_LEVEL } from "@testing/harnesses/property/property";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import {
  eventsOfType,
  gatedOutDescriptor,
  nonStreamingDescriptor,
  observeDriveModeAroundSeal,
  observeExecutorRun,
  observeOverlappingAppends,
  observeRecorderLifecycleFailures,
  observeRegistryResolution,
  observeRejectedAppendAmongQueued,
  observeRunnerFailure,
  observeRunnerFailureWithSealFailure,
  observeTestRunnerFold,
  observeUnsupportedTypeExecution,
  streamingDescriptorYielding,
  unresolvedRunnerDescriptor,
} from "@testing/harnesses/verification-exec/harness";

describe("spx-driven verification executor compliance", () => {
  it("records scope, finding, and terminal evidence only through the verify recorder lifecycle", async () => {
    const observation = await observeExecutorRun({
      scopeUnits: [sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.scopeUnit())],
      findings: [sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.finding())],
      invocation: { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.FAILED },
    });

    expect(observation.result.executed).toBe(true);
    expect(observation.recorderCalls).toEqual({
      open: 1,
      scope: observation.outcome.scopeUnits.length,
      finding: observation.outcome.findings.length,
      finish: 1,
    });
    const events = observation.report?.events ?? [];
    const evidenceEvents = [
      ...eventsOfType(events, VERIFY_APPEND_EVENT_TYPE.SCOPE),
      ...eventsOfType(events, VERIFY_APPEND_EVENT_TYPE.FINDING),
      ...eventsOfType(events, VERIFY_TERMINAL_EVENT_TYPE),
      ...eventsOfType(events, VERIFY_RUN_CONTEXT_EVENT_TYPE),
    ];
    expect(evidenceEvents.length).toBeGreaterThan(0);
    for (const event of evidenceEvents) expect(event.source).toBe(VERIFY_EVENT_SOURCE);
  });

  it("opens the run in spx drive mode so an unsealed run advertises no caller evidence-append action", async () => {
    const observation = await observeDriveModeAroundSeal({
      scopeUnits: [sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.scopeUnit())],
      findings: [sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.finding())],
      invocation: { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.FAILED },
    });

    expect(observation.unsealedDriveMode).toBe(VERIFY_DRIVE_MODE.SPX);
    expect(observation.unsealedNextActions).not.toContain(VERIFY_LIFECYCLE_ACTION.SCOPE_ADD);
    expect(observation.unsealedNextActions).not.toContain(VERIFY_LIFECYCLE_ACTION.FINDING_ADD);
    expect(observation.unsealedNextActions).toContain(VERIFY_LIFECYCLE_ACTION.FINISH);
    expect(observation.sealedDriveMode).toBe(VERIFY_DRIVE_MODE.SPX);
  });

  it("reaches the test type's runner through the testing registry, naming no language", async () => {
    const observation = await observeRegistryResolution();

    expect(observation.testRunnerResolved).toBe(true);
    expect(observation.auditRunnerResolved).toBe(false);
    expect(observation.receivedUnits).toEqual([observation.streamedUnit]);
    expect(observation.invocation).toEqual({ invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.PASSED });
  });

  it("opens no run when the verification type resolves to no runner", async () => {
    const observation = await observeUnsupportedTypeExecution();

    expect(observation.result).toEqual({ executed: false });
    expect(observation.recorderCalls).toEqual({ open: 0, scope: 0, finding: 0, finish: 0 });
  });

  it("raises rather than swallows a non-OK recorder command for open, scope, finding, and finish", async () => {
    const thunks = await observeRecorderLifecycleFailures();

    await expect(thunks.openMalformedScope()).rejects.toThrow(RECORDER_OPERATION_ERROR.OPEN_FAILED);
    await expect(thunks.appendScopeToMissingRun()).rejects.toThrow(RECORDER_OPERATION_ERROR.SCOPE_FAILED);
    await expect(thunks.appendFindingToMissingRun()).rejects.toThrow(RECORDER_OPERATION_ERROR.FINDING_FAILED);
    await expect(thunks.finishMissingRun()).rejects.toThrow(RECORDER_OPERATION_ERROR.FINISH_FAILED);
  });

  it("gates the run out when every registry language is non-streaming or gated out", async () => {
    await expect(observeTestRunnerFold([nonStreamingDescriptor(), gatedOutDescriptor()])).resolves.toEqual({
      invoked: false,
    });
  });

  it("reports the unresolved runner when a present language has none and no language streamed, and interrupts when another language streamed", async () => {
    const productDir = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest()).productDir;

    await expect(observeTestRunnerFold([gatedOutDescriptor(), unresolvedRunnerDescriptor(productDir)])).resolves
      .toEqual({ invoked: false, unresolvedRunner: { productDir } });
    for (const streamedStatus of Object.values(JOURNAL_RUN_TERMINAL_STATUS)) {
      await expect(observeTestRunnerFold([
        streamingDescriptorYielding(streamedStatus),
        unresolvedRunnerDescriptor(productDir),
      ])).resolves.toEqual({ invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.INTERRUPTED });
    }
  });

  it("seals an unresolved-runner outcome interrupted and names the product directory searched, unlike a gated-out run", async () => {
    const productDir = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest()).productDir;
    const observation = await observeExecutorRun({
      scopeUnits: [],
      findings: [],
      invocation: { invoked: false, unresolvedRunner: { productDir } },
    });

    expect(observation.result.executed).toBe(true);
    if (!observation.result.executed) return;
    expect(observation.result.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.INTERRUPTED);
    expect(observation.result.unresolvedRunner).toEqual({ productDir });
    expect(observation.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.INTERRUPTED);
    expect(observation.report?.sealed).toBe(true);
    expect(eventsOfType(observation.report?.events ?? [], VERIFY_APPEND_EVENT_TYPE.SCOPE)).toHaveLength(0);
  });

  it("records two separator-straddling findings distinctly rather than collapsing them onto one key", async () => {
    const [first, second] = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.collidingFindingPair());
    const observation = await observeExecutorRun({
      scopeUnits: [],
      findings: [first, second],
      invocation: { invoked: true, terminalStatus: JOURNAL_RUN_TERMINAL_STATUS.FAILED },
    });

    expect(observation.result.executed).toBe(true);
    expect(first).not.toEqual(second);
    expect(eventsOfType(observation.report?.events ?? [], VERIFY_APPEND_EVENT_TYPE.FINDING)).toHaveLength(
      observation.outcome.findings.length,
    );
  });

  it("serializes overlapping runner appends so each reaches the recorder alone, in arrival order, and none is lost", async () => {
    await assertProperty(
      JOURNAL_REPORTER_TEST_GENERATOR.appendMix(),
      async (mix) => {
        const observation = await observeOverlappingAppends(mix);
        expect(observation.peakInFlight).toBe(1);
        expect(observation.received).toEqual(observation.fired);
        expect(observation.result.executed).toBe(true);
        expect(observation.report?.sealed).toBe(true);
        expect(observation.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.FAILED);
        const events = observation.report?.events ?? [];
        expect(eventsOfType(events, VERIFY_APPEND_EVENT_TYPE.SCOPE)).toHaveLength(mix.units.length);
        expect(eventsOfType(events, VERIFY_APPEND_EVENT_TYPE.FINDING)).toHaveLength(mix.findings.length);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("rejects only the append the recorder refused while the appends queued behind it still reach the recorder", async () => {
    await assertProperty(
      JOURNAL_REPORTER_TEST_GENERATOR.appendMix(),
      async (mix) => {
        const observation = await observeRejectedAppendAmongQueued(mix);
        const [first, ...later] = observation.rejections;
        expect(first).toBe(observation.failure);
        for (const rejection of later) expect(rejection).toBeUndefined();
        expect(observation.received).toEqual(observation.fired.slice(1));
        const events = observation.report?.events ?? [];
        expect(eventsOfType(events, VERIFY_APPEND_EVENT_TYPE.SCOPE)).toHaveLength(mix.units.length - 1);
        expect(eventsOfType(events, VERIFY_APPEND_EVENT_TYPE.FINDING)).toHaveLength(mix.findings.length);
      },
      { level: PROPERTY_LEVEL.L1 },
    );
  });

  it("finishes the opened run interrupted when the runner fails, before surfacing the failure", async () => {
    const observation = await observeRunnerFailure();

    expect(observation.rejection).toBe(observation.failure);
    expect(observation.opened).toBeDefined();
    expect(observation.report?.sealed).toBe(true);
    expect(observation.report?.terminalStatus).toBe(JOURNAL_RUN_STATE_STATUS.INTERRUPTED);
  });

  it("surfaces the runner failure rather than the finish failure when the best-effort seal also fails", async () => {
    const observation = await observeRunnerFailureWithSealFailure();

    expect(observation.rejection).toBe(observation.runnerFailure);
    expect(observation.rejection).not.toBe(observation.finishFailure);
  });

  const TEST_PRODUCT_DIR = "/shard-bundle-product";
  const TEST_BRANCH = "shard-bundle-branch";
  const TEST_HEAD = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";
  const SHARD_1_MOD = "spx/compliance-shard/tests/a.l1.test.ts";
  const SHARD_2_MOD = "spx/compliance-shard/tests/b.l1.test.ts";
  const EXTRA_MOD = "spx/compliance-shard/tests/c.l1.test.ts";
  const DESCENDANT_MOD = "spx/compliance-shard/descendant/tests/d.l1.test.ts";
  const UTF8 = STATE_STORE_TEXT_ENCODING;

  async function seedExportedShards(
    fs: StateStoreFileSystem,
    options: {
      readonly terminalStatus?: string;
      readonly headCommit?: string;
      readonly secondShardModules?: readonly string[];
    } = {},
  ): Promise<void> {
    const productDir = TEST_PRODUCT_DIR;
    const branchSlug = TEST_BRANCH;
    const headCommit = options.headCommit ?? TEST_HEAD;
    const terminalStatus = options.terminalStatus ?? JOURNAL_RUN_STATE_STATUS.PASSED;
    const shards = [
      { index: 1, token: "2026-12-16-000001-shard01", modules: [SHARD_1_MOD] },
      { index: 2, token: "2026-12-16-000002-shard02", modules: options.secondShardModules ?? [SHARD_2_MOD] },
    ];
    for (const shard of shards) {
      const runPathRes = journalRunFilePath({
        productDir,
        branchSlug,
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
        time: "2026-12-16T00:00:00.000Z",
        source: VERIFY_EVENT_SOURCE,
        streamid: shard.token,
        runid: shard.token,
        attempt: 1,
      };
      const events = [
        {
          ...baseEvent,
          id: `evt-${shard.index}-1`,
          seq: 1,
          type: VERIFY_RUN_CONTEXT_EVENT_TYPE,
          data: {
            [VERIFY_RUN_CONTEXT_EVENT_FIELD.DRIVE_MODE]: VERIFY_DRIVE_MODE.SPX,
            [VERIFY_RUN_CONTEXT_EVENT_FIELD.HEAD_COMMIT]: headCommit,
          },
        },
        ...shard.modules.map((moduleId, idx) => ({
          ...baseEvent,
          id: `evt-${shard.index}-${idx + 2}`,
          seq: idx + 2,
          type: VERIFY_APPEND_EVENT_TYPE.SCOPE,
          data: {
            action: VERIFY_LIFECYCLE_ACTION.SCOPE_ADD,
            idempotencyKey: moduleId,
            payload: { moduleId, readPaths: [moduleId] },
          },
        })),
        {
          ...baseEvent,
          id: `evt-${shard.index}-${shard.modules.length + 2}`,
          seq: shard.modules.length + 2,
          type: VERIFY_TERMINAL_EVENT_TYPE,
          data: {
            action: VERIFY_LIFECYCLE_ACTION.FINISH,
            terminalStatus,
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
          backendIdentity: "in-memory-backend",
          storageNamespace: branchSlug,
          runTarget: runPath,
        }),
        exportDir: `/export/shard-${shard.index}`,
        shard: { index: shard.index, total: 2 },
        expectedTestPaths: shard.modules,
        fs,
      });
    }
  }

  it("exports strictly non-hidden bundle files and imports shards into a clean checkout store", async () => {
    const fs = createInMemoryStateStoreFileSystem();
    await seedExportedShards(fs);

    const shard1Entries = await fs.readdir("/export/shard-1", { withFileTypes: true });
    expect(shard1Entries.map((e) => e.name).sort(compareAsciiStrings)).toEqual([
      SHARD_BUNDLE_FILES.CREATED_MARKER,
      SHARD_BUNDLE_FILES.MANIFEST,
      "run-2026-12-16-000001-shard01.jsonl",
      SHARD_BUNDLE_FILES.SEALED_MARKER,
    ]);
    expect(shard1Entries.some((e) => e.name.startsWith("."))).toBe(false);

    const importFs = createInMemoryStateStoreFileSystem();
    for (const dir of ["/export/shard-1", "/export/shard-2"]) {
      await importFs.mkdir(dir, { recursive: true });
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        await importFs.writeFile(join(dir, entry.name), await fs.readFile(join(dir, entry.name), UTF8));
      }
    }

    const result = await importShardsCommand(
      { dir: "/export", expectShards: 2, operands: [], recursive: false },
      {
        cwd: "/clean-checkout",
        resolveProductDir: async () => ({ productDir: "/clean-checkout", isGitRepo: false }),
        discoverTestFiles: async () => [SHARD_1_MOD, SHARD_2_MOD],
        fs: importFs,
        processEnv: { SPX_VERIFY_BRANCH: TEST_BRANCH },
      },
    );

    expect(result.exitCode).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(result.report?.restoredCount).toBe(2);
    const expectedBranchSlug = await resolveVerificationBranchSlug({
      cwd: "/clean-checkout",
      isGitRepo: false,
      branchOverride: TEST_BRANCH,
    });
    const restoredRunPath = journalRunFilePath({
      productDir: "/clean-checkout",
      branchSlug: expectedBranchSlug,
      type: VERIFY_VERIFICATION_TYPE.TEST,
      runToken: "2026-12-16-000001-shard01",
    });
    expect(restoredRunPath.ok).toBe(true);
    if (!restoredRunPath.ok) return;
    await expect(importFs.readFile(appendableJournalSealMarkerPath(restoredRunPath.value), UTF8)).resolves.toBe(
      APPENDABLE_JOURNAL_SEAL_MARKER_CONTENT,
    );
    await expect(importFs.lstat(appendableJournalCreationMarkerPath(restoredRunPath.value))).resolves.toBeDefined();
  });

  /** Imports the two exported shards into a checkout that stands on `head`, or outside Git without one. */
  async function importInto(
    fs: StateStoreFileSystem,
    checkout: {
      readonly head?: string;
      readonly discovered?: readonly string[];
      readonly operands?: readonly string[];
      readonly recursive?: boolean;
    },
  ) {
    const { head } = checkout;
    return importShardsCommand(
      {
        dir: "/export",
        expectShards: 2,
        operands: checkout.operands ?? [],
        recursive: checkout.recursive ?? false,
      },
      {
        cwd: "/clean",
        resolveProductDir: async () => ({ productDir: "/clean", isGitRepo: head !== undefined }),
        discoverTestFiles: async () => checkout.discovered ?? [SHARD_1_MOD, SHARD_2_MOD],
        fs,
        git: {
          execa: async (_command, args) =>
            head !== undefined && args.join() === GIT_HEAD_SHA_ARGS.join()
              ? { exitCode: 0, stdout: head, stderr: "" }
              : { exitCode: 1, stdout: "", stderr: "" },
        },
        processEnv: { SPX_VERIFY_BRANCH: TEST_BRANCH },
      },
    );
  }

  it("imports bundles of the checkout's own head commit and refuses a bundle of another one as stale", async () => {
    const otherHead = [...TEST_HEAD].reverse().join("");
    const ownFs = createInMemoryStateStoreFileSystem();
    await seedExportedShards(ownFs);
    const staleFs = createInMemoryStateStoreFileSystem();
    await seedExportedShards(staleFs, { headCommit: otherHead });

    const own = await importInto(ownFs, { head: TEST_HEAD });
    const stale = await importInto(staleFs, { head: TEST_HEAD });

    expect(own.exitCode, own.diagnostic).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(stale.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(stale.diagnostic).toContain(IMPORT_SHARDS_ERROR.STALE_HEAD_COMMIT);
  });

  it("refuses a bundle without scope evidence for a partition that holds tests", async () => {
    const fs = createInMemoryStateStoreFileSystem();
    await seedExportedShards(fs, { secondShardModules: [] });

    const result = await importInto(fs, {});

    expect(result.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(result.diagnostic).toContain(IMPORT_SHARDS_ERROR.EMPTY_NONEMPTY_PARTITION);
  });

  it("refuses a bundle whose run recorded a module outside the expected scope", async () => {
    const fs = createInMemoryStateStoreFileSystem();
    await seedExportedShards(fs, { secondShardModules: [SHARD_2_MOD, EXTRA_MOD] });

    const result = await importInto(fs, {});

    expect(result.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(result.diagnostic).toContain(IMPORT_SHARDS_ERROR.SCOPE_MISMATCH);
  });

  it("writes a manifest naming the exported run, its shard, its expected tests and the digest of its journal", async () => {
    const runToken = "2026-12-16-000002-shard02";
    const bundle = "/export/shard-2";
    const fs = createInMemoryStateStoreFileSystem();
    await seedExportedShards(fs);

    const manifest: unknown = JSON.parse(await fs.readFile(join(bundle, SHARD_BUNDLE_FILES.MANIFEST), UTF8));

    expect(manifest).toMatchObject({
      schemaVersion: SHARD_BUNDLE_SCHEMA_VERSION,
      runToken,
      headCommit: TEST_HEAD,
      branchSlug: TEST_BRANCH,
      shard: { index: 2, total: 2 },
      expectedTestPaths: [SHARD_2_MOD],
      sealed: true,
      sha256: sha256Hex(await fs.readFile(join(bundle, runFileName(runToken)), UTF8)),
    });
  });

  it("expects the tests its path operands select, and those of descendant nodes only with recursive", async () => {
    const node = dirname(dirname(SHARD_1_MOD));
    const discovered = [SHARD_1_MOD, SHARD_2_MOD, DESCENDANT_MOD];
    const fs = createInMemoryStateStoreFileSystem();
    await seedExportedShards(fs);

    const ownTests = await importInto(fs, { discovered, operands: [node] });
    const wholeSubtree = await importInto(fs, { discovered, operands: [node], recursive: true });

    expect(ownTests.exitCode, ownTests.diagnostic).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(ownTests.report?.expectedModuleCount).toBe(discovered.length - 1);
    expect(wholeSubtree.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(wholeSubtree.diagnostic).toContain(IMPORT_SHARDS_ERROR.SCOPE_MISMATCH);
  });

  it("rejects missing markers, unsealed manifest, sha256 mismatch, truncated jsonl, non-passed status, duplicate shards, and subset coverage", async () => {
    const discovered = [SHARD_1_MOD, SHARD_2_MOD];
    const runImport = (fs: StateStoreFileSystem, overrideDiscovered = discovered) =>
      importShardsCommand(
        { dir: "/export", expectShards: 2, operands: [], recursive: false },
        {
          cwd: "/clean",
          resolveProductDir: async () => ({ productDir: "/clean", isGitRepo: false }),
          discoverTestFiles: async () => overrideDiscovered,
          fs,
          processEnv: { SPX_VERIFY_BRANCH: TEST_BRANCH },
        },
      );

    // Missing sealed.marker
    {
      const fs = createInMemoryStateStoreFileSystem();
      await seedExportedShards(fs);
      await fs.rm("/export/shard-1/sealed.marker");
      expect((await runImport(fs)).exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    }

    // Missing created.marker
    {
      const fs = createInMemoryStateStoreFileSystem();
      await seedExportedShards(fs);
      await fs.rm("/export/shard-2/created.marker");
      expect((await runImport(fs)).exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    }

    // Missing sealed: true
    {
      const fs = createInMemoryStateStoreFileSystem();
      await seedExportedShards(fs);
      const manifest = JSON.parse(await fs.readFile("/export/shard-1/manifest.json", UTF8)) as Record<
        string,
        unknown
      >;
      delete manifest.sealed;
      await fs.writeFile("/export/shard-1/manifest.json", JSON.stringify(manifest));
      expect((await runImport(fs)).exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    }

    // SHA-256 mismatch
    {
      const fs = createInMemoryStateStoreFileSystem();
      await seedExportedShards(fs);
      const manifest = JSON.parse(await fs.readFile("/export/shard-1/manifest.json", UTF8)) as Record<
        string,
        unknown
      >;
      manifest.sha256 = "0".repeat(64);
      await fs.writeFile("/export/shard-1/manifest.json", JSON.stringify(manifest));
      expect((await runImport(fs)).exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    }

    // Truncated JSONL (with matching sha256)
    {
      const fs = createInMemoryStateStoreFileSystem();
      await seedExportedShards(fs);
      const truncated = "{bad-json\n";
      await fs.writeFile(`/export/shard-1/${runFileName("2026-12-16-000001-shard01")}`, truncated);
      const manifest = JSON.parse(await fs.readFile("/export/shard-1/manifest.json", UTF8)) as Record<
        string,
        unknown
      >;
      manifest.sha256 = sha256Hex(truncated);
      await fs.writeFile("/export/shard-1/manifest.json", JSON.stringify(manifest));
      expect((await runImport(fs)).exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    }

    // Non-passed terminal status
    {
      const fs = createInMemoryStateStoreFileSystem();
      await seedExportedShards(fs, { terminalStatus: JOURNAL_RUN_STATE_STATUS.FAILED });
      expect((await runImport(fs)).exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    }

    // Duplicate shard index (both shard-1 and shard-2 claim index 1)
    {
      const fs = createInMemoryStateStoreFileSystem();
      await seedExportedShards(fs);
      const manifest = JSON.parse(await fs.readFile("/export/shard-2/manifest.json", UTF8)) as Record<
        string,
        unknown
      >;
      manifest.shard = { index: 1, total: 2 };
      await fs.writeFile("/export/shard-2/manifest.json", JSON.stringify(manifest));
      expect((await runImport(fs)).exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    }

    // Subset coverage (checkout has an extra test file not in the 2 shards)
    {
      const fs = createInMemoryStateStoreFileSystem();
      await seedExportedShards(fs);
      expect((await runImport(fs, [...discovered, EXTRA_MOD])).exitCode).toBe(
        VERIFY_CLI_EXIT_CODE.ERROR,
      );
    }
  });
});
