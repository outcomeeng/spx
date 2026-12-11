import * as fc from "fast-check";

import { SPEC_TREE_CONFIG, SPEC_TREE_GRAMMAR, type SpecTreeKindCategory } from "@/lib/spec-tree";

const MIN_SPEC_ORDER_INDEX = 10;
const MAX_SPEC_ORDER_INDEX = 99;
const MAX_FIXTURE_ENTRIES = 5;
const MAX_GENERATED_SEGMENT_LENGTH = 20;
const GENERATED_SEGMENT_CHARACTERS = [..."abcdefghijklmnopqrstuvwxyz"] as const;
const RAW_FIXTURE_EXTENSION = ".txt";
const PRIOR_SPEC_FILE_SUFFIX = SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX;

export type SpecTreeFixtureEntry = {
  readonly contents: string;
  readonly fixturePath: string;
  readonly kind: string;
  readonly path: string;
};

export type SpecTreeFixture = {
  readonly entries: readonly SpecTreeFixtureEntry[];
};

export type GeneratedNonErrorRejection = {
  readonly code: string;
  readonly detail: number;
};

export type GeneratedTestEnvironmentHelperCases = {
  readonly decision: GeneratedWriteCase;
  readonly node: GeneratedWriteCase;
  readonly raw: GeneratedWriteCase;
};

export type GeneratedWriteCase = {
  readonly contents: string;
  readonly fixturePath: string;
};

export type TestEnvironmentKindRegistry = Readonly<
  Record<string, { readonly category: SpecTreeKindCategory; readonly suffix: string }>
>;

type KindEntry = {
  readonly category: SpecTreeKindCategory;
  readonly kind: string;
  readonly suffix: string;
};

function generatedSegment(): fc.Arbitrary<string> {
  return fc
    .array(fc.constantFrom(...GENERATED_SEGMENT_CHARACTERS), {
      minLength: 1,
      maxLength: MAX_GENERATED_SEGMENT_LENGTH,
    })
    .map((characters) => characters.join(""));
}

function readKinds(registry: TestEnvironmentKindRegistry, category: SpecTreeKindCategory): readonly KindEntry[] {
  return Object.entries(registry)
    .filter(([, definition]) => definition.category === category)
    .map(([kind, definition]) => ({ category, kind, suffix: definition.suffix }));
}

function arbitraryEntryFromKinds(entries: readonly KindEntry[]): fc.Arbitrary<SpecTreeFixtureEntry> {
  return fc
    .tuple(
      fc.integer({ min: MIN_SPEC_ORDER_INDEX, max: MAX_SPEC_ORDER_INDEX }),
      generatedSegment(),
      generatedSegment(),
      fc.constantFrom(...entries),
    )
    .map(([index, slug, title, entry]) => {
      const path = `${index}${SPEC_TREE_GRAMMAR.ORDER.SEPARATOR}${slug}${entry.suffix}`;
      return {
        contents: `# ${title}\n`,
        fixturePath: entry.category === SPEC_TREE_CONFIG.CATEGORY.NODE
          ? [SPEC_TREE_CONFIG.ROOT_DIRECTORY, path, `${slug}${PRIOR_SPEC_FILE_SUFFIX}`].join(
            SPEC_TREE_GRAMMAR.PATH_SEPARATOR,
          )
          : [SPEC_TREE_CONFIG.ROOT_DIRECTORY, path].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
        kind: entry.kind,
        path,
      };
    });
}

export function arbitraryNodePath(registry: TestEnvironmentKindRegistry): fc.Arbitrary<string> {
  return arbitraryNodeEntry(registry).map((entry) => entry.path);
}

/** A whole decision entry — its path and the contents to write at it — from one construction. */
export function arbitraryDecisionEntry(registry: TestEnvironmentKindRegistry): fc.Arbitrary<SpecTreeFixtureEntry> {
  const entries = readKinds(registry, SPEC_TREE_CONFIG.CATEGORY.DECISION);
  if (entries.length === 0) {
    throw new Error("Registry supplied to arbitraryDecisionEntry has no decision kinds registered");
  }
  return arbitraryEntryFromKinds(entries);
}

export function arbitraryDecisionPath(registry: TestEnvironmentKindRegistry): fc.Arbitrary<string> {
  return arbitraryDecisionEntry(registry).map((entry) => entry.path);
}

export function arbitrarySpecTree(registry: TestEnvironmentKindRegistry): fc.Arbitrary<SpecTreeFixture> {
  const entries = [
    ...readKinds(registry, SPEC_TREE_CONFIG.CATEGORY.NODE),
    ...readKinds(registry, SPEC_TREE_CONFIG.CATEGORY.DECISION),
  ];
  if (entries.length === 0) {
    throw new Error("Registry supplied to arbitrarySpecTree has no kinds registered");
  }
  return fc
    .array(arbitraryEntryFromKinds(entries), { minLength: 0, maxLength: MAX_FIXTURE_ENTRIES })
    .map((generatedEntries) => ({ entries: generatedEntries }));
}

/**
 * A whole node entry — directory path and the spec file inside it — from one construction, so the
 * two never drift. Callers that need to write the node take the entry rather than re-deriving the
 * spec-file name from the formatted directory string.
 */
export function arbitraryNodeEntry(registry: TestEnvironmentKindRegistry): fc.Arbitrary<SpecTreeFixtureEntry> {
  const entries = readKinds(registry, SPEC_TREE_CONFIG.CATEGORY.NODE);
  if (entries.length === 0) {
    throw new Error("Registry supplied to arbitraryNodeEntry has no node kinds registered");
  }
  return arbitraryEntryFromKinds(entries);
}

/** A tree that holds one node of every kind the node generators draw. */
function specTreeOfEveryKind(registry: TestEnvironmentKindRegistry): fc.Arbitrary<SpecTreeFixture> {
  const kinds = readKinds(registry, SPEC_TREE_CONFIG.CATEGORY.NODE);
  return fc.tuple(...kinds.map((kind) => arbitraryEntryFromKinds([kind]))).map((entries) => ({ entries }));
}

function helperCases(registry: TestEnvironmentKindRegistry): fc.Arbitrary<GeneratedTestEnvironmentHelperCases> {
  return fc
    .tuple(
      arbitraryNodeEntry(registry),
      arbitraryDecisionEntry(registry),
      generatedSegment(),
      generatedSegment(),
    )
    .map(([node, decision, rawPath, rawContents]) => ({
      node,
      decision,
      raw: {
        contents: rawContents,
        fixturePath: [rawPath, `${rawPath}${RAW_FIXTURE_EXTENSION}`].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
      },
    }));
}

/** The names of two files, no two alike, that two environments running in parallel write. */
function parallelFileNames(): fc.Arbitrary<readonly [string, string]> {
  return fc
    .tuple(generatedSegment(), generatedSegment())
    .filter(([first, second]) => first !== second)
    .map(([first, second]) => [`${first}${RAW_FIXTURE_EXTENSION}`, `${second}${RAW_FIXTURE_EXTENSION}`]);
}

/** A rejection value that is not an Error, for the path where the callback rejects with a plain value. */
function nonErrorRejection(): fc.Arbitrary<GeneratedNonErrorRejection> {
  return fc.record({
    code: generatedSegment(),
    detail: fc.integer(),
  });
}

function callbackError(): fc.Arbitrary<Error> {
  return generatedSegment().map((message) => new Error(message));
}

export const TEST_ENVIRONMENT_GENERATOR = {
  helperCases,
  callbackError,
  nonErrorRejection,
  parallelFileNames,
  specTreeOfEveryKind,
} as const;
