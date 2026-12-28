/**
 * The readers payload validators share: each takes one field of a JSON record and answers with its
 * value, or with the reason the field is refused.
 *
 * @module domains/verify/payload-reading
 */

import {
  acceptEvidence,
  type EvidenceValidationResult,
  rejectEvidenceField,
} from "@/domains/verify/evidence-rejection";
import type { JsonValue } from "@/lib/agent-run-journal";

/** A JSON object read from a payload. */
export type JsonRecord = { readonly [key: string]: JsonValue };

export function isJsonRecord(
  value: JsonValue | undefined,
): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readRequiredString(
  record: JsonRecord,
  field: string,
): string | undefined {
  const value = record[field];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function readRequiredStringValue(
  record: JsonRecord,
  field: string,
): string | undefined {
  const value = record[field];
  return typeof value === "string" ? value : undefined;
}

export const OPTIONAL_FIELD_STATE = {
  ABSENT: "absent",
  INVALID: "invalid",
  PRESENT: "present",
} as const;

export type OptionalField<T> =
  | { readonly state: typeof OPTIONAL_FIELD_STATE.ABSENT }
  | { readonly state: typeof OPTIONAL_FIELD_STATE.INVALID }
  | { readonly state: typeof OPTIONAL_FIELD_STATE.PRESENT; readonly value: T };

export function readOptionalString(
  record: JsonRecord,
  field: string,
): OptionalField<string> {
  if (!(field in record)) return { state: OPTIONAL_FIELD_STATE.ABSENT };
  const value = record[field];
  return typeof value === "string" && value.length > 0
    ? { state: OPTIONAL_FIELD_STATE.PRESENT, value }
    : { state: OPTIONAL_FIELD_STATE.INVALID };
}

export function readOptionalPositiveInteger(
  record: JsonRecord,
  field: string,
): OptionalField<number> {
  if (!(field in record)) return { state: OPTIONAL_FIELD_STATE.ABSENT };
  const value = record[field];
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? { state: OPTIONAL_FIELD_STATE.PRESENT, value }
    : { state: OPTIONAL_FIELD_STATE.INVALID };
}

export function optionalFieldValue<T>(field: OptionalField<T>): T | undefined {
  return field.state === OPTIONAL_FIELD_STATE.PRESENT ? field.value : undefined;
}

export function readRequiredRecord(
  record: JsonRecord,
  field: string,
): JsonRecord | undefined {
  const value = record[field];
  return isJsonRecord(value) ? value : undefined;
}

export function readOptionalRecord(
  record: JsonRecord,
  field: string,
): OptionalField<JsonRecord> {
  if (!(field in record)) return { state: OPTIONAL_FIELD_STATE.ABSENT };
  const value = record[field];
  return isJsonRecord(value)
    ? { state: OPTIONAL_FIELD_STATE.PRESENT, value }
    : { state: OPTIONAL_FIELD_STATE.INVALID };
}

/**
 * Read several required string fields at once, refusing at the first one missing or malformed.
 * Reading them as a set keeps a validator's per-field reasons without one branch per field.
 */
export function readRequiredStrings<K extends string>(
  record: JsonRecord,
  fields: readonly K[],
  ...path: readonly string[]
): EvidenceValidationResult<{ readonly [field in K]: string }> {
  const read = {} as { [field in K]: string };
  for (const field of fields) {
    const value = readRequiredString(record, field);
    if (value === undefined) return rejectEvidenceField(...path, field);
    read[field] = value;
  }
  return acceptEvidence(read);
}

/**
 * Check several already-read optional fields at once, refusing at the first malformed one. An
 * absent optional field is valid; only a present-but-malformed value refuses.
 */
export function requireValidOptionalFields(
  reads: readonly (readonly [string, OptionalField<unknown>])[],
  ...path: readonly string[]
): EvidenceValidationResult<undefined> {
  const invalid = reads.find(([, field]) => field.state === OPTIONAL_FIELD_STATE.INVALID);
  return invalid === undefined ? acceptEvidence(undefined) : rejectEvidenceField(...path, invalid[0]);
}
