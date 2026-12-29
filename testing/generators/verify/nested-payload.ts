import type { JsonValue } from "@/lib/agent-run-journal";

/** A value as the JSON payload a caller sends for it. */
export function asJsonPayload(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue;
}

/** Remove one nested field named by its path segments from a JSON record. */
export function withoutNestedField(payload: JsonValue, path: readonly string[]): JsonValue {
  return changeNested(payload, path, (record, field) => {
    const { [field]: _removed, ...remaining } = record;
    return remaining;
  });
}

/** Set one nested value named by its path segments, where a segment under a list is an entry's position. */
export function withNestedValue(payload: JsonValue, path: readonly string[], value: JsonValue): JsonValue {
  return changeNested(payload, path, (record, field) => ({ ...record, [field]: value }));
}

function changeNested(
  payload: JsonValue,
  path: readonly string[],
  change: (record: { readonly [key: string]: JsonValue }, field: string) => { readonly [key: string]: JsonValue },
): JsonValue {
  if (path.length === 0) return payload;
  const [head, ...rest] = path;
  const record = (payload ?? {}) as { readonly [key: string]: JsonValue };
  const changed = rest.length === 0
    ? change(record, head)
    : { ...record, [head]: changeNested(record[head] ?? {}, rest, change) };
  return Array.isArray(payload) ? Object.values(changed) : changed;
}
