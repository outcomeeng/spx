import * as fc from "fast-check";

import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";

const FILE_CONTENT_MIN_LENGTH = 8;
const FILE_CONTENT_MAX_LENGTH = 64;
const NESTED_DEPTH_MIN = 1;
const NESTED_DEPTH_MAX = 2;
const SUBMODULE_DEPTH_MIN = 1;
const SUBMODULE_DEPTH_MAX = 2;

export const GIT_WORKTREE_TEST_GENERATOR = {
  trackedFilePath: arbitraryTrackedFilePath,
  untrackedFilePath: arbitraryUntrackedFilePath,
  nestedDirectory: arbitraryNestedDirectory,
  submodulePath: arbitrarySubmodulePath,
  fileContent: arbitraryFileContent,
  gitignorePattern: arbitraryGitignorePattern,
  distinctIgnorePatterns: arbitraryDistinctIgnorePatterns,
  bogusGitDir: arbitraryBogusGitDir,
  ceilingDirectory: arbitraryCeilingDirectory,
  environmentValues: arbitraryEnvironmentValues,
  environmentKeys: arbitraryEnvironmentKeys,
} as const;

export function sampleGitWorktreeTestValue<T>(arbitrary: fc.Arbitrary<T>): T {
  const [value] = fc.sample(arbitrary, { numRuns: 1 });
  if (value === undefined) {
    throw new Error("Git-worktree test generator returned no sample");
  }
  return value;
}

function arbitraryTrackedFilePath(): fc.Arbitrary<string> {
  return fc
    .tuple(arbitraryPathSegment(), arbitraryPathSegment())
    .map(([directory, slug]) => `${directory}/${slug}.ts`);
}

function arbitraryUntrackedFilePath(): fc.Arbitrary<string> {
  return fc
    .tuple(arbitraryPathSegment(), arbitraryPathSegment())
    .map(([directory, slug]) => `${directory}/${slug}.txt`);
}

function arbitraryNestedDirectory(): fc.Arbitrary<string> {
  return fc
    .array(arbitraryPathSegment(), { minLength: NESTED_DEPTH_MIN, maxLength: NESTED_DEPTH_MAX })
    .map((segments) => segments.join("/"));
}

function arbitrarySubmodulePath(): fc.Arbitrary<string> {
  return fc
    .array(arbitraryPathSegment(), { minLength: SUBMODULE_DEPTH_MIN, maxLength: SUBMODULE_DEPTH_MAX })
    .map((segments) => segments.join("/"));
}

function arbitraryFileContent(): fc.Arbitrary<string> {
  return fc
    .string({ minLength: FILE_CONTENT_MIN_LENGTH, maxLength: FILE_CONTENT_MAX_LENGTH })
    .map((body) => `${body}\n`);
}

function arbitraryGitignorePattern(): fc.Arbitrary<string> {
  return arbitraryPathSegment().map((slug) => `${slug}.ignored`);
}

/** Four patterns, no two alike, one for each ignore source git reads. */
function arbitraryDistinctIgnorePatterns(): fc.Arbitrary<readonly [string, string, string, string]> {
  return fc
    .tuple(
      arbitraryGitignorePattern(),
      arbitraryGitignorePattern(),
      arbitraryGitignorePattern(),
      arbitraryGitignorePattern(),
    )
    .filter((patterns) => new Set(patterns).size === patterns.length);
}

function arbitraryBogusGitDir(): fc.Arbitrary<string> {
  return arbitraryPathSegment().map((slug) => `/nonexistent-${slug}-from-test`);
}

function arbitraryCeilingDirectory(): fc.Arbitrary<string> {
  return arbitraryPathSegment().map((slug) => `/ceiling-${slug}-from-test`);
}

function arbitraryEnvironmentKeys(count: number): fc.Arbitrary<string[]> {
  return fc.uniqueArray(
    arbitraryPathSegment().map((slug) => `SPX_${slug.toUpperCase()}_ENV_FROM_TEST`),
    { minLength: count, maxLength: count },
  );
}

function arbitraryEnvironmentValues(keys: readonly string[]): fc.Arbitrary<Record<string, string>> {
  return fc
    .uniqueArray(arbitraryBogusGitDir(), { minLength: keys.length, maxLength: keys.length })
    .map((values) => Object.fromEntries(keys.map((key, index) => [key, values[index]])));
}
