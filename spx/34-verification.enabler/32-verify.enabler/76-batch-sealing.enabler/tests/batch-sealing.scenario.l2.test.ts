import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { VERIFY_BATCH_EXIT_CODE, verifyBatchSealCommand } from "@/commands/verify/batch-seal";
import { VERIFY_CLI_EXIT_CODE, verifyStatusCommand, type VerifyStatusReport } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  BATCH_SEAL_MANIFEST_FIELD,
  BATCH_SEAL_RESULT_STATUS,
  BATCH_SEAL_SCHEMA_VERSION,
  type BatchSealReport,
} from "@/domains/verify/batch-seal";
import { VERIFY_SCOPE_TYPE, VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { defaultStateStoreFileSystem, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { arbitraryDomainLiteral, arbitrarySourceFilePath } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { composeVerifierOperand, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { createInMemoryVerifyRepository, inMemoryRealpath } from "@testing/harnesses/verify/in-memory-repository";
import { samplePayloadFileName } from "@testing/harnesses/verify/payload-run";
import {
  initializeVerifyRepository,
  realVerifyGitDependencies,
  VERIFY_REPOSITORY_TEMP_PREFIX,
} from "@testing/harnesses/verify/repository";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

describe("batch sealing real boundary (L2)", () => {
  it("agrees-with-real-repository: seals the valid file-audit run and isolates the malformed sibling identically in memory and on a real git repository", async () => {
    const filePath = sampleGeneratedValue(arbitrarySourceFilePath());
    const change = sampleGeneratedValue(VERIFY_TEST_GENERATOR.changeIdentity());
    const verifier = composeVerifierOperand(sampleGeneratedValue(VERIFY_TEST_GENERATOR.verifier()));
    const validId = sampleGeneratedValue(VERIFY_TEST_GENERATOR.idempotencyKey());
    const malformedId = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.idempotencyKey().filter((value) => value !== validId),
    );
    const inputText = sampleGeneratedValue(arbitraryDomainLiteral());
    const auditScope = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.AUDIT, filePath),
    );
    const invalidTerminalStatus = sampleGeneratedValue(arbitraryDomainLiteral());
    const manifestName = samplePayloadFileName();
    const manifestJson = JSON.stringify({
      [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
      [BATCH_SEAL_MANIFEST_FIELD.DEFAULTS]: {
        [BATCH_SEAL_MANIFEST_FIELD.CHANGE]: change,
        [BATCH_SEAL_MANIFEST_FIELD.VERIFIER]: verifier,
        [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
      },
      [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [
        {
          [BATCH_SEAL_MANIFEST_FIELD.ID]: validId,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: filePath,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: inputText,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: auditScope }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
        },
        {
          [BATCH_SEAL_MANIFEST_FIELD.ID]: malformedId,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: filePath,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: inputText,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: auditScope }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: invalidTerminalStatus,
        },
      ],
    });
    const discardingSink = { emit: async (): Promise<void> => undefined };

    // 1. In-memory file tree + recording git runner.
    const { repository, fs } = createInMemoryVerifyRepository();
    await fs.mkdir(repository.productDir, { recursive: true });
    repository.commit({ [filePath]: inputText }, "commit audited file");
    await fs.writeFile(join(repository.productDir, manifestName), manifestJson);
    const inMemoryDeps = {
      cwd: repository.productDir,
      git: repository.git,
      processEnv: {},
      fs,
      realpath: inMemoryRealpath,
      readInputSource: async (path: string): Promise<Uint8Array> =>
        new TextEncoder().encode(await fs.readFile(path, STATE_STORE_TEXT_ENCODING)),
      journalBinding: { localSink: discardingSink },
    };
    const inMemoryResult = await verifyBatchSealCommand({ manifest: manifestName }, inMemoryDeps);
    const inMemoryReport = JSON.parse(inMemoryResult.output) as BatchSealReport;
    const inMemorySealed = inMemoryReport.results[0];
    const inMemoryStatus = inMemorySealed?.status === BATCH_SEAL_RESULT_STATUS.SEALED
      ? await verifyStatusCommand(
        {
          verificationType: VERIFY_VERIFICATION_TYPE.AUDIT,
          scopeType: VERIFY_SCOPE_TYPE.FILE,
          scope: filePath,
          run: inMemorySealed.runToken,
        },
        inMemoryDeps,
      )
      : undefined;

    // 2. Real temporary git repository on the real file system.
    const realObservation = await withTempDir(VERIFY_REPOSITORY_TEMP_PREFIX, async (productDir) => {
      await initializeVerifyRepository(productDir, filePath);
      await writeFile(join(productDir, manifestName), manifestJson, STATE_STORE_TEXT_ENCODING);
      const realDeps = {
        cwd: productDir,
        git: realVerifyGitDependencies(),
        processEnv: {},
        fs: defaultStateStoreFileSystem,
        readInputSource: async (path: string): Promise<Uint8Array> => readFile(path),
        journalBinding: { localSink: discardingSink },
      };
      const result = await verifyBatchSealCommand({ manifest: manifestName }, realDeps);
      const report = JSON.parse(result.output) as BatchSealReport;
      const first = report.results[0];
      const status = first?.status === BATCH_SEAL_RESULT_STATUS.SEALED
        ? await verifyStatusCommand(
          {
            verificationType: VERIFY_VERIFICATION_TYPE.AUDIT,
            scopeType: VERIFY_SCOPE_TYPE.FILE,
            scope: filePath,
            run: first.runToken,
          },
          realDeps,
        )
        : undefined;
      return { result, report, status };
    });

    expect(inMemoryResult.exitCode).toBe(VERIFY_BATCH_EXIT_CODE.PARTIAL_FAILURE);
    expect(realObservation.result.exitCode).toBe(VERIFY_BATCH_EXIT_CODE.PARTIAL_FAILURE);
    expect(inMemoryReport.schemaVersion).toBe(BATCH_SEAL_SCHEMA_VERSION);
    expect(realObservation.report.schemaVersion).toBe(BATCH_SEAL_SCHEMA_VERSION);
    expect(inMemoryReport.total).toBe(2);
    expect(realObservation.report.total).toBe(2);
    expect(inMemoryReport.sealed).toBe(1);
    expect(realObservation.report.sealed).toBe(1);
    expect(inMemoryReport.failed).toBe(1);
    expect(realObservation.report.failed).toBe(1);

    const [memFirst, memSecond] = inMemoryReport.results;
    const [realFirst, realSecond] = realObservation.report.results;
    expect(memFirst).toMatchObject({
      index: 0,
      id: validId,
      status: BATCH_SEAL_RESULT_STATUS.SEALED,
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      findingCount: 0,
      resolvedScope: [filePath],
    });
    expect(realFirst).toMatchObject({
      index: 0,
      id: validId,
      status: BATCH_SEAL_RESULT_STATUS.SEALED,
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      findingCount: 0,
      resolvedScope: [filePath],
    });
    expect(memSecond).toMatchObject({
      index: 1,
      id: malformedId,
      status: BATCH_SEAL_RESULT_STATUS.FAILED,
    });
    expect(realSecond).toMatchObject({
      index: 1,
      id: malformedId,
      status: BATCH_SEAL_RESULT_STATUS.FAILED,
    });
    expect(inMemoryStatus?.exitCode).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(realObservation.status?.exitCode).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect((JSON.parse(inMemoryStatus?.output ?? "{}") as VerifyStatusReport).sealed).toBe(true);
    expect((JSON.parse(realObservation.status?.output ?? "{}") as VerifyStatusReport).sealed).toBe(true);
  });
});
