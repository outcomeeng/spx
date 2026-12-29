/** Spec-declared TypeScript testing language name, held independently of production code. */
export const EXPECTED_TYPESCRIPT_LANGUAGE_NAME = "typescript";

/** Spec-declared shard stratum mapping for TypeScript test file suffixes, held independently of production code. */
export const EXPECTED_TYPESCRIPT_SHARD_STRATUM_SUFFIXES = [
  [".l1.test.ts", "l1"],
  [".l1.test.tsx", "l1"],
  [".l2.test.ts", "l2"],
  [".l2.test.tsx", "l2"],
  [".l3.test.ts", "default"],
  [".test.ts", "default"],
  [".test.tsx", "default"],
  ["xl1.test.ts", "default"],
  ["xl1.test.tsx", "default"],
  ["xl2.test.ts", "default"],
  ["xl2.test.tsx", "default"],
] as const;
