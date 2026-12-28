import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  VERIFY_BATCH_EXIT_CODE,
  verifyBatchSealCommand,
  type VerifyBatchSealLifecycle,
} from "@/commands/verify/batch-seal";
import { VERIFY_CLI_EXIT_CODE, type VerifyCliDeps } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  BATCH_SEAL_IDEMPOTENCY_PREFIX,
  BATCH_SEAL_MANIFEST_FIELD,
  BATCH_SEAL_RESULT_STATUS,
  BATCH_SEAL_SCHEMA_VERSION,
  BATCH_SEAL_SOURCE_KIND,
  type BatchSealReport,
  deriveBatchEvidenceIdempotencyKey,
  normalizeBatchRunEntry,
} from "@/domains/verify/batch-seal";
import {
  VERIFY_CONTENT_ERROR,
  VERIFY_EXPECTATIONS_FIELD,
  VERIFY_EXPECTATIONS_SCHEMA_VERSION,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { CONTENT_NORMALIZATION } from "@/lib/verification-input";
import { arbitraryDomainLiteral, arbitrarySourceFilePath } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";
import { composeVerifierOperand, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { createInMemoryVerifyRepository, inMemoryRealpath } from "@testing/harnesses/verify/in-memory-repository";
import { samplePayloadFileName } from "@testing/harnesses/verify/payload-run";

describe("manifest-defaults-and-sources mapping (L1 in-memory)", () => {
  it("inherits-defaults and overrides-defaults: inherits omitted fields and prefers explicit entry fields", () => {
    const defaultChange = sampleGeneratedValue(VERIFY_TEST_GENERATOR.changeIdentity());
    const explicitChange = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.changeIdentity().filter((value) => value !== defaultChange),
    );
    const defaultVerifier = composeVerifierOperand(sampleGeneratedValue(VERIFY_TEST_GENERATOR.verifier()));
    const explicitVerifier = composeVerifierOperand(sampleGeneratedValue(VERIFY_TEST_GENERATOR.verifier()));
    const scope = sampleGeneratedValue(arbitrarySourceFilePath());
    const input = sampleGeneratedValue(arbitraryDomainLiteral());

    const defaults = {
      change: defaultChange,
      verifier: defaultVerifier,
      verificationType: VERIFY_VERIFICATION_TYPE.AUDIT,
      scopeType: VERIFY_SCOPE_TYPE.FILE,
    };

    const inherited = normalizeBatchRunEntry(
      {
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scope,
        [BATCH_SEAL_MANIFEST_FIELD.INPUT]: input,
        [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
      },
      0,
      defaults,
    );
    expect(inherited.ok).toBe(true);
    if (inherited.ok) {
      expect(inherited.value.change).toBe(defaultChange);
      expect(inherited.value.verifier).toBe(defaultVerifier);
      expect(inherited.value.verificationType).toBe(VERIFY_VERIFICATION_TYPE.AUDIT);
      expect(inherited.value.scopeType).toBe(VERIFY_SCOPE_TYPE.FILE);
    }

    const overridden = normalizeBatchRunEntry(
      {
        [BATCH_SEAL_MANIFEST_FIELD.CHANGE]: explicitChange,
        [BATCH_SEAL_MANIFEST_FIELD.VERIFIER]: explicitVerifier,
        [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.REVIEW,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.CHANGESET,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scope,
        [BATCH_SEAL_MANIFEST_FIELD.INPUT]: input,
        [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
      },
      1,
      defaults,
    );
    expect(overridden.ok).toBe(true);
    if (overridden.ok) {
      expect(overridden.value.change).toBe(explicitChange);
      expect(overridden.value.verifier).toBe(explicitVerifier);
      expect(overridden.value.verificationType).toBe(VERIFY_VERIFICATION_TYPE.REVIEW);
      expect(overridden.value.scopeType).toBe(VERIFY_SCOPE_TYPE.CHANGESET);
    }
  });

  it("default-normalization-gated: forwards defaults.contentNormalization only when expectContentSha256 is present", () => {
    const scope = sampleGeneratedValue(arbitrarySourceFilePath());
    const input = sampleGeneratedValue(arbitraryDomainLiteral());
    const digest = "a".repeat(64);
    const defaults = {
      verificationType: VERIFY_VERIFICATION_TYPE.AUDIT,
      scopeType: VERIFY_SCOPE_TYPE.FILE,
      contentNormalization: CONTENT_NORMALIZATION.UTF8_UNIVERSAL_NEWLINES,
    };

    const withDigest = normalizeBatchRunEntry(
      {
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scope,
        [BATCH_SEAL_MANIFEST_FIELD.INPUT]: input,
        [BATCH_SEAL_MANIFEST_FIELD.EXPECT_CONTENT_SHA256]: digest,
        [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
      },
      0,
      defaults,
    );
    expect(withDigest.ok).toBe(true);
    if (withDigest.ok) {
      expect(withDigest.value.contentNormalization).toBe(CONTENT_NORMALIZATION.UTF8_UNIVERSAL_NEWLINES);
    }

    const withoutDigest = normalizeBatchRunEntry(
      {
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scope,
        [BATCH_SEAL_MANIFEST_FIELD.INPUT]: input,
        [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
      },
      1,
      defaults,
    );
    expect(withoutDigest.ok).toBe(true);
    if (withoutDigest.ok) {
      expect(withoutDigest.value.contentNormalization).toBeUndefined();
    }
  });

  it("explicit-normalization-kept: forwards explicit entry contentNormalization without expectContentSha256 so start rejects with NORMALIZATION_WITHOUT_DIGEST", async () => {
    const { repository, fs } = createInMemoryVerifyRepository();
    const { productDir } = repository;
    await fs.mkdir(productDir, { recursive: true });
    const filePath = sampleGeneratedValue(arbitrarySourceFilePath());
    repository.commit({ [filePath]: sampleGeneratedValue(arbitraryDomainLiteral()) }, "add file");

    const normalized = normalizeBatchRunEntry(
      {
        [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: filePath,
        [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
        [BATCH_SEAL_MANIFEST_FIELD.CONTENT_NORMALIZATION]: CONTENT_NORMALIZATION.UTF8_UNIVERSAL_NEWLINES,
        [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
      },
      0,
      {},
    );
    expect(normalized.ok).toBe(true);
    if (normalized.ok) {
      expect(normalized.value.contentNormalization).toBe(CONTENT_NORMALIZATION.UTF8_UNIVERSAL_NEWLINES);
    }

    const manifestName = samplePayloadFileName();
    const manifest = {
      [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
      [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [
        {
          [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: filePath,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
          [BATCH_SEAL_MANIFEST_FIELD.CONTENT_NORMALIZATION]: CONTENT_NORMALIZATION.UTF8_UNIVERSAL_NEWLINES,
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
        },
      ],
    };
    await fs.writeFile(join(productDir, manifestName), JSON.stringify(manifest));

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

    expect(result.exitCode).toBe(VERIFY_BATCH_EXIT_CODE.PARTIAL_FAILURE);
    const report = JSON.parse(result.output) as BatchSealReport;
    const [entry] = report.results;
    expect(entry.status).toBe(BATCH_SEAL_RESULT_STATUS.FAILED);
    if (entry.status === BATCH_SEAL_RESULT_STATUS.FAILED) {
      expect(entry.runToken).toBeNull();
      expect(entry.error).toContain(VERIFY_CONTENT_ERROR.NORMALIZATION_WITHOUT_DIGEST);
    }
  });

  it("inline-input-source: passes inline string verbatim and serializes non-{file} objects and arrays with JSON.stringify", () => {
    const scope = sampleGeneratedValue(arbitrarySourceFilePath());
    const markdownText = `# ${sampleGeneratedValue(arbitraryDomainLiteral())}\n`;
    const objectPayload = { file: sampleGeneratedValue(arbitrarySourceFilePath()), extra: true };
    const arrayPayload = [sampleGeneratedValue(arbitraryDomainLiteral())];

    const baseEntry = {
      [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
      [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
      [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scope,
      [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
    };

    const fromString = normalizeBatchRunEntry({ ...baseEntry, [BATCH_SEAL_MANIFEST_FIELD.INPUT]: markdownText }, 0, {});
    const fromObject = normalizeBatchRunEntry(
      { ...baseEntry, [BATCH_SEAL_MANIFEST_FIELD.INPUT]: objectPayload },
      1,
      {},
    );
    const fromArray = normalizeBatchRunEntry({ ...baseEntry, [BATCH_SEAL_MANIFEST_FIELD.INPUT]: arrayPayload }, 2, {});

    expect(fromString.ok && fromString.value.input).toEqual({
      kind: BATCH_SEAL_SOURCE_KIND.INLINE_TEXT,
      text: markdownText,
    });
    expect(fromObject.ok && fromObject.value.input).toEqual({
      kind: BATCH_SEAL_SOURCE_KIND.INLINE_TEXT,
      text: JSON.stringify(objectPayload),
    });
    expect(fromArray.ok && fromArray.value.input).toEqual({
      kind: BATCH_SEAL_SOURCE_KIND.INLINE_TEXT,
      text: JSON.stringify(arrayPayload),
    });
  });

  it("inline-evidence-sources and file-sources: resolves inline JSON strings, plain objects, and strict { file } references", async () => {
    const scope = sampleGeneratedValue(arbitrarySourceFilePath());
    const expectationsObj = { [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION };
    const scopeUnit = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.AUDIT, scope),
    );
    const finding = sampleGeneratedValue(REVIEW_TEST_GENERATOR.finding());
    const metadata = sampleGeneratedValue(REVIEW_TEST_GENERATOR.anyTerminalMetadata());

    const inlineEntry = normalizeBatchRunEntry(
      {
        [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.REVIEW,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scope,
        [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
        [BATCH_SEAL_MANIFEST_FIELD.EXPECTATIONS]: expectationsObj,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: JSON.stringify(scopeUnit) }],
        [BATCH_SEAL_MANIFEST_FIELD.FINDINGS]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: finding }],
        [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.REJECTED,
        [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_METADATA]: metadata,
      },
      0,
      {},
    );
    expect(inlineEntry.ok).toBe(true);
    if (inlineEntry.ok) {
      expect(inlineEntry.value.expectations).toEqual({
        kind: BATCH_SEAL_SOURCE_KIND.INLINE_TEXT,
        text: JSON.stringify(expectationsObj),
      });
      expect(inlineEntry.value.scopes[0]?.payload).toEqual({
        kind: BATCH_SEAL_SOURCE_KIND.INLINE_TEXT,
        text: JSON.stringify(scopeUnit),
      });
      expect(inlineEntry.value.findings[0]?.payload).toEqual({
        kind: BATCH_SEAL_SOURCE_KIND.INLINE_TEXT,
        text: JSON.stringify(finding),
      });
      expect(inlineEntry.value.terminalMetadata).toEqual({
        kind: BATCH_SEAL_SOURCE_KIND.INLINE_TEXT,
        text: JSON.stringify(metadata),
      });
    }

    const inputPath = samplePayloadFileName();
    const expectationsPath = samplePayloadFileName();
    const scopePath = samplePayloadFileName();
    const findingPath = samplePayloadFileName();
    const metadataPath = samplePayloadFileName();

    const fileEntry = normalizeBatchRunEntry(
      {
        [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.REVIEW,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scope,
        [BATCH_SEAL_MANIFEST_FIELD.INPUT]: { file: inputPath },
        [BATCH_SEAL_MANIFEST_FIELD.EXPECTATIONS]: { file: expectationsPath },
        [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: { file: scopePath } }],
        [BATCH_SEAL_MANIFEST_FIELD.FINDINGS]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: { file: findingPath } }],
        [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.REJECTED,
        [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_METADATA]: { file: metadataPath },
      },
      0,
      {},
    );
    expect(fileEntry.ok).toBe(true);
    if (fileEntry.ok) {
      expect(fileEntry.value.input).toEqual({ kind: BATCH_SEAL_SOURCE_KIND.FILE, path: inputPath });
      expect(fileEntry.value.expectations).toEqual({ kind: BATCH_SEAL_SOURCE_KIND.FILE, path: expectationsPath });
      expect(fileEntry.value.scopes[0]?.payload).toEqual({ kind: BATCH_SEAL_SOURCE_KIND.FILE, path: scopePath });
      expect(fileEntry.value.findings[0]?.payload).toEqual({ kind: BATCH_SEAL_SOURCE_KIND.FILE, path: findingPath });
      expect(fileEntry.value.terminalMetadata).toEqual({ kind: BATCH_SEAL_SOURCE_KIND.FILE, path: metadataPath });
    }

    // End-to-end file-backed resolution against an in-memory file tree relative to invocation directory.
    const { repository, fs } = createInMemoryVerifyRepository();
    const { productDir } = repository;
    await fs.mkdir(productDir, { recursive: true });
    repository.commit(
      { [scope]: sampleGeneratedValue(arbitraryDomainLiteral()) },
      sampleGeneratedValue(arbitraryDomainLiteral()),
    );
    const auditScope = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.AUDIT, scope),
    );
    await fs.writeFile(
      join(productDir, inputPath),
      sampleGeneratedValue(arbitraryDomainLiteral()),
    );
    await fs.writeFile(join(productDir, scopePath), JSON.stringify(auditScope));
    const manifestName = samplePayloadFileName();
    await fs.writeFile(
      join(productDir, manifestName),
      JSON.stringify({
        [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
        [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [
          {
            [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
            [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
            [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scope,
            [BATCH_SEAL_MANIFEST_FIELD.INPUT]: { file: inputPath },
            [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: { file: scopePath } }],
            [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
          },
        ],
      }),
    );
    const sealed = await verifyBatchSealCommand(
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
    expect(sealed.exitCode, sealed.output).toBe(VERIFY_BATCH_EXIT_CODE.OK);
  });

  it("file-sources: hands every field of an entry, and the content of every file it names, to the lifecycle handlers", async () => {
    const { repository, fs } = createInMemoryVerifyRepository();
    const { productDir } = repository;
    await fs.mkdir(productDir, { recursive: true });
    const stageFile = async (): Promise<{ readonly path: string; readonly content: string }> => {
      const path = samplePayloadFileName();
      const content = `${sampleGeneratedValue(arbitraryDomainLiteral())} ${path}`;
      await fs.writeFile(join(productDir, path), content);
      return { path, content };
    };
    const input = await stageFile();
    const expectations = await stageFile();
    const scopePayload = await stageFile();
    const findingPayload = await stageFile();
    const metadata = await stageFile();
    const base = sampleGeneratedValue(VERIFY_TEST_GENERATOR.changesetRange());
    const selector = {
      verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
      scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
      scope: `${base.base}${VERIFY_SCOPE_SEPARATOR}${base.head}`,
    };
    const change = sampleGeneratedValue(VERIFY_TEST_GENERATOR.changeIdentity());
    const verifier = composeVerifierOperand(sampleGeneratedValue(VERIFY_TEST_GENERATOR.verifier()));
    const expectContentSha256 = "a".repeat(64);
    const contentNormalization = CONTENT_NORMALIZATION.UTF8_UNIVERSAL_NEWLINES;
    const [scopeKey, findingKey, run] = [samplePayloadFileName(), samplePayloadFileName(), samplePayloadFileName()];
    const manifestName = samplePayloadFileName();
    await fs.writeFile(
      join(productDir, manifestName),
      JSON.stringify({
        [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
        [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [{
          [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: selector.verificationType,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: selector.scopeType,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: selector.scope,
          [BATCH_SEAL_MANIFEST_FIELD.CHANGE]: change,
          [BATCH_SEAL_MANIFEST_FIELD.VERIFIER]: verifier,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: { file: input.path },
          [BATCH_SEAL_MANIFEST_FIELD.EXPECT_CONTENT_SHA256]: expectContentSha256,
          [BATCH_SEAL_MANIFEST_FIELD.CONTENT_NORMALIZATION]: contentNormalization,
          [BATCH_SEAL_MANIFEST_FIELD.EXPECTATIONS]: { file: expectations.path },
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{
            [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: { file: scopePayload.path },
            [BATCH_SEAL_MANIFEST_FIELD.IDEMPOTENCY_KEY]: scopeKey,
          }],
          [BATCH_SEAL_MANIFEST_FIELD.FINDINGS]: [{
            [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: { file: findingPayload.path },
            [BATCH_SEAL_MANIFEST_FIELD.IDEMPOTENCY_KEY]: findingKey,
          }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.REJECTED,
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_METADATA]: { file: metadata.path },
        }],
      }),
    );
    const received: unknown[] = [];
    const inputOf = async (deps: VerifyCliDeps, source = ""): Promise<string> =>
      new TextDecoder().decode(await deps.readInputSource(source));
    const payloadOf = async (deps: VerifyCliDeps, source = ""): Promise<string | undefined> =>
      deps.readPayloadSource?.(source);
    const lifecycle: VerifyBatchSealLifecycle = {
      start: async (options, deps) => {
        received.push({
          options,
          input: await inputOf(deps, options.input),
          expectations: await inputOf(deps, options.expectations),
        });
        return { exitCode: VERIFY_CLI_EXIT_CODE.OK, output: JSON.stringify({ runToken: run, resolvedScope: [] }) };
      },
      appendScope: async (options, deps) => {
        received.push({ options, payload: await payloadOf(deps, options.payload) });
        return { exitCode: VERIFY_CLI_EXIT_CODE.OK, output: "" };
      },
      appendFinding: async (options, deps) => {
        received.push({ options, payload: await payloadOf(deps, options.payload) });
        return { exitCode: VERIFY_CLI_EXIT_CODE.OK, output: "" };
      },
      finish: async (options, deps) => {
        received.push({ options, payload: await payloadOf(deps, options.terminalMetadata) });
        return { exitCode: VERIFY_CLI_EXIT_CODE.OK, output: JSON.stringify({ findingCount: 1 }) };
      },
    };

    const result = await verifyBatchSealCommand(
      { manifest: manifestName },
      {
        cwd: productDir,
        git: repository.git,
        processEnv: {},
        fs,
        realpath: inMemoryRealpath,
        readInputSource: async (path) => new TextEncoder().encode(await fs.readFile(path, STATE_STORE_TEXT_ENCODING)),
        lifecycle,
      },
    );

    expect(result.exitCode, result.output).toBe(VERIFY_BATCH_EXIT_CODE.OK);
    expect(received).toEqual([
      {
        options: {
          ...selector,
          change,
          verifier,
          input: input.path,
          expectContentSha256,
          contentNormalization,
          expectations: expectations.path,
        },
        input: input.content,
        expectations: expectations.content,
      },
      {
        options: { ...selector, run, payload: scopePayload.path, idempotencyKey: scopeKey },
        payload: scopePayload.content,
      },
      {
        options: { ...selector, run, payload: findingPayload.path, idempotencyKey: findingKey },
        payload: findingPayload.content,
      },
      {
        options: {
          ...selector,
          run,
          terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
          terminalMetadata: metadata.path,
        },
        payload: metadata.content,
      },
    ]);
  });

  it("omitted-optional-evidence and omitted-entry-keys: defaults scopes/findings to [], id to null, and derives deterministic keys", () => {
    const scope = sampleGeneratedValue(arbitrarySourceFilePath());
    const scopeUnit = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.AUDIT, scope),
    );
    const finding = sampleGeneratedValue(REVIEW_TEST_GENERATOR.finding());
    const explicitKey = sampleGeneratedValue(VERIFY_TEST_GENERATOR.idempotencyKey());

    const minimal = normalizeBatchRunEntry(
      {
        [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scope,
        [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
        [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
      },
      2,
      {},
    );
    expect(minimal.ok).toBe(true);
    if (minimal.ok) {
      expect(minimal.value.id).toBeNull();
      expect(minimal.value.scopes).toEqual([]);
      expect(minimal.value.findings).toEqual([]);
    }

    const withEvidence = normalizeBatchRunEntry(
      {
        [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.REVIEW,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scope,
        [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
        [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [
          { [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: scopeUnit },
          { [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: scopeUnit, [BATCH_SEAL_MANIFEST_FIELD.IDEMPOTENCY_KEY]: explicitKey },
        ],
        [BATCH_SEAL_MANIFEST_FIELD.FINDINGS]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: finding }],
        [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.REJECTED,
      },
      3,
      {},
    );
    expect(withEvidence.ok).toBe(true);
    if (withEvidence.ok) {
      expect(withEvidence.value.scopes[0]?.idempotencyKey).toBe(
        deriveBatchEvidenceIdempotencyKey(BATCH_SEAL_IDEMPOTENCY_PREFIX.SCOPE, 3, 0),
      );
      expect(withEvidence.value.scopes[0]?.idempotencyKey).toBe(`${BATCH_SEAL_IDEMPOTENCY_PREFIX.SCOPE}-3-0`);
      expect(withEvidence.value.scopes[1]?.idempotencyKey).toBe(explicitKey);
      expect(withEvidence.value.findings[0]?.idempotencyKey).toBe(
        deriveBatchEvidenceIdempotencyKey(BATCH_SEAL_IDEMPOTENCY_PREFIX.FINDING, 3, 0),
      );
      expect(withEvidence.value.findings[0]?.idempotencyKey).toBe(`${BATCH_SEAL_IDEMPOTENCY_PREFIX.FINDING}-3-0`);
    }
  });
});
