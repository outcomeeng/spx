/**
 * Runs related-test requests against the TypeScript adapter over files held in memory, and records
 * every read.
 *
 * @module testing/harnesses/testing/related-tests
 */

import type { RelatedTestResolution } from "@/test/languages/types";
import { typescriptTestingLanguage } from "@/test/languages/typescript";

const PRODUCT_DIRECTORY = "/related-tests-product";
const BASE_REF = "HEAD";
const NOT_FOUND_ERROR_CODE = "ENOENT";
const DENIED_ERROR_CODE = "EACCES";

export interface RelatedTestInput {
  readonly files: ReadonlyMap<string, string>;
  readonly testPaths: readonly string[];
  readonly changedPaths: readonly string[];
  /** Whether the product holds TypeScript; it does unless the input says otherwise. */
  readonly typescriptPresent?: boolean;
  /** A path whose read fails with a denied permission. */
  readonly deniedPath?: string;
}

export interface RelatedTestObservation {
  readonly resolution: RelatedTestResolution;
  /** Every path the request read, in order, a repeated read included. */
  readonly reads: readonly string[];
}

/** The adapter's answer to one request that carries every changed path and every candidate test of the input. */
export async function observeRelatedTests(input: RelatedTestInput): Promise<RelatedTestObservation> {
  const { relatedTestPaths } = typescriptTestingLanguage;
  if (relatedTestPaths === undefined) throw new Error("The TypeScript adapter resolves no related tests");
  const reads: string[] = [];
  const resolution = await relatedTestPaths(
    {
      productDir: PRODUCT_DIRECTORY,
      sourcePaths: input.changedPaths,
      candidateTestPaths: input.testPaths,
      baseRef: BASE_REF,
    },
    {
      isLanguagePresent: () => input.typescriptPresent ?? true,
      runCommand: () => Promise.reject(new Error("A related-test request runs no command")),
      readFile: async (path) => {
        reads.push(path);
        if (path === input.deniedPath) throw Object.assign(new Error(`denied ${path}`), { code: DENIED_ERROR_CODE });
        const text = input.files.get(path);
        if (text === undefined) throw Object.assign(new Error(`no file ${path}`), { code: NOT_FOUND_ERROR_CODE });
        return text;
      },
    },
  );
  return { resolution, reads };
}
