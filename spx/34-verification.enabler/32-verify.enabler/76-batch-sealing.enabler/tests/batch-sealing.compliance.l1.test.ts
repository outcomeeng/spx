import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { VERIFY_BATCH_ERROR, VERIFY_BATCH_EXIT_CODE, verifyBatchSealCommand } from "@/commands/verify/batch-seal";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  BATCH_SEAL_ENVELOPE_ERROR,
  BATCH_SEAL_MANIFEST_FIELD,
  BATCH_SEAL_SCHEMA_VERSION,
} from "@/domains/verify/batch-seal";
import { VERIFY_SCOPE_TYPE, VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { STATE_STORE_SCOPE_PATH, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { arbitraryDomainLiteral, arbitrarySourceFilePath } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { createInMemoryVerifyRepository, inMemoryRealpath } from "@testing/harnesses/verify/in-memory-repository";
import { samplePayloadFileName } from "@testing/harnesses/verify/payload-run";

describe("batch sealing pre-flight envelope compliance (L1 in-memory)", () => {
  it("preflight-envelope-rejection: rejects malformed JSON, invalid schemaVersion, missing/empty runs, invalid defaults, duplicate entry ids, and unreadable manifest before opening any run", async () => {
    const duplicateId = sampleGeneratedValue(VERIFY_TEST_GENERATOR.idempotencyKey());
    const filePath = sampleGeneratedValue(arbitrarySourceFilePath());
    const validEntry = {
      [BATCH_SEAL_MANIFEST_FIELD.ID]: duplicateId,
      [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
      [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
      [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: filePath,
      [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
      [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
    };

    const cases: readonly { readonly name: string; readonly content: string; readonly expectedToken: string }[] = [
      {
        name: "malformed JSON",
        content: "{ not-valid-json",
        expectedToken: BATCH_SEAL_ENVELOPE_ERROR.MALFORMED_JSON,
      },
      {
        name: "missing schemaVersion",
        content: JSON.stringify({ [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [validEntry] }),
        expectedToken: BATCH_SEAL_ENVELOPE_ERROR.INVALID_SCHEMA_VERSION,
      },
      {
        name: "unsupported schemaVersion",
        content: JSON.stringify({
          [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION + 1,
          [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [validEntry],
        }),
        expectedToken: BATCH_SEAL_ENVELOPE_ERROR.INVALID_SCHEMA_VERSION,
      },
      {
        name: "missing runs array",
        content: JSON.stringify({ [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION }),
        expectedToken: BATCH_SEAL_ENVELOPE_ERROR.RUNS_REQUIRED,
      },
      {
        name: "empty runs array",
        content: JSON.stringify({
          [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
          [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [],
        }),
        expectedToken: BATCH_SEAL_ENVELOPE_ERROR.RUNS_REQUIRED,
      },
      {
        name: "invalid defaults non-object",
        content: JSON.stringify({
          [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
          [BATCH_SEAL_MANIFEST_FIELD.DEFAULTS]: [],
          [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [validEntry],
        }),
        expectedToken: BATCH_SEAL_ENVELOPE_ERROR.INVALID_DEFAULTS,
      },
      {
        name: "invalid defaults unknown key",
        content: JSON.stringify({
          [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
          [BATCH_SEAL_MANIFEST_FIELD.DEFAULTS]: { [sampleGeneratedValue(arbitraryDomainLiteral())]: "x" },
          [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [validEntry],
        }),
        expectedToken: BATCH_SEAL_ENVELOPE_ERROR.UNKNOWN_DEFAULT_FIELD,
      },
      {
        name: "duplicate non-empty entry id",
        content: JSON.stringify({
          [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
          [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [validEntry, validEntry],
        }),
        expectedToken: duplicateId,
      },
    ];

    for (const testCase of cases) {
      const { repository, fs } = createInMemoryVerifyRepository();
      const { productDir } = repository;
      await fs.mkdir(productDir, { recursive: true });
      const manifestName = samplePayloadFileName();
      await fs.writeFile(join(productDir, manifestName), testCase.content);

      const result = await verifyBatchSealCommand(
        { manifest: manifestName },
        {
          cwd: productDir,
          git: repository.git,
          processEnv: {},
          fs,
          realpath: inMemoryRealpath,
          readInputSource: async (path) => new TextEncoder().encode(await fs.readFile(path, STATE_STORE_TEXT_ENCODING)),
          journalBinding: { localSink: { emit: async () => undefined } },
        },
      );

      expect(result.exitCode, testCase.name).toBe(VERIFY_BATCH_EXIT_CODE.PREFLIGHT_ERROR);
      expect(result.reportOnStdout, testCase.name).toBeUndefined();
      expect(result.output, testCase.name).toContain(VERIFY_BATCH_ERROR.ENVELOPE_INVALID);
      expect(result.output, testCase.name).toContain(testCase.expectedToken);

      // Zero runs opened in storage: `.spx` directory was never created.
      const entries = await fs.readdir(productDir, { withFileTypes: true });
      expect(entries.map((entry) => entry.name), testCase.name).not.toContain(STATE_STORE_SCOPE_PATH.SPX_DIR);
    }

    // Missing/unreadable manifest file also rejects pre-flight with exit 2 and zero runs opened.
    const { repository, fs } = createInMemoryVerifyRepository();
    const { productDir } = repository;
    await fs.mkdir(productDir, { recursive: true });
    const missingManifest = samplePayloadFileName();
    const missingResult = await verifyBatchSealCommand(
      { manifest: missingManifest },
      {
        cwd: productDir,
        git: repository.git,
        processEnv: {},
        fs,
        realpath: inMemoryRealpath,
        readInputSource: async (path) => new TextEncoder().encode(await fs.readFile(path, STATE_STORE_TEXT_ENCODING)),
        journalBinding: { localSink: { emit: async () => undefined } },
      },
    );
    expect(missingResult.exitCode).toBe(VERIFY_BATCH_EXIT_CODE.PREFLIGHT_ERROR);
    expect(missingResult.reportOnStdout).toBeUndefined();
    expect(missingResult.output).toContain(VERIFY_BATCH_ERROR.MANIFEST_READ_FAILED);
    const entries = await fs.readdir(productDir, { withFileTypes: true });
    expect(entries.map((entry) => entry.name)).not.toContain(STATE_STORE_SCOPE_PATH.SPX_DIR);
  });
});
