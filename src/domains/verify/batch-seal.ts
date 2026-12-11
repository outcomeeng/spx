import type { Result } from "@/config/types";
import type { JsonValue } from "@/lib/agent-run-journal";

/** The manifest schema version currently accepted by native batch sealing. */
export const BATCH_SEAL_SCHEMA_VERSION = 1 as const;

/** Per-entry outcome status recorded in the structured batch report. */
export const BATCH_SEAL_RESULT_STATUS = {
  SEALED: "sealed",
  FAILED: "failed",
} as const;

export type BatchSealResultStatus = (typeof BATCH_SEAL_RESULT_STATUS)[keyof typeof BATCH_SEAL_RESULT_STATUS];

/** Whether a batch entry content source holds inline UTF-8 text or a file path reference. */
export const BATCH_SEAL_SOURCE_KIND = {
  INLINE_TEXT: "inline-text",
  FILE: "file",
} as const;

export type BatchSealSourceKind = (typeof BATCH_SEAL_SOURCE_KIND)[keyof typeof BATCH_SEAL_SOURCE_KIND];

/** The sole own key recognized as a file-backed content reference (`{ "file": "<path>" }`). */
export const BATCH_SEAL_FILE_REFERENCE_KEY = "file" as const;

/** Deterministic idempotency-key prefixes derived when an evidence item omits `idempotencyKey`. */
export const BATCH_SEAL_IDEMPOTENCY_PREFIX = {
  SCOPE: "batch-scope",
  FINDING: "batch-finding",
} as const;

/** JSON field names of the batch manifest envelope, entries, and report. */
export const BATCH_SEAL_MANIFEST_FIELD = {
  SCHEMA_VERSION: "schemaVersion",
  DEFAULTS: "defaults",
  RUNS: "runs",
  ID: "id",
  VERIFICATION_TYPE: "verificationType",
  SCOPE_TYPE: "scopeType",
  SCOPE: "scope",
  CHANGE: "change",
  VERIFIER: "verifier",
  INPUT: "input",
  EXPECT_CONTENT_SHA256: "expectContentSha256",
  CONTENT_NORMALIZATION: "contentNormalization",
  EXPECTATIONS: "expectations",
  SCOPES: "scopes",
  FINDINGS: "findings",
  TERMINAL_STATUS: "terminalStatus",
  TERMINAL_METADATA: "terminalMetadata",
  PAYLOAD: "payload",
  IDEMPOTENCY_KEY: "idempotencyKey",
} as const;

/** Shared default keys admitted inside the top-level `defaults` object. */
export const BATCH_SEAL_DEFAULT_FIELDS = [
  BATCH_SEAL_MANIFEST_FIELD.CHANGE,
  BATCH_SEAL_MANIFEST_FIELD.VERIFIER,
  BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE,
  BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE,
  BATCH_SEAL_MANIFEST_FIELD.CONTENT_NORMALIZATION,
] as const;

const ALLOWED_DEFAULT_KEYS: ReadonlySet<string> = new Set(BATCH_SEAL_DEFAULT_FIELDS);

/** Diagnostics returned for pre-flight manifest envelope rejections (exit code 2, zero runs opened). */
export const BATCH_SEAL_ENVELOPE_ERROR = {
  MALFORMED_JSON: "batch manifest is not valid JSON",
  NOT_OBJECT: "batch manifest must be a JSON object",
  INVALID_SCHEMA_VERSION: `batch manifest must declare schemaVersion ${BATCH_SEAL_SCHEMA_VERSION}`,
  INVALID_DEFAULTS: "batch manifest defaults must be a JSON object of non-empty string values",
  UNKNOWN_DEFAULT_FIELD: "batch manifest defaults contains an unsupported field",
  RUNS_REQUIRED: "batch manifest must declare a non-empty runs array",
  DUPLICATE_ENTRY_ID: "batch manifest contains a duplicate entry id",
} as const;

/** Diagnostics returned for isolated per-entry normalization rejections. */
export const BATCH_SEAL_ENTRY_ERROR = {
  NOT_OBJECT: "run entry must be a JSON object",
  INVALID_ID: "entry id must be a non-empty string when provided",
  MISSING_VERIFICATION_TYPE: "entry must specify a non-empty verificationType (directly or via defaults)",
  MISSING_SCOPE_TYPE: "entry must specify a non-empty scopeType (directly or via defaults)",
  MISSING_SCOPE: "entry must specify a non-empty scope",
  INVALID_OPTIONAL_STRING: "optional string field must be a string when provided",
  MISSING_INPUT: "entry must specify input as a string, JSON object or array, or { file } reference",
  INVALID_INPUT: "entry input must be a string, JSON object or array, or { file } reference",
  INVALID_EVIDENCE_SOURCE: "evidence source must be a JSON string, plain JSON object, or { file } reference",
  INVALID_EVIDENCE_ARRAY: "evidence list must be an array of { payload, idempotencyKey? } objects",
  INVALID_EVIDENCE_ITEM: "evidence item must be a JSON object with a payload field",
  INVALID_IDEMPOTENCY_KEY: "evidence item idempotencyKey must be a non-empty string when provided",
  MISSING_TERMINAL_STATUS: "entry must specify a non-empty terminalStatus",
} as const;

/** Shared defaults declared at the top level of a batch manifest. */
export interface BatchManifestDefaults {
  readonly change?: string;
  readonly verifier?: string;
  readonly verificationType?: string;
  readonly scopeType?: string;
  readonly contentNormalization?: string;
}

/** Pre-flight validated batch manifest envelope holding raw run entries for per-entry isolation. */
export interface BatchManifestEnvelope {
  readonly schemaVersion: typeof BATCH_SEAL_SCHEMA_VERSION;
  readonly defaults: BatchManifestDefaults;
  readonly runs: readonly unknown[];
}

/** A normalized content source for input, expectations, scope/finding payloads, or terminal metadata. */
export type BatchContentSource =
  | { readonly kind: typeof BATCH_SEAL_SOURCE_KIND.INLINE_TEXT; readonly text: string }
  | { readonly kind: typeof BATCH_SEAL_SOURCE_KIND.FILE; readonly path: string };

/** One normalized scope or finding evidence item with a resolved idempotency key. */
export interface NormalizedBatchEvidenceItem {
  readonly payload: BatchContentSource;
  readonly idempotencyKey: string;
}

/** One fully normalized batch run entry ready for sequential in-process lifecycle delegation. */
export interface NormalizedBatchRunEntry {
  readonly index: number;
  readonly id: string | null;
  readonly verificationType: string;
  readonly scopeType: string;
  readonly scope: string;
  readonly change?: string;
  readonly verifier?: string;
  readonly input: BatchContentSource;
  readonly expectContentSha256?: string;
  readonly contentNormalization?: string;
  readonly expectations?: BatchContentSource;
  readonly scopes: readonly NormalizedBatchEvidenceItem[];
  readonly findings: readonly NormalizedBatchEvidenceItem[];
  readonly terminalStatus: string;
  readonly terminalMetadata?: BatchContentSource;
}

/** Failure produced when normalizing one entry before `start` runs. */
export interface BatchEntryNormalizationFailure {
  readonly id: string | null;
  readonly error: string;
}

/** Structured per-entry result for a sealed run. */
export interface BatchSealSealedResult {
  readonly index: number;
  readonly id: string | null;
  readonly status: typeof BATCH_SEAL_RESULT_STATUS.SEALED;
  readonly runToken: string;
  readonly terminalStatus: string;
  readonly findingCount: number;
  readonly resolvedScope: readonly string[];
}

/** Structured per-entry result for an isolated failing run. */
export interface BatchSealFailedResult {
  readonly index: number;
  readonly id: string | null;
  readonly status: typeof BATCH_SEAL_RESULT_STATUS.FAILED;
  readonly runToken: string | null;
  readonly error: string;
}

export type BatchSealEntryResult = BatchSealSealedResult | BatchSealFailedResult;

/** Structured JSON batch report emitted on standard output. */
export interface BatchSealReport {
  readonly schemaVersion: typeof BATCH_SEAL_SCHEMA_VERSION;
  readonly total: number;
  readonly sealed: number;
  readonly failed: number;
  readonly results: readonly BatchSealEntryResult[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Recognizes a `{ "file": "<path>" }` source reference strictly as a plain JSON object whose sole
 * own key is `"file"` with a non-empty string value.
 */
function parseFileReference(value: unknown): string | undefined {
  if (!isPlainObject(value)) return undefined;
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== BATCH_SEAL_FILE_REFERENCE_KEY) return undefined;
  const filePath = value[BATCH_SEAL_FILE_REFERENCE_KEY];
  return isNonEmptyString(filePath) ? filePath : undefined;
}

function parseDefaultsObject(rawDefaults: unknown): Result<BatchManifestDefaults> {
  if (rawDefaults === undefined) return { ok: true, value: {} };
  if (!isPlainObject(rawDefaults)) return { ok: false, error: BATCH_SEAL_ENVELOPE_ERROR.INVALID_DEFAULTS };

  const defaults: {
    change?: string;
    verifier?: string;
    verificationType?: string;
    scopeType?: string;
    contentNormalization?: string;
  } = {};

  for (const [key, value] of Object.entries(rawDefaults)) {
    if (!ALLOWED_DEFAULT_KEYS.has(key)) {
      return { ok: false, error: `${BATCH_SEAL_ENVELOPE_ERROR.UNKNOWN_DEFAULT_FIELD}: ${key}` };
    }
    if (value === undefined) continue;
    if (!isNonEmptyString(value)) {
      return { ok: false, error: `${BATCH_SEAL_ENVELOPE_ERROR.INVALID_DEFAULTS}: ${key}` };
    }
    if (key === BATCH_SEAL_MANIFEST_FIELD.CHANGE) defaults.change = value;
    else if (key === BATCH_SEAL_MANIFEST_FIELD.VERIFIER) defaults.verifier = value;
    else if (key === BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE) defaults.verificationType = value;
    else if (key === BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE) defaults.scopeType = value;
    else if (key === BATCH_SEAL_MANIFEST_FIELD.CONTENT_NORMALIZATION) defaults.contentNormalization = value;
  }

  return { ok: true, value: defaults };
}

/**
 * Parse and validate the batch manifest envelope pre-flight before any run starts.
 * Rejects malformed JSON, missing or unsupported `schemaVersion`, missing or empty `runs`,
 * invalid `defaults`, and duplicate non-empty entry `id` values.
 */
export function parseBatchManifestEnvelope(rawText: string): Result<BatchManifestEnvelope> {
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(rawText) as JsonValue;
  } catch {
    return { ok: false, error: BATCH_SEAL_ENVELOPE_ERROR.MALFORMED_JSON };
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, error: BATCH_SEAL_ENVELOPE_ERROR.NOT_OBJECT };
  }
  if (parsed[BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION] !== BATCH_SEAL_SCHEMA_VERSION) {
    return { ok: false, error: BATCH_SEAL_ENVELOPE_ERROR.INVALID_SCHEMA_VERSION };
  }

  const defaults = parseDefaultsObject(parsed[BATCH_SEAL_MANIFEST_FIELD.DEFAULTS]);
  if (!defaults.ok) return defaults;

  const rawRuns = parsed[BATCH_SEAL_MANIFEST_FIELD.RUNS];
  if (!Array.isArray(rawRuns) || rawRuns.length === 0) {
    return { ok: false, error: BATCH_SEAL_ENVELOPE_ERROR.RUNS_REQUIRED };
  }

  const seenIds = new Set<string>();
  for (const entry of rawRuns) {
    if (!isPlainObject(entry)) continue;
    const id = entry[BATCH_SEAL_MANIFEST_FIELD.ID];
    if (isNonEmptyString(id)) {
      if (seenIds.has(id)) {
        return { ok: false, error: `${BATCH_SEAL_ENVELOPE_ERROR.DUPLICATE_ENTRY_ID}: ${id}` };
      }
      seenIds.add(id);
    }
  }

  return {
    ok: true,
    value: {
      schemaVersion: BATCH_SEAL_SCHEMA_VERSION,
      defaults: defaults.value,
      runs: rawRuns,
    },
  };
}

/** Derive the deterministic idempotency key for an evidence item that omits `idempotencyKey`. */
export function deriveBatchEvidenceIdempotencyKey(
  prefix: typeof BATCH_SEAL_IDEMPOTENCY_PREFIX.SCOPE | typeof BATCH_SEAL_IDEMPOTENCY_PREFIX.FINDING,
  entryIndex: number,
  itemIndex: number,
): string {
  return `${prefix}-${entryIndex.toString()}-${itemIndex.toString()}`;
}

function normalizeInputSource(value: unknown): Result<BatchContentSource> {
  if (value === undefined) return { ok: false, error: BATCH_SEAL_ENTRY_ERROR.MISSING_INPUT };
  const filePath = parseFileReference(value);
  if (filePath !== undefined) return { ok: true, value: { kind: BATCH_SEAL_SOURCE_KIND.FILE, path: filePath } };
  if (typeof value === "string") return { ok: true, value: { kind: BATCH_SEAL_SOURCE_KIND.INLINE_TEXT, text: value } };
  if (isPlainObject(value) || Array.isArray(value)) {
    return { ok: true, value: { kind: BATCH_SEAL_SOURCE_KIND.INLINE_TEXT, text: JSON.stringify(value) } };
  }
  return { ok: false, error: BATCH_SEAL_ENTRY_ERROR.INVALID_INPUT };
}

function normalizeEvidenceSource(value: unknown, fieldName: string): Result<BatchContentSource> {
  const filePath = parseFileReference(value);
  if (filePath !== undefined) return { ok: true, value: { kind: BATCH_SEAL_SOURCE_KIND.FILE, path: filePath } };
  if (typeof value === "string") return { ok: true, value: { kind: BATCH_SEAL_SOURCE_KIND.INLINE_TEXT, text: value } };
  if (isPlainObject(value)) {
    return { ok: true, value: { kind: BATCH_SEAL_SOURCE_KIND.INLINE_TEXT, text: JSON.stringify(value) } };
  }
  return { ok: false, error: `${fieldName}: ${BATCH_SEAL_ENTRY_ERROR.INVALID_EVIDENCE_SOURCE}` };
}

function normalizeEvidenceItems(
  rawList: unknown,
  fieldName: string,
  entryIndex: number,
  keyPrefix: typeof BATCH_SEAL_IDEMPOTENCY_PREFIX.SCOPE | typeof BATCH_SEAL_IDEMPOTENCY_PREFIX.FINDING,
): Result<readonly NormalizedBatchEvidenceItem[]> {
  if (rawList === undefined) return { ok: true, value: [] };
  if (!Array.isArray(rawList)) {
    return { ok: false, error: `${fieldName}: ${BATCH_SEAL_ENTRY_ERROR.INVALID_EVIDENCE_ARRAY}` };
  }
  const items: NormalizedBatchEvidenceItem[] = [];
  for (let itemIndex = 0; itemIndex < rawList.length; itemIndex += 1) {
    const rawItem: unknown = rawList[itemIndex];
    if (!isPlainObject(rawItem) || !(BATCH_SEAL_MANIFEST_FIELD.PAYLOAD in rawItem)) {
      return {
        ok: false,
        error: `${fieldName}[${itemIndex.toString()}]: ${BATCH_SEAL_ENTRY_ERROR.INVALID_EVIDENCE_ITEM}`,
      };
    }
    const payload = normalizeEvidenceSource(
      rawItem[BATCH_SEAL_MANIFEST_FIELD.PAYLOAD],
      `${fieldName}[${itemIndex.toString()}].${BATCH_SEAL_MANIFEST_FIELD.PAYLOAD}`,
    );
    if (!payload.ok) return payload;

    const rawKey = rawItem[BATCH_SEAL_MANIFEST_FIELD.IDEMPOTENCY_KEY];
    let idempotencyKey: string;
    if (rawKey === undefined) {
      idempotencyKey = deriveBatchEvidenceIdempotencyKey(keyPrefix, entryIndex, itemIndex);
    } else if (isNonEmptyString(rawKey)) {
      idempotencyKey = rawKey;
    } else {
      return {
        ok: false,
        error: `${fieldName}[${itemIndex.toString()}]: ${BATCH_SEAL_ENTRY_ERROR.INVALID_IDEMPOTENCY_KEY}`,
      };
    }
    items.push({ payload: payload.value, idempotencyKey });
  }
  return { ok: true, value: items };
}

function resolveContentNormalization(
  explicitNormalization: string | undefined,
  expectContentSha256: string | undefined,
  defaultNormalization: string | undefined,
): string | undefined {
  if (explicitNormalization !== undefined) return explicitNormalization;
  if (expectContentSha256 !== undefined) return defaultNormalization;
  return undefined;
}

function readOptionalString(
  entry: Record<string, unknown>,
  fieldName: string,
  fallback?: string,
): Result<string | undefined> {
  const raw = entry[fieldName];
  if (raw === undefined) return { ok: true, value: fallback };
  if (typeof raw !== "string") {
    return { ok: false, error: `${fieldName}: ${BATCH_SEAL_ENTRY_ERROR.INVALID_OPTIONAL_STRING}` };
  }
  return { ok: true, value: raw };
}

interface NormalizedEntryCore {
  readonly verificationType: string;
  readonly scopeType: string;
  readonly scope: string;
  readonly change?: string;
  readonly verifier?: string;
  readonly expectContentSha256?: string;
  readonly contentNormalization?: string;
  readonly terminalStatus: string;
}

function normalizeEntryCore(
  rawEntry: Record<string, unknown>,
  defaults: BatchManifestDefaults,
): Result<NormalizedEntryCore> {
  const verificationType = rawEntry[BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE] ?? defaults.verificationType;
  if (!isNonEmptyString(verificationType)) {
    return { ok: false, error: BATCH_SEAL_ENTRY_ERROR.MISSING_VERIFICATION_TYPE };
  }

  const scopeType = rawEntry[BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE] ?? defaults.scopeType;
  if (!isNonEmptyString(scopeType)) return { ok: false, error: BATCH_SEAL_ENTRY_ERROR.MISSING_SCOPE_TYPE };

  const scope = rawEntry[BATCH_SEAL_MANIFEST_FIELD.SCOPE];
  if (!isNonEmptyString(scope)) return { ok: false, error: BATCH_SEAL_ENTRY_ERROR.MISSING_SCOPE };

  const change = readOptionalString(rawEntry, BATCH_SEAL_MANIFEST_FIELD.CHANGE, defaults.change);
  if (!change.ok) return change;

  const verifier = readOptionalString(rawEntry, BATCH_SEAL_MANIFEST_FIELD.VERIFIER, defaults.verifier);
  if (!verifier.ok) return verifier;

  const expectContentSha256 = readOptionalString(rawEntry, BATCH_SEAL_MANIFEST_FIELD.EXPECT_CONTENT_SHA256);
  if (!expectContentSha256.ok) return expectContentSha256;

  const explicitNormalization = readOptionalString(rawEntry, BATCH_SEAL_MANIFEST_FIELD.CONTENT_NORMALIZATION);
  if (!explicitNormalization.ok) return explicitNormalization;

  const terminalStatus = rawEntry[BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS];
  if (!isNonEmptyString(terminalStatus)) return { ok: false, error: BATCH_SEAL_ENTRY_ERROR.MISSING_TERMINAL_STATUS };

  // Explicit entry contentNormalization is always forwarded so start rejects it when paired with no digest;
  // defaults.contentNormalization is forwarded only when the entry sets expectContentSha256.
  const contentNormalization = resolveContentNormalization(
    explicitNormalization.value,
    expectContentSha256.value,
    defaults.contentNormalization,
  );

  return {
    ok: true,
    value: {
      verificationType,
      scopeType,
      scope,
      ...(change.value === undefined ? {} : { change: change.value }),
      ...(verifier.value === undefined ? {} : { verifier: verifier.value }),
      ...(expectContentSha256.value === undefined ? {} : { expectContentSha256: expectContentSha256.value }),
      ...(contentNormalization === undefined ? {} : { contentNormalization }),
      terminalStatus,
    },
  };
}

function normalizeOptionalEvidenceSource(
  rawEntry: Record<string, unknown>,
  fieldName: string,
): Result<BatchContentSource | undefined> {
  const raw = rawEntry[fieldName];
  if (raw === undefined) return { ok: true, value: undefined };
  return normalizeEvidenceSource(raw, fieldName);
}

/**
 * Normalize one raw manifest run entry against top-level `defaults`, resolving inherited fields,
 * gated default `contentNormalization`, `{ "file": "<path>" }` vs inline sources, omitted evidence
 * arrays, and deterministic idempotency keys.
 */
export function normalizeBatchRunEntry(
  rawEntry: unknown,
  index: number,
  defaults: BatchManifestDefaults,
): Result<NormalizedBatchRunEntry, BatchEntryNormalizationFailure> {
  if (!isPlainObject(rawEntry)) {
    return { ok: false, error: { id: null, error: BATCH_SEAL_ENTRY_ERROR.NOT_OBJECT } };
  }

  const rawId = rawEntry[BATCH_SEAL_MANIFEST_FIELD.ID];
  let id: string | null = null;
  if (rawId !== undefined) {
    if (!isNonEmptyString(rawId)) {
      return { ok: false, error: { id: null, error: BATCH_SEAL_ENTRY_ERROR.INVALID_ID } };
    }
    id = rawId;
  }

  const fail = (error: string): Result<NormalizedBatchRunEntry, BatchEntryNormalizationFailure> => ({
    ok: false,
    error: { id, error },
  });

  const core = normalizeEntryCore(rawEntry, defaults);
  if (!core.ok) return fail(core.error);

  const input = normalizeInputSource(rawEntry[BATCH_SEAL_MANIFEST_FIELD.INPUT]);
  if (!input.ok) return fail(input.error);

  const expectations = normalizeOptionalEvidenceSource(rawEntry, BATCH_SEAL_MANIFEST_FIELD.EXPECTATIONS);
  if (!expectations.ok) return fail(expectations.error);

  const scopes = normalizeEvidenceItems(
    rawEntry[BATCH_SEAL_MANIFEST_FIELD.SCOPES],
    BATCH_SEAL_MANIFEST_FIELD.SCOPES,
    index,
    BATCH_SEAL_IDEMPOTENCY_PREFIX.SCOPE,
  );
  if (!scopes.ok) return fail(scopes.error);

  const findings = normalizeEvidenceItems(
    rawEntry[BATCH_SEAL_MANIFEST_FIELD.FINDINGS],
    BATCH_SEAL_MANIFEST_FIELD.FINDINGS,
    index,
    BATCH_SEAL_IDEMPOTENCY_PREFIX.FINDING,
  );
  if (!findings.ok) return fail(findings.error);

  const terminalMetadata = normalizeOptionalEvidenceSource(rawEntry, BATCH_SEAL_MANIFEST_FIELD.TERMINAL_METADATA);
  if (!terminalMetadata.ok) return fail(terminalMetadata.error);

  return {
    ok: true,
    value: {
      index,
      id,
      ...core.value,
      input: input.value,
      ...(expectations.value === undefined ? {} : { expectations: expectations.value }),
      scopes: scopes.value,
      findings: findings.value,
      ...(terminalMetadata.value === undefined ? {} : { terminalMetadata: terminalMetadata.value }),
    },
  };
}

/** Shape the ordered per-entry results into the versioned batch sealing report. */
export function buildBatchSealReport(results: readonly BatchSealEntryResult[]): BatchSealReport {
  let sealed = 0;
  let failed = 0;
  for (const result of results) {
    if (result.status === BATCH_SEAL_RESULT_STATUS.SEALED) sealed += 1;
    else failed += 1;
  }
  return {
    schemaVersion: BATCH_SEAL_SCHEMA_VERSION,
    total: results.length,
    sealed,
    failed,
    results,
  };
}
