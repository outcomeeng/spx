import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  VERIFY_BATCH_EXIT_CODE,
  verifyBatchSealCommand,
  type VerifyBatchSealLifecycle,
} from "@/commands/verify/batch-seal";
import { verifyChangeRunsCommand } from "@/commands/verify/change-runs";
import {
  VERIFY_CLI_ERROR,
  VERIFY_CLI_EXIT_CODE,
  verifyAppendFindingCommand,
  verifyAppendScopeCommand,
  verifyFinishCommand,
  verifyStartCommand,
  verifyStatusCommand,
  type VerifyStatusReport,
} from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  BATCH_SEAL_ENTRY_ERROR,
  BATCH_SEAL_MANIFEST_FIELD,
  BATCH_SEAL_RESULT_STATUS,
  BATCH_SEAL_SCHEMA_VERSION,
  type BatchSealReport,
} from "@/domains/verify/batch-seal";
import type { VerifyChangeRunsReport } from "@/domains/verify/change-runs";
import { VERIFY_SCOPE_SEPARATOR, VERIFY_SCOPE_TYPE, VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { compareAsciiStrings, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { arbitraryDomainLiteral, arbitrarySourceFilePath } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitraryAuditFindingMissingRequiredField,
  arbitraryAuditScopeMissingRequiredField,
} from "@testing/generators/verify/audit";
import {
  arbitraryBlockedReviewCase,
  composeVerifierOperand,
  VERIFY_TEST_GENERATOR,
} from "@testing/generators/verify/verify";
import { createInMemoryVerifyRepository, inMemoryRealpath } from "@testing/harnesses/verify/in-memory-repository";
import { sampleIdempotencyKey, samplePayloadFileName } from "@testing/harnesses/verify/payload-run";

function encodeText(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function createBatchTestWorld() {
  const { repository, fs } = createInMemoryVerifyRepository();
  const { productDir } = repository;
  await fs.mkdir(productDir, { recursive: true });
  const baseCommit = repository.headCommit();
  const firstFile = sampleGeneratedValue(arbitrarySourceFilePath());
  const secondFile = sampleGeneratedValue(arbitrarySourceFilePath().filter((path) => path !== firstFile));
  const headCommit = repository.commit(
    {
      [firstFile]: sampleGeneratedValue(arbitraryDomainLiteral()),
      [secondFile]: sampleGeneratedValue(arbitraryDomainLiteral()),
    },
    sampleGeneratedValue(arbitraryDomainLiteral()),
  );
  const readInputSource = async (path: string): Promise<Uint8Array> =>
    encodeText(await fs.readFile(path, STATE_STORE_TEXT_ENCODING));
  const discardingSink = { emit: async (): Promise<void> => undefined };
  return {
    productDir,
    repository,
    fs,
    baseCommit,
    headCommit,
    firstFile,
    secondFile,
    deps: {
      cwd: productDir,
      git: repository.git,
      processEnv: {},
      fs,
      realpath: inMemoryRealpath,
      readInputSource,
      journalBinding: { localSink: discardingSink },
    },
  };
}

describe("batch sealing scenarios (L1 in-memory)", () => {
  it("seals-valid-runs-sequentially: seals heterogeneous changeset review and file audits strictly sequentially with concurrency = 1", async () => {
    const world = await createBatchTestWorld();
    const change = sampleGeneratedValue(VERIFY_TEST_GENERATOR.changeIdentity());
    const verifier = composeVerifierOperand(sampleGeneratedValue(VERIFY_TEST_GENERATOR.verifier()));
    const reviewId = sampleIdempotencyKey();
    const auditId = sampleIdempotencyKey();
    const changesetScope = `${world.baseCommit}${VERIFY_SCOPE_SEPARATOR}${world.headCommit}`;

    const reviewScopeUnit = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.judgedScopeUnit(VERIFY_VERIFICATION_TYPE.REVIEW, changesetScope, [
        world.firstFile,
        world.secondFile,
      ]),
    );
    const review = sampleGeneratedValue(arbitraryBlockedReviewCase(change));
    const auditScopeUnit = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.AUDIT, world.firstFile),
    );
    const secondAuditScopeUnit = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.AUDIT, world.secondFile),
    );
    const auditInputText = sampleGeneratedValue(arbitraryDomainLiteral());
    const auditInputFile = samplePayloadFileName();
    await world.fs.writeFile(join(world.productDir, auditInputFile), auditInputText);

    const manifestName = samplePayloadFileName();
    const manifest = {
      [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
      [BATCH_SEAL_MANIFEST_FIELD.DEFAULTS]: {
        [BATCH_SEAL_MANIFEST_FIELD.CHANGE]: change,
        [BATCH_SEAL_MANIFEST_FIELD.VERIFIER]: verifier,
      },
      [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [
        {
          [BATCH_SEAL_MANIFEST_FIELD.ID]: reviewId,
          [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.REVIEW,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.CHANGESET,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: changesetScope,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(VERIFY_TEST_GENERATOR.inputPayload()),
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [reviewScopeUnit, review.payload].map((payload) => ({
            [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: payload,
          })),
          [BATCH_SEAL_MANIFEST_FIELD.FINDINGS]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: review.finding }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.REJECTED,
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_METADATA]: review.terminalMetadata,
        },
        {
          [BATCH_SEAL_MANIFEST_FIELD.ID]: auditId,
          [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: world.firstFile,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: { file: auditInputFile },
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: auditScopeUnit }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
        },
        {
          [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: world.secondFile,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: secondAuditScopeUnit }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
        },
      ],
    };
    await world.fs.writeFile(
      join(world.productDir, manifestName),
      JSON.stringify(manifest),
    );

    let activeCalls = 0;
    let maxConcurrentCalls = 0;
    const callTrace: string[] = [];
    async function track<T>(step: string, action: () => Promise<T>): Promise<T> {
      activeCalls += 1;
      if (activeCalls > maxConcurrentCalls) maxConcurrentCalls = activeCalls;
      callTrace.push(step);
      try {
        return await action();
      } finally {
        activeCalls -= 1;
      }
    }
    const lifecycle: VerifyBatchSealLifecycle = {
      start: (options, deps) => track(`start:${options.verificationType}`, () => verifyStartCommand(options, deps)),
      appendScope: (options, deps) => track(`scope:${options.run}`, () => verifyAppendScopeCommand(options, deps)),
      appendFinding: (options, deps) =>
        track(`finding:${options.run}`, () => verifyAppendFindingCommand(options, deps)),
      finish: (options, deps) => track(`finish:${options.run}`, () => verifyFinishCommand(options, deps)),
    };

    const result = await verifyBatchSealCommand({ manifest: manifestName }, { ...world.deps, lifecycle });

    expect(result.exitCode, result.output).toBe(VERIFY_BATCH_EXIT_CODE.OK);
    expect(result.reportOnStdout).toBe(true);
    expect(maxConcurrentCalls).toBe(1);

    const report = JSON.parse(result.output) as BatchSealReport;
    expect(report.schemaVersion).toBe(BATCH_SEAL_SCHEMA_VERSION);
    expect(report.total).toBe(3);
    expect(report.sealed).toBe(3);
    expect(report.failed).toBe(0);
    expect(report.results).toHaveLength(3);

    const [firstResult, secondResult, thirdResult] = report.results;
    expect(firstResult).toMatchObject({
      index: 0,
      id: reviewId,
      status: BATCH_SEAL_RESULT_STATUS.SEALED,
      terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
      findingCount: 1,
      resolvedScope: [world.firstFile, world.secondFile].sort(compareAsciiStrings),
    });
    expect(secondResult).toMatchObject({
      index: 1,
      id: auditId,
      status: BATCH_SEAL_RESULT_STATUS.SEALED,
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      findingCount: 0,
      resolvedScope: [world.firstFile],
    });
    expect(thirdResult).toMatchObject({
      index: 2,
      id: null,
      status: BATCH_SEAL_RESULT_STATUS.SEALED,
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      findingCount: 0,
      resolvedScope: [world.secondFile],
    });

    if (
      firstResult.status !== BATCH_SEAL_RESULT_STATUS.SEALED
      || secondResult.status !== BATCH_SEAL_RESULT_STATUS.SEALED
      || thirdResult.status !== BATCH_SEAL_RESULT_STATUS.SEALED
    ) {
      throw new Error("expected all three entries to seal");
    }

    // Confirm strict sequential ordering: entry 0 finishes before entry 1 starts, entry 1 finishes before entry 2 starts.
    expect(callTrace).toEqual([
      `start:${VERIFY_VERIFICATION_TYPE.REVIEW}`,
      `scope:${firstResult.runToken}`,
      `scope:${firstResult.runToken}`,
      `finding:${firstResult.runToken}`,
      `finish:${firstResult.runToken}`,
      `start:${VERIFY_VERIFICATION_TYPE.AUDIT}`,
      `scope:${secondResult.runToken}`,
      `finish:${secondResult.runToken}`,
      `start:${VERIFY_VERIFICATION_TYPE.AUDIT}`,
      `scope:${thirdResult.runToken}`,
      `finish:${thirdResult.runToken}`,
    ]);

    // Confirm each sealed run is inspectable through status and list.
    for (
      const [entry, scopeType, scope, verificationType] of [
        [firstResult, VERIFY_SCOPE_TYPE.CHANGESET, changesetScope, VERIFY_VERIFICATION_TYPE.REVIEW],
        [secondResult, VERIFY_SCOPE_TYPE.FILE, world.firstFile, VERIFY_VERIFICATION_TYPE.AUDIT],
        [thirdResult, VERIFY_SCOPE_TYPE.FILE, world.secondFile, VERIFY_VERIFICATION_TYPE.AUDIT],
      ] as const
    ) {
      const status = await verifyStatusCommand(
        { verificationType, scopeType, scope, run: entry.runToken },
        world.deps,
      );
      expect(status.exitCode, status.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      const statusReport = JSON.parse(status.output) as VerifyStatusReport;
      expect(statusReport.sealed).toBe(true);
      expect(statusReport.runToken).toBe(entry.runToken);
    }

    const listed = await verifyChangeRunsCommand({ change }, world.deps);
    expect(listed.exitCode, listed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const listReport = JSON.parse(listed.output) as VerifyChangeRunsReport;
    const listedTokens = Object.values(listReport.runs).flatMap((entries) => entries.map((run) => run.runToken));
    expect(listedTokens).toContain(firstResult.runToken);
    expect(listedTokens).toContain(secondResult.runToken);
    expect(listedTokens).toContain(thirdResult.runToken);
  });

  it("isolates-malformed-entry: seals valid siblings before and after entries failing before start and after start", async () => {
    const world = await createBatchTestWorld();
    const change = sampleGeneratedValue(VERIFY_TEST_GENERATOR.changeIdentity());
    const firstId = sampleIdempotencyKey();
    const badBeforeStartId = sampleIdempotencyKey();
    const badAfterStartId = sampleIdempotencyKey();
    const lastId = sampleIdempotencyKey();
    const invalidTerminalStatus = sampleGeneratedValue(arbitraryDomainLiteral());
    const mismatchDigest = "0".repeat(64);

    const firstScopeUnit = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.AUDIT, world.firstFile),
    );
    const lastScopeUnit = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.AUDIT, world.secondFile),
    );

    const manifestName = samplePayloadFileName();
    const manifest = {
      [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
      [BATCH_SEAL_MANIFEST_FIELD.DEFAULTS]: {
        [BATCH_SEAL_MANIFEST_FIELD.CHANGE]: change,
        [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
      },
      [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [
        {
          [BATCH_SEAL_MANIFEST_FIELD.ID]: firstId,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: world.firstFile,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: firstScopeUnit }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
        },
        {
          [BATCH_SEAL_MANIFEST_FIELD.ID]: badBeforeStartId,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: world.firstFile,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
          [BATCH_SEAL_MANIFEST_FIELD.EXPECT_CONTENT_SHA256]: mismatchDigest,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: firstScopeUnit }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
        },
        {
          [BATCH_SEAL_MANIFEST_FIELD.ID]: badAfterStartId,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: world.secondFile,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: lastScopeUnit }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: invalidTerminalStatus,
        },
        {
          [BATCH_SEAL_MANIFEST_FIELD.ID]: lastId,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: world.secondFile,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: lastScopeUnit }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
        },
      ],
    };
    await world.fs.writeFile(
      join(world.productDir, manifestName),
      JSON.stringify(manifest),
    );

    const result = await verifyBatchSealCommand({ manifest: manifestName }, world.deps);

    expect(result.exitCode, result.output).toBe(VERIFY_BATCH_EXIT_CODE.PARTIAL_FAILURE);
    expect(result.reportOnStdout).toBe(true);

    const report = JSON.parse(result.output) as BatchSealReport;
    expect(report.schemaVersion).toBe(BATCH_SEAL_SCHEMA_VERSION);
    expect(report.total).toBe(4);
    expect(report.sealed).toBe(2);
    expect(report.failed).toBe(2);

    const [firstRes, badBeforeRes, badAfterRes, lastRes] = report.results;
    expect(firstRes.status).toBe(BATCH_SEAL_RESULT_STATUS.SEALED);
    expect(lastRes.status).toBe(BATCH_SEAL_RESULT_STATUS.SEALED);

    expect(badBeforeRes).toMatchObject({
      index: 1,
      id: badBeforeStartId,
      status: BATCH_SEAL_RESULT_STATUS.FAILED,
      runToken: null,
    });
    if (badBeforeRes.status === BATCH_SEAL_RESULT_STATUS.FAILED) {
      expect(badBeforeRes.error).toContain(mismatchDigest);
    }

    expect(badAfterRes).toMatchObject({
      index: 2,
      id: badAfterStartId,
      status: BATCH_SEAL_RESULT_STATUS.FAILED,
    });
    if (badAfterRes.status === BATCH_SEAL_RESULT_STATUS.FAILED) {
      expect(badAfterRes.runToken).not.toBeNull();
      expect(badAfterRes.error).toContain(VERIFY_CLI_ERROR.TERMINAL_STATUS_INVALID);
    }

    // Both valid sibling entries remain sealed and uncorrupted.
    for (
      const [res, scope] of [
        [firstRes, world.firstFile],
        [lastRes, world.secondFile],
      ] as const
    ) {
      if (res.status !== BATCH_SEAL_RESULT_STATUS.SEALED) throw new Error("expected sibling to seal");
      const status = await verifyStatusCommand(
        {
          verificationType: VERIFY_VERIFICATION_TYPE.AUDIT,
          scopeType: VERIFY_SCOPE_TYPE.FILE,
          scope,
          run: res.runToken,
        },
        world.deps,
      );
      expect(status.exitCode, status.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect((JSON.parse(status.output) as VerifyStatusReport).sealed).toBe(true);
    }
  });

  it("isolates-malformed-entry: names the reason of an entry whose scope, evidence payload or input fails, between sealed siblings", async () => {
    const world = await createBatchTestWorld();
    const scopeUnit = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.AUDIT, world.firstFile),
    );
    const malformedScope = sampleGeneratedValue(arbitraryAuditScopeMissingRequiredField());
    const malformedFinding = sampleGeneratedValue(arbitraryAuditFindingMissingRequiredField());
    const valid = {
      [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: world.firstFile,
      [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
      [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: scopeUnit }],
      [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
    };
    const { [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: _scope, ...withoutScope } = valid;
    const failing = [
      { entry: withoutScope, opensRun: false, reasons: [BATCH_SEAL_ENTRY_ERROR.MISSING_SCOPE] },
      {
        entry: {
          ...valid,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: malformedScope.payload }],
        },
        opensRun: true,
        reasons: [VERIFY_CLI_ERROR.SCOPE_INVALID, malformedScope.missingField],
      },
      {
        entry: {
          ...valid,
          [BATCH_SEAL_MANIFEST_FIELD.FINDINGS]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: malformedFinding.payload }],
        },
        opensRun: true,
        reasons: [VERIFY_CLI_ERROR.FINDING_INVALID, malformedFinding.missingField],
      },
      {
        entry: { ...valid, [BATCH_SEAL_MANIFEST_FIELD.INPUT]: { file: samplePayloadFileName() } },
        opensRun: false,
        reasons: [VERIFY_CLI_ERROR.INPUT_READ_FAILED],
      },
    ];
    const manifestName = samplePayloadFileName();
    await world.fs.writeFile(
      join(world.productDir, manifestName),
      JSON.stringify({
        [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
        [BATCH_SEAL_MANIFEST_FIELD.DEFAULTS]: {
          [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
        },
        [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [valid, ...failing.map(({ entry }) => entry), valid],
      }),
    );

    const result = await verifyBatchSealCommand({ manifest: manifestName }, world.deps);

    expect(result.exitCode, result.output).toBe(VERIFY_BATCH_EXIT_CODE.PARTIAL_FAILURE);
    const report = JSON.parse(result.output) as BatchSealReport;
    expect(report.sealed).toBe(2);
    expect(report.failed).toBe(failing.length);
    expect(report.results.at(0)?.status).toBe(BATCH_SEAL_RESULT_STATUS.SEALED);
    expect(report.results.at(-1)?.status).toBe(BATCH_SEAL_RESULT_STATUS.SEALED);
    for (const [position, { opensRun, reasons }] of failing.entries()) {
      const index = position + 1;
      const entry = report.results[index];
      if (entry.status !== BATCH_SEAL_RESULT_STATUS.FAILED) throw new Error(`expected entry ${index} to fail`);
      expect(entry.index).toBe(index);
      expect(entry.runToken !== null, entry.error).toBe(opensRun);
      for (const reason of reasons) expect(entry.error).toContain(reason);
    }
  });
});
