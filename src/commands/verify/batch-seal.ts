import { resolve } from "node:path";

import {
  VERIFY_CLI_EXIT_CODE,
  type VerifyAppendCliOptions,
  verifyAppendFindingCommand,
  verifyAppendScopeCommand,
  type VerifyCliDeps,
  type VerifyFinishCliOptions,
  verifyFinishCommand,
  type VerifyFinishCommandResult,
  type VerifyFinishReport,
  type VerifyStartCliOptions,
  verifyStartCommand,
  type VerifyStartReport,
} from "@/commands/verify/cli";
import type { CliCommandResult } from "@/config/types";
import {
  BATCH_SEAL_RESULT_STATUS,
  BATCH_SEAL_SOURCE_KIND,
  type BatchContentSource,
  type BatchManifestDefaults,
  type BatchSealEntryResult,
  buildBatchSealReport,
  normalizeBatchRunEntry,
  type NormalizedBatchRunEntry,
  parseBatchManifestEnvelope,
} from "@/domains/verify/batch-seal";
import { VERIFY_INPUT_SOURCE } from "@/domains/verify/verify";
import { CONFIG_PROCESS_CWD } from "@/lib/config/cwd";
import { toMessage } from "@/lib/error-message";
import { STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";

/** Exit codes returned by `spx verification run batch`. */
export const VERIFY_BATCH_EXIT_CODE = {
  OK: VERIFY_CLI_EXIT_CODE.OK,
  PARTIAL_FAILURE: VERIFY_CLI_EXIT_CODE.ERROR,
  PREFLIGHT_ERROR: VERIFY_CLI_EXIT_CODE.CHECK_UNAVAILABLE,
} as const;

/** Pre-flight diagnostic headlines for `spx verification run batch` (exit code 2). */
export const VERIFY_BATCH_ERROR = {
  MANIFEST_REQUIRED: "spx verification run batch requires --manifest <file|stdin>",
  MANIFEST_READ_FAILED: "spx verification run batch could not read the batch manifest",
  ENVELOPE_INVALID: "spx verification run batch rejected the batch manifest",
} as const;

const BATCH_INLINE_SOURCE = {
  INPUT: "inline:input",
  EXPECTATIONS: "inline:expectations",
  SCOPE_PAYLOAD: "inline:scope-payload",
  FINDING_PAYLOAD: "inline:finding-payload",
  TERMINAL_METADATA: "inline:terminal-metadata",
} as const;

/** CLI options accepted by `spx verification run batch`. */
export interface VerifyBatchSealCliOptions {
  readonly manifest: string;
}

/** Existing single-run lifecycle handlers delegated to sequentially by batch sealing. */
export interface VerifyBatchSealLifecycle {
  readonly start: (options: VerifyStartCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>;
  readonly appendScope: (options: VerifyAppendCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>;
  readonly appendFinding: (options: VerifyAppendCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>;
  readonly finish: (options: VerifyFinishCliOptions, deps: VerifyCliDeps) => Promise<VerifyFinishCommandResult>;
}

const DEFAULT_BATCH_LIFECYCLE: VerifyBatchSealLifecycle = {
  start: verifyStartCommand,
  appendScope: verifyAppendScopeCommand,
  appendFinding: verifyAppendFindingCommand,
  finish: verifyFinishCommand,
};

/** Injected dependencies for `verifyBatchSealCommand`. */
export interface VerifyBatchSealDeps extends VerifyCliDeps {
  readonly lifecycle?: VerifyBatchSealLifecycle;
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder(STATE_STORE_TEXT_ENCODING, { ignoreBOM: true }).decode(bytes);
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function preflightErrorResult(message: string): CliCommandResult {
  return {
    exitCode: VERIFY_BATCH_EXIT_CODE.PREFLIGHT_ERROR,
    output: message,
  };
}

function resolveInvocationSource(source: string, effectiveCwd: string): string {
  return source === VERIFY_INPUT_SOURCE.STDIN ? source : resolve(effectiveCwd, source);
}

async function readContentSourceBytes(
  source: BatchContentSource,
  effectiveCwd: string,
  deps: VerifyCliDeps,
): Promise<Uint8Array> {
  if (source.kind === BATCH_SEAL_SOURCE_KIND.INLINE_TEXT) {
    return encodeUtf8(source.text);
  }
  return deps.readInputSource(resolve(effectiveCwd, source.path));
}

async function readContentSourceText(
  source: BatchContentSource,
  effectiveCwd: string,
  deps: VerifyCliDeps,
): Promise<string> {
  if (source.kind === BATCH_SEAL_SOURCE_KIND.INLINE_TEXT) {
    return source.text;
  }
  return decodeUtf8(await deps.readInputSource(resolve(effectiveCwd, source.path)));
}

function sourceLabelFor(source: BatchContentSource, inlineLabel: string): string {
  return source.kind === BATCH_SEAL_SOURCE_KIND.FILE ? source.path : inlineLabel;
}

function buildBatchEntryStart(
  entry: NormalizedBatchRunEntry,
  effectiveCwd: string,
  deps: VerifyCliDeps,
): { readonly options: VerifyStartCliOptions; readonly deps: VerifyCliDeps } {
  const inputSource = sourceLabelFor(entry.input, BATCH_INLINE_SOURCE.INPUT);
  const expectationsSource = entry.expectations === undefined
    ? undefined
    : sourceLabelFor(entry.expectations, BATCH_INLINE_SOURCE.EXPECTATIONS);

  const startDeps: VerifyCliDeps = {
    ...deps,
    cwd: effectiveCwd,
    readInputSource: async (requestedSource: string): Promise<Uint8Array> => {
      if (requestedSource === inputSource) {
        return readContentSourceBytes(entry.input, effectiveCwd, deps);
      }
      if (entry.expectations !== undefined && requestedSource === expectationsSource) {
        return readContentSourceBytes(entry.expectations, effectiveCwd, deps);
      }
      return deps.readInputSource(resolveInvocationSource(requestedSource, effectiveCwd));
    },
  };

  const options: VerifyStartCliOptions = {
    verificationType: entry.verificationType,
    scopeType: entry.scopeType,
    scope: entry.scope,
    input: inputSource,
    ...(entry.change === undefined ? {} : { change: entry.change }),
    ...(entry.verifier === undefined ? {} : { verifier: entry.verifier }),
    ...(entry.expectContentSha256 === undefined ? {} : { expectContentSha256: entry.expectContentSha256 }),
    ...(entry.contentNormalization === undefined ? {} : { contentNormalization: entry.contentNormalization }),
    ...(expectationsSource === undefined ? {} : { expectations: expectationsSource }),
  };

  return { options, deps: startDeps };
}

async function appendBatchEvidenceList(
  entry: NormalizedBatchRunEntry,
  runToken: string,
  items: NormalizedBatchRunEntry["scopes"],
  inlineLabel: string,
  append: (options: VerifyAppendCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>,
  effectiveCwd: string,
  deps: VerifyCliDeps,
): Promise<string | undefined> {
  for (const item of items) {
    const payloadSource = sourceLabelFor(item.payload, inlineLabel);
    const itemDeps: VerifyCliDeps = {
      ...deps,
      cwd: effectiveCwd,
      readPayloadSource: async (): Promise<string> => readContentSourceText(item.payload, effectiveCwd, deps),
    };
    const appended = await append(
      {
        verificationType: entry.verificationType,
        scopeType: entry.scopeType,
        scope: entry.scope,
        run: runToken,
        payload: payloadSource,
        idempotencyKey: item.idempotencyKey,
      },
      itemDeps,
    );
    if (appended.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
      return appended.output;
    }
  }
  return undefined;
}

async function finishBatchEntry(
  entry: NormalizedBatchRunEntry,
  runToken: string,
  resolvedScope: readonly string[],
  effectiveCwd: string,
  deps: VerifyCliDeps,
  lifecycle: VerifyBatchSealLifecycle,
): Promise<BatchSealEntryResult> {
  const { terminalMetadata } = entry;
  const metadataSource = terminalMetadata === undefined
    ? undefined
    : sourceLabelFor(terminalMetadata, BATCH_INLINE_SOURCE.TERMINAL_METADATA);
  const finishDeps: VerifyCliDeps = {
    ...deps,
    cwd: effectiveCwd,
    ...(terminalMetadata === undefined
      ? {}
      : {
        readPayloadSource: async (): Promise<string> => readContentSourceText(terminalMetadata, effectiveCwd, deps),
      }),
  };
  const finished = await lifecycle.finish(
    {
      verificationType: entry.verificationType,
      scopeType: entry.scopeType,
      scope: entry.scope,
      run: runToken,
      terminalStatus: entry.terminalStatus,
      ...(metadataSource === undefined ? {} : { terminalMetadata: metadataSource }),
    },
    finishDeps,
  );
  if (finished.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    return {
      index: entry.index,
      id: entry.id,
      status: BATCH_SEAL_RESULT_STATUS.FAILED,
      runToken,
      error: finished.output,
    };
  }

  const finishReport = JSON.parse(finished.output) as VerifyFinishReport;
  return {
    index: entry.index,
    id: entry.id,
    status: BATCH_SEAL_RESULT_STATUS.SEALED,
    runToken,
    terminalStatus: finishReport.terminalStatus ?? entry.terminalStatus,
    findingCount: finishReport.findingCount,
    resolvedScope,
  };
}

async function executeNormalizedBatchEntry(
  entry: NormalizedBatchRunEntry,
  effectiveCwd: string,
  deps: VerifyCliDeps,
  lifecycle: VerifyBatchSealLifecycle,
): Promise<BatchSealEntryResult> {
  let openedRunToken: string | null = null;
  try {
    const startCall = buildBatchEntryStart(entry, effectiveCwd, deps);
    const started = await lifecycle.start(startCall.options, startCall.deps);
    if (started.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
      return {
        index: entry.index,
        id: entry.id,
        status: BATCH_SEAL_RESULT_STATUS.FAILED,
        runToken: null,
        error: started.output,
      };
    }

    const { runToken, resolvedScope } = JSON.parse(started.output) as VerifyStartReport;
    openedRunToken = runToken;

    const scopeError = await appendBatchEvidenceList(
      entry,
      runToken,
      entry.scopes,
      BATCH_INLINE_SOURCE.SCOPE_PAYLOAD,
      lifecycle.appendScope,
      effectiveCwd,
      deps,
    );
    if (scopeError !== undefined) {
      return {
        index: entry.index,
        id: entry.id,
        status: BATCH_SEAL_RESULT_STATUS.FAILED,
        runToken,
        error: scopeError,
      };
    }

    const findingError = await appendBatchEvidenceList(
      entry,
      runToken,
      entry.findings,
      BATCH_INLINE_SOURCE.FINDING_PAYLOAD,
      lifecycle.appendFinding,
      effectiveCwd,
      deps,
    );
    if (findingError !== undefined) {
      return {
        index: entry.index,
        id: entry.id,
        status: BATCH_SEAL_RESULT_STATUS.FAILED,
        runToken,
        error: findingError,
      };
    }

    return await finishBatchEntry(entry, runToken, resolvedScope, effectiveCwd, deps, lifecycle);
  } catch (error) {
    return {
      index: entry.index,
      id: entry.id,
      status: BATCH_SEAL_RESULT_STATUS.FAILED,
      runToken: openedRunToken,
      error: toMessage(error),
    };
  }
}

async function executeRawBatchEntry(
  rawEntry: unknown,
  index: number,
  defaults: BatchManifestDefaults,
  effectiveCwd: string,
  deps: VerifyCliDeps,
  lifecycle: VerifyBatchSealLifecycle,
): Promise<BatchSealEntryResult> {
  const normalized = normalizeBatchRunEntry(rawEntry, index, defaults);
  if (!normalized.ok) {
    return {
      index,
      id: normalized.error.id,
      status: BATCH_SEAL_RESULT_STATUS.FAILED,
      runToken: null,
      error: normalized.error.error,
    };
  }
  return executeNormalizedBatchEntry(normalized.value, effectiveCwd, deps, lifecycle);
}

/**
 * Execute a structured JSON batch manifest strictly sequentially (`concurrency = 1`) in-process,
 * delegating every valid run through the existing verification-run lifecycle handlers without
 * spawning child processes and isolating any failing entry from its siblings.
 */
export async function verifyBatchSealCommand(
  options: VerifyBatchSealCliOptions,
  deps: VerifyBatchSealDeps,
): Promise<CliCommandResult> {
  if (options.manifest.trim().length === 0) {
    return preflightErrorResult(VERIFY_BATCH_ERROR.MANIFEST_REQUIRED);
  }
  const effectiveCwd = deps.cwd ?? CONFIG_PROCESS_CWD.read();
  let manifestText: string;
  try {
    const manifestBytes = await deps.readInputSource(resolveInvocationSource(options.manifest, effectiveCwd));
    manifestText = decodeUtf8(manifestBytes);
  } catch (error) {
    return preflightErrorResult(`${VERIFY_BATCH_ERROR.MANIFEST_READ_FAILED}: ${toMessage(error)}`);
  }

  const envelope = parseBatchManifestEnvelope(manifestText);
  if (!envelope.ok) {
    return preflightErrorResult(`${VERIFY_BATCH_ERROR.ENVELOPE_INVALID}: ${envelope.error}`);
  }

  const lifecycle = deps.lifecycle ?? DEFAULT_BATCH_LIFECYCLE;
  const results: BatchSealEntryResult[] = [];
  for (let index = 0; index < envelope.value.runs.length; index += 1) {
    results.push(
      await executeRawBatchEntry(
        envelope.value.runs[index],
        index,
        envelope.value.defaults,
        effectiveCwd,
        deps,
        lifecycle,
      ),
    );
  }

  const report = buildBatchSealReport(results);
  return {
    exitCode: report.failed === 0 ? VERIFY_BATCH_EXIT_CODE.OK : VERIFY_BATCH_EXIT_CODE.PARTIAL_FAILURE,
    output: JSON.stringify(report),
    reportOnStdout: true,
  };
}
