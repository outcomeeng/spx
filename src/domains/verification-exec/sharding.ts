/**
 * Deterministic registry-backed shard partitioning for spx-driven verification runs.
 *
 * Selected test files are grouped by their owning testing-registry language descriptor's optional
 * stratum key (defaulting to `"default"`), sorted deterministically within each stratum, and
 * distributed round-robin across `1..total` with the cursor carried across strata.
 */
import type { Result } from "@/config/types";
import { compareAsciiStrings } from "@/lib/state-store";

export const DEFAULT_SHARD_STRATUM = "default";

const SHARD_SPEC_PATTERN = /^([1-9]\d*)\/([1-9]\d*)$/;

/** Parsed 1-based shard selector (`index` in `1..total`). */
export interface ShardSpec {
  readonly index: number;
  readonly total: number;
}

export const SHARD_SPEC_ERROR = {
  INVALID_FORMAT: "shard must be in <index>/<total> form with positive integers",
  INDEX_OUT_OF_RANGE: "shard index must be between 1 and total",
} as const;

/** Parse and validate a `<index>/<total>` shard specification before opening any run. */
export function parseShardSpec(raw: string): Result<ShardSpec> {
  const match = SHARD_SPEC_PATTERN.exec(raw.trim());
  if (match === null) {
    return { ok: false, error: SHARD_SPEC_ERROR.INVALID_FORMAT };
  }
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(total) || total < 1) {
    return { ok: false, error: SHARD_SPEC_ERROR.INVALID_FORMAT };
  }
  if (index < 1 || index > total) {
    return { ok: false, error: SHARD_SPEC_ERROR.INDEX_OUT_OF_RANGE };
  }
  return { ok: true, value: { index, total } };
}

/**
 * Partition all selected test paths into `total` disjoint shards (`partitions[0]` is shard `1`).
 * Strata are ordered by ASCII key, paths within each stratum are sorted by ASCII path, and the
 * round-robin cursor is carried across strata so every shard receives a balanced slice of each stratum.
 */
export function partitionAllTestPathsByStratum(
  testPaths: readonly string[],
  classifyStratum: (filePath: string) => string,
  total: number,
): readonly (readonly string[])[] {
  const partitions: string[][] = Array.from({ length: total }, () => []);
  const byStratum = new Map<string, Set<string>>();

  for (const filePath of testPaths) {
    const stratum = classifyStratum(filePath) || DEFAULT_SHARD_STRATUM;
    let bucket = byStratum.get(stratum);
    if (bucket === undefined) {
      bucket = new Set<string>();
      byStratum.set(stratum, bucket);
    }
    bucket.add(filePath);
  }

  const orderedStrata = [...byStratum.keys()].sort(compareAsciiStrings);
  let cursor = 0;

  for (const stratum of orderedStrata) {
    const sortedPaths = [...(byStratum.get(stratum) ?? [])].sort(compareAsciiStrings);
    for (const filePath of sortedPaths) {
      partitions[cursor % total].push(filePath);
      cursor += 1;
    }
  }

  return partitions;
}

/** Return the single 1-based shard partition for `shard`. */
export function partitionTestPathsByStratum(
  testPaths: readonly string[],
  classifyStratum: (filePath: string) => string,
  shard: ShardSpec,
): readonly string[] {
  const partitions = partitionAllTestPathsByStratum(testPaths, classifyStratum, shard.total);
  return partitions[shard.index - 1] ?? [];
}
